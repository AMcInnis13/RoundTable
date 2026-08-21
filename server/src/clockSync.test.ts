/**
 * The `sync_time` round trip, over a real socket.
 *
 * The maths is unit-tested in `@roundtable/shared`. What can only be checked
 * here is that the exchange actually completes — that a client can ask, get an
 * answer, and end up with a corrected clock that reads as the server's.
 */

import { afterEach, describe, expect, it } from "vitest";
import { io as connectClient } from "socket.io-client";
import type { Socket as ClientSocket } from "socket.io-client";

import { createRoundTableServer } from "./createServer";
import type { RoundTableServer } from "./createServer";
import { bestClockOffset, computeClockOffset, correctedNow } from "@roundtable/shared";
import type {
  Ack,
  ClientToServerEvents,
  ClockSample,
  JoinedRoom,
  ServerToClientEvents,
} from "@roundtable/shared";

type TestClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

/** A fixed server clock, deliberately far from any real client clock. */
const SERVER_NOW = 1_700_000_000_000;

let server: RoundTableServer | undefined;
const clients: TestClient[] = [];
let baseUrl = "";

async function startServer(): Promise<void> {
  const created = createRoundTableServer({ now: () => SERVER_NOW });
  server = created;

  await new Promise<void>((resolve) => {
    created.httpServer.listen(0, "127.0.0.1", resolve);
  });

  const address = created.httpServer.address();
  if (address === null || typeof address === "string") {
    throw new Error("server did not bind a TCP port");
  }
  baseUrl = `http://127.0.0.1:${String(address.port)}`;
}

async function connect(): Promise<TestClient> {
  const client: TestClient = connectClient(baseUrl, { transports: ["websocket"] });
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.on("connect", resolve);
    client.on("connect_error", reject);
  });
  return client;
}

/** One full exchange, timed by the client exactly as the app will time it. */
async function sample(client: TestClient): Promise<ClockSample> {
  const clientSentAt = Date.now();
  const serverTime = await new Promise<number>((resolve) => {
    client.emit("sync_time", clientSentAt, resolve);
  });
  return { clientSentAt, serverTime, clientReceivedAt: Date.now() };
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  const created = server;
  server = undefined;
  if (created) await created.close();
});

describe("sync_time", () => {
  it("answers with the server's clock", async () => {
    await startServer();
    const client = await connect();

    expect((await sample(client)).serverTime).toBe(SERVER_NOW);
  });

  it("answers a socket that has not joined a room", async () => {
    // A client needs its offset before it can interpret the timestamps in the
    // first room_state it receives, so this must not require membership.
    await startServer();
    const client = await connect();

    const result = await sample(client);

    expect(result.serverTime).toBe(SERVER_NOW);
    expect(server?.registry.size).toBe(0);
  });

  it("keeps answering, so a client can resample over time", async () => {
    await startServer();
    const client = await connect();

    const samples = [await sample(client), await sample(client), await sample(client)];

    expect(samples.map((s) => s.serverTime)).toEqual([SERVER_NOW, SERVER_NOW, SERVER_NOW]);
  });

  it("completes fast enough for the estimate to be worth having", async () => {
    // The midpoint assumption carries an error up to about half the round trip.
    // Over loopback that should be milliseconds; if this ever fails, the offset
    // is no longer trustworthy enough to render a shared countdown from.
    await startServer();
    const client = await connect();

    const { clientSentAt, clientReceivedAt } = await sample(client);

    expect(clientReceivedAt - clientSentAt).toBeLessThan(1000);
  });

  it("does not disturb room state", async () => {
    await startServer();
    const client = await connect();
    const created = await new Promise<Ack<JoinedRoom>>((resolve) => {
      client.emit("create_room", { name: "Ada" }, resolve);
    });
    if (!created.ok) throw new Error("expected room creation to succeed");

    await sample(client);

    expect(server?.registry.get(created.data.room.code)?.players).toHaveLength(1);
  });
});

describe("the offset a client ends up with", () => {
  it("corrects the client's clock onto the server's", async () => {
    await startServer();
    const client = await connect();

    const offset = computeClockOffset(await sample(client));
    const corrected = correctedNow(Date.now(), offset);

    // The server's clock is frozen at SERVER_NOW, years from the real one, so
    // landing within a second of it can only happen if the offset is real.
    expect(Math.abs(corrected - SERVER_NOW)).toBeLessThan(1000);
  });

  it("still corrects when built from several samples", async () => {
    await startServer();
    const client = await connect();

    const samples = [await sample(client), await sample(client), await sample(client)];
    const offset = bestClockOffset(samples);
    if (offset === undefined) throw new Error("expected an offset from three samples");

    expect(Math.abs(correctedNow(Date.now(), offset) - SERVER_NOW)).toBeLessThan(1000);
  });

  it("gives two clients on different connections the same server time", async () => {
    // Two phones, two sockets, one shared answer about what time it is — the
    // property the whole derived timer depends on.
    await startServer();
    const first = await connect();
    const second = await connect();

    const firstCorrected = correctedNow(Date.now(), computeClockOffset(await sample(first)));
    const secondCorrected = correctedNow(Date.now(), computeClockOffset(await sample(second)));

    expect(Math.abs(firstCorrected - secondCorrected)).toBeLessThan(1000);
  });
});

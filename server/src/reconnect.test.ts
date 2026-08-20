/**
 * Disconnect and reconnect, end to end over real sockets.
 *
 * The behaviour under test is a distinction: a dropped socket is not a player
 * leaving. A phone that locks its screen must find its seat exactly where it
 * left it, while a player who genuinely walks away must not hold a seat all
 * game. The grace period is the line between those, and these tests drive it by
 * calling `sweep` with a chosen time rather than waiting.
 */

import { afterEach, describe, expect, it } from "vitest";
import { io as connectClient } from "socket.io-client";
import type { Socket as ClientSocket } from "socket.io-client";

import { createRoundTableServer } from "./createServer";
import type { RoundTableServer } from "./createServer";
import type {
  Ack,
  ClientToServerEvents,
  JoinedRoom,
  RoomState,
  ServerToClientEvents,
} from "@roundtable/shared";

type TestClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

const NOW = 1_700_000_000_000;
const GRACE_MS = 30_000;

let server: RoundTableServer | undefined;
const clients: TestClient[] = [];
let baseUrl = "";

async function startServer(): Promise<void> {
  const created = createRoundTableServer({
    now: () => NOW,
    disconnectGraceMs: GRACE_MS,
    // Long enough that empty-room reclamation never interferes with what these
    // tests are actually measuring.
    emptyRoomTtlMs: 10 * 60 * 1000,
  });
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

function createRoomAs(client: TestClient, name: string): Promise<Ack<JoinedRoom>> {
  return new Promise((resolve) => {
    client.emit("create_room", { name }, resolve);
  });
}

function joinRoomAs(
  client: TestClient,
  code: string,
  name: string,
  playerId?: string,
): Promise<Ack<JoinedRoom>> {
  return new Promise((resolve) => {
    client.emit(
      "join_room",
      playerId === undefined ? { code, name } : { code, name, playerId },
      resolve,
    );
  });
}

function emit(
  client: TestClient,
  event: "leave_room" | "next_turn" | "previous_turn" | "reverse_direction",
): Promise<Ack<null>> {
  return new Promise((resolve) => {
    client.emit(event, resolve);
  });
}

function nextRoomState(client: TestClient): Promise<RoomState> {
  return new Promise((resolve) => {
    client.once("room_state", resolve);
  });
}

function unwrap<T>(result: Ack<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.data;
}

/**
 * Waits until the server has actually observed something.
 *
 * `client.disconnect()` returns immediately; the server processes the close
 * asynchronously. Polling observed state is honest about that, where a single
 * `setImmediate` just races and passes most of the time.
 */
async function waitUntil(predicate: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`timed out waiting for ${label}`);
}

/** True once every seat in the room is flagged disconnected. */
function allDropped(code: string): boolean {
  const players = server?.registry.get(code)?.players;
  return players !== undefined && players.length > 0 && players.every((p) => !p.connected);
}

/** True once the named seat is flagged disconnected. */
function dropped(code: string, playerId: string): boolean {
  return server?.registry.get(code)?.players.find((p) => p.id === playerId)?.connected === false;
}

/** A room with three seated players; returns the watcher plus the guests' ids. */
async function seatedTable(): Promise<{
  host: TestClient;
  guest: TestClient;
  code: string;
  guestId: string;
}> {
  const host = await connect();
  const guest = await connect();
  const created = unwrap(await createRoomAs(host, "Ada"));
  const joined = unwrap(await joinRoomAs(guest, created.room.code, "Grace"));
  return { host, guest, code: created.room.code, guestId: joined.playerId };
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  const created = server;
  server = undefined;
  if (created) await created.close();
});

describe("a dropped socket", () => {
  it("keeps the seat rather than vacating it", async () => {
    await startServer();
    const { host, guest } = await seatedTable();

    const seen = nextRoomState(host);
    guest.disconnect();
    const state = await seen;

    expect(state.players).toHaveLength(2);
    expect(state.players.map((p) => p.name)).toEqual(["Ada", "Grace"]);
  });

  it("marks the player disconnected so the table can see it", async () => {
    await startServer();
    const { host, guest } = await seatedTable();

    const seen = nextRoomState(host);
    guest.disconnect();

    expect((await seen).players[1]?.connected).toBe(false);
  });

  it("preserves seat order for everyone else", async () => {
    await startServer();
    const host = await connect();
    const middle = await connect();
    const last = await connect();
    const created = unwrap(await createRoomAs(host, "Ada"));
    await joinRoomAs(middle, created.room.code, "Grace");
    await joinRoomAs(last, created.room.code, "Kay");

    const seen = nextRoomState(host);
    middle.disconnect();

    // The whole point: a screen lock must not reshuffle the ring.
    expect((await seen).players.map((p) => p.name)).toEqual(["Ada", "Grace", "Kay"]);
  });

  it("leaves the turn with the player who dropped", async () => {
    await startServer();
    const { host, guest } = await seatedTable();

    // Watched from the guest: a socket that just closed cannot receive the
    // broadcast announcing its own disconnect.
    const seen = nextRoomState(guest);
    // Ada is on turn at seat 0 and drops.
    host.disconnect();

    expect((await seen).currentSeatIndex).toBe(0);
  });

  it("lets the table advance past a disconnected player", async () => {
    await startServer();
    const host = await connect();
    const middle = await connect();
    const last = await connect();
    const created = unwrap(await createRoomAs(host, "Ada"));
    await joinRoomAs(middle, created.room.code, "Grace");
    await joinRoomAs(last, created.room.code, "Kay");

    await new Promise<void>((resolve) => {
      last.once("room_state", () => {
        resolve();
      });
      middle.disconnect();
    });

    const seen = nextRoomState(last);
    await emit(host, "next_turn");

    // Seat 1 is disconnected, so the turn skips to seat 2.
    expect((await seen).currentSeatIndex).toBe(2);
  });
});

describe("reclaiming a seat", () => {
  it("returns the player to their original seat", async () => {
    await startServer();
    const { guest, code, guestId } = await seatedTable();
    guest.disconnect();

    const returning = await connect();
    const rejoined = unwrap(await joinRoomAs(returning, code, "Grace", guestId));

    expect(rejoined.playerId).toBe(guestId);
    expect(rejoined.room.players).toHaveLength(2);
    expect(rejoined.room.players[1]?.id).toBe(guestId);
  });

  it("marks them connected again and tells the room", async () => {
    await startServer();
    const { host, guest, code, guestId } = await seatedTable();

    await new Promise<void>((resolve) => {
      host.once("room_state", () => {
        resolve();
      });
      guest.disconnect();
    });

    const seen = nextRoomState(host);
    const returning = await connect();
    await joinRoomAs(returning, code, "Grace", guestId);

    expect((await seen).players[1]?.connected).toBe(true);
  });

  it("does not add a second seat for the same player", async () => {
    await startServer();
    const { guest, code, guestId } = await seatedTable();
    guest.disconnect();

    const returning = await connect();
    const rejoined = unwrap(await joinRoomAs(returning, code, "Grace", guestId));

    expect(rejoined.room.players.map((p) => p.id)).toEqual([rejoined.room.createdBy, guestId]);
  });

  it("restores the ability to act", async () => {
    await startServer();
    const { host, guest, code, guestId } = await seatedTable();
    guest.disconnect();

    const returning = await connect();
    await joinRoomAs(returning, code, "Grace", guestId);

    const seen = nextRoomState(host);
    expect((await emit(returning, "next_turn")).ok).toBe(true);
    expect((await seen).currentSeatIndex).toBe(1);
  });

  it("falls through to an ordinary join when the id is unknown", async () => {
    // Arriving as a new player beats being told no.
    await startServer();
    const { code } = await seatedTable();

    const stranger = await connect();
    const joined = unwrap(await joinRoomAs(stranger, code, "Kay", "an-id-nobody-has"));

    expect(joined.playerId).not.toBe("an-id-nobody-has");
    expect(joined.room.players.map((p) => p.name)).toEqual(["Ada", "Grace", "Kay"]);
  });
});

describe("the grace period", () => {
  it("holds the seat right up to the deadline", async () => {
    await startServer();
    const { guest, code, guestId } = await seatedTable();
    guest.disconnect();
    await waitUntil(() => dropped(code, guestId), "the guest to be marked disconnected");

    server?.sweep(NOW + GRACE_MS - 1);

    expect(server?.registry.get(code)?.players).toHaveLength(2);
  });

  it("reclaims the seat once it expires", async () => {
    await startServer();
    const { host, guest, code } = await seatedTable();

    await new Promise<void>((resolve) => {
      host.once("room_state", () => {
        resolve();
      });
      guest.disconnect();
    });

    const seen = nextRoomState(host);
    server?.sweep(NOW + GRACE_MS);

    expect((await seen).players.map((p) => p.name)).toEqual(["Ada"]);
    expect(server?.registry.get(code)?.players).toHaveLength(1);
  });

  it("cancels the reclaim when the player returns in time", async () => {
    await startServer();
    const { guest, code, guestId } = await seatedTable();
    guest.disconnect();
    await waitUntil(() => dropped(code, guestId), "the guest to be marked disconnected");

    const returning = await connect();
    await joinRoomAs(returning, code, "Grace", guestId);

    // Well past the deadline: returning must have cleared the pending expiry,
    // not merely delayed it.
    server?.sweep(NOW + GRACE_MS * 10);

    expect(server?.registry.get(code)?.players).toHaveLength(2);
    expect(server?.registry.get(code)?.players[1]?.connected).toBe(true);
  });

  it("empties a room when every held seat expires", async () => {
    await startServer();
    const { host, guest, code } = await seatedTable();
    host.disconnect();
    guest.disconnect();
    await waitUntil(() => allDropped(code), "both seats to be marked disconnected");

    server?.sweep(NOW + GRACE_MS);

    expect(server?.registry.get(code)?.players).toEqual([]);
  });

  it("does not hold a seat for a player who left on purpose", async () => {
    // leave_room is explicit. It should not linger in the pending map, and no
    // later sweep should have anything to do.
    await startServer();
    const { guest, code } = await seatedTable();
    await emit(guest, "leave_room");

    expect(server?.registry.get(code)?.players).toHaveLength(1);
    server?.sweep(NOW + GRACE_MS * 10);
    expect(server?.registry.get(code)?.players).toHaveLength(1);
  });
});

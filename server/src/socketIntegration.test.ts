/**
 * Integration tests: real socket.io-client against a real server on a real
 * port. No mocks of the transport — the point is to catch the things unit tests
 * cannot, like an ack that never fires or a broadcast that misses a client.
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

let server: RoundTableServer | undefined;
const clients: TestClient[] = [];

async function startServer(
  options: Parameters<typeof createRoundTableServer>[0] = {},
): Promise<string> {
  const created = createRoundTableServer({ now: () => NOW, ...options });
  server = created;

  await new Promise<void>((resolve) => {
    created.httpServer.listen(0, "127.0.0.1", resolve);
  });

  const address = created.httpServer.address();
  if (address === null || typeof address === "string") {
    throw new Error("server did not bind a TCP port");
  }
  return `http://127.0.0.1:${String(address.port)}`;
}

async function connect(baseUrl: string): Promise<TestClient> {
  const client: TestClient = connectClient(baseUrl, { transports: ["websocket"] });
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.on("connect", resolve);
    client.on("connect_error", reject);
  });
  return client;
}

/** Promisified ack for events that take only a callback. */
function emit(
  client: TestClient,
  event: "leave_room" | "next_turn" | "previous_turn" | "reverse_direction",
): Promise<Ack<null>> {
  return new Promise((resolve) => {
    client.emit(event, resolve);
  });
}

function createRoomAs(client: TestClient, name: string): Promise<Ack<JoinedRoom>> {
  return new Promise((resolve) => {
    client.emit("create_room", { name }, resolve);
  });
}

function joinRoomAs(client: TestClient, code: string, name: string): Promise<Ack<JoinedRoom>> {
  return new Promise((resolve) => {
    client.emit("join_room", { code, name }, resolve);
  });
}

/** Resolves with the next room_state this client receives. */
function nextRoomState(client: TestClient): Promise<RoomState> {
  return new Promise((resolve) => {
    client.once("room_state", resolve);
  });
}

function unwrap<T>(result: Ack<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.data;
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  const created = server;
  server = undefined;
  if (created) await created.close();
});

describe("create_room", () => {
  it("seats the creator and returns their player id", async () => {
    const baseUrl = await startServer();
    const client = await connect(baseUrl);

    const joined = unwrap(await createRoomAs(client, "Ada"));

    expect(joined.room.players).toHaveLength(1);
    expect(joined.room.players[0]?.name).toBe("Ada");
    expect(joined.room.players[0]?.id).toBe(joined.playerId);
    expect(joined.room.createdBy).toBe(joined.playerId);
  });

  it("registers the room under a usable code", async () => {
    const baseUrl = await startServer();
    const client = await connect(baseUrl);

    const joined = unwrap(await createRoomAs(client, "Ada"));

    expect(server?.registry.has(joined.room.code)).toBe(true);
  });

  it("rejects a blank name through the reducer's own error", async () => {
    const baseUrl = await startServer();
    const client = await connect(baseUrl);

    const result = await createRoomAs(client, "   ");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NAME_REQUIRED");
  });

  it("refuses a second room on the same connection", async () => {
    const baseUrl = await startServer();
    const client = await connect(baseUrl);
    await createRoomAs(client, "Ada");

    const result = await createRoomAs(client, "Ada again");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("ALREADY_IN_ROOM");
  });
});

describe("join_room", () => {
  it("seats a second player and tells the first about it", async () => {
    const baseUrl = await startServer();
    const host = await connect(baseUrl);
    const guest = await connect(baseUrl);

    const created = unwrap(await createRoomAs(host, "Ada"));
    const hostSees = nextRoomState(host);
    const joined = unwrap(await joinRoomAs(guest, created.room.code, "Grace"));

    expect(joined.room.players.map((p) => p.name)).toEqual(["Ada", "Grace"]);
    // The broadcast reaches the player who did not act, which is the whole
    // reason the server is authoritative.
    expect((await hostSees).players.map((p) => p.name)).toEqual(["Ada", "Grace"]);
  });

  it("accepts a code the way a player would actually type it", async () => {
    const baseUrl = await startServer();
    const host = await connect(baseUrl);
    const guest = await connect(baseUrl);

    const created = unwrap(await createRoomAs(host, "Ada"));
    const typed = ` ${created.room.code.toLowerCase()} `;

    expect(unwrap(await joinRoomAs(guest, typed, "Grace")).room.players).toHaveLength(2);
  });

  it("rejects a malformed code before looking it up", async () => {
    const baseUrl = await startServer();
    const client = await connect(baseUrl);

    const result = await joinRoomAs(client, "!!", "Grace");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_CODE");
  });

  it("reports a well-formed code that no room is using", async () => {
    const baseUrl = await startServer();
    const client = await connect(baseUrl);

    const result = await joinRoomAs(client, "2345", "Grace");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("ROOM_NOT_FOUND");
  });
});

describe("turn actions", () => {
  async function seatedPair(): Promise<{
    host: TestClient;
    guest: TestClient;
    room: RoomState;
  }> {
    const baseUrl = await startServer();
    const host = await connect(baseUrl);
    const guest = await connect(baseUrl);
    const created = unwrap(await createRoomAs(host, "Ada"));
    const joined = unwrap(await joinRoomAs(guest, created.room.code, "Grace"));
    return { host, guest, room: joined.room };
  }

  it("advances the turn and broadcasts to both devices", async () => {
    const { host, guest } = await seatedPair();

    const hostSees = nextRoomState(host);
    const guestSees = nextRoomState(guest);
    expect((await emit(guest, "next_turn")).ok).toBe(true);

    // Both devices must land on the same player — the entire v1 promise.
    expect((await hostSees).currentSeatIndex).toBe(1);
    expect((await guestSees).currentSeatIndex).toBe(1);
  });

  it("lets either device drive, not just the creator", async () => {
    const { host, guest } = await seatedPair();

    const seen = nextRoomState(host);
    await emit(guest, "next_turn");

    expect((await seen).currentSeatIndex).toBe(1);
  });

  it("reverses direction without moving the pointer", async () => {
    const { host, guest } = await seatedPair();

    const seen = nextRoomState(guest);
    expect((await emit(host, "reverse_direction")).ok).toBe(true);

    const state = await seen;
    expect(state.direction).toBe("ccw");
    expect(state.currentSeatIndex).toBe(0);
  });

  it("steps back with previous_turn", async () => {
    const { host, guest } = await seatedPair();
    await emit(guest, "next_turn");

    const seen = nextRoomState(host);
    await emit(guest, "previous_turn");

    expect((await seen).currentSeatIndex).toBe(0);
  });

  it("refuses turn actions from a connection with no room", async () => {
    const baseUrl = await startServer();
    const stranger = await connect(baseUrl);

    for (const event of ["next_turn", "previous_turn", "reverse_direction"] as const) {
      const result = await emit(stranger, event);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("NOT_IN_ROOM");
    }
  });
});

describe("leave_room", () => {
  it("removes the player and tells the others", async () => {
    const baseUrl = await startServer();
    const host = await connect(baseUrl);
    const guest = await connect(baseUrl);
    const created = unwrap(await createRoomAs(host, "Ada"));
    await joinRoomAs(guest, created.room.code, "Grace");

    const hostSees = nextRoomState(host);
    expect((await emit(guest, "leave_room")).ok).toBe(true);

    expect((await hostSees).players.map((p) => p.name)).toEqual(["Ada"]);
  });

  it("leaves the connection free to join another room", async () => {
    const baseUrl = await startServer();
    const host = await connect(baseUrl);
    const guest = await connect(baseUrl);
    const created = unwrap(await createRoomAs(host, "Ada"));
    await joinRoomAs(guest, created.room.code, "Grace");
    await emit(guest, "leave_room");

    expect(unwrap(await createRoomAs(guest, "Grace")).room.players).toHaveLength(1);
  });

  it("refuses when the connection is not in a room", async () => {
    const baseUrl = await startServer();
    const stranger = await connect(baseUrl);

    const result = await emit(stranger, "leave_room");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_IN_ROOM");
  });
});

describe("disconnect", () => {
  it("holds the seat and marks the player disconnected", async () => {
    // T-012 replaced this task's provisional behaviour: a dropped socket no
    // longer vacates the seat, because a phone locking its screen must not
    // reshuffle the ring. Kept here as a smoke check that disconnect is wired
    // at all; reconnect.test.ts covers the grace period and reclaim in depth.
    const baseUrl = await startServer();
    const host = await connect(baseUrl);
    const guest = await connect(baseUrl);
    const created = unwrap(await createRoomAs(host, "Ada"));
    await joinRoomAs(guest, created.room.code, "Grace");

    const hostSees = nextRoomState(host);
    guest.disconnect();

    const state = await hostSees;
    expect(state.players.map((p) => p.name)).toEqual(["Ada", "Grace"]);
    expect(state.players[1]?.connected).toBe(false);
  });
});

describe("empty room sweep", () => {
  it("keeps a room that still has players", async () => {
    const baseUrl = await startServer({ emptyRoomTtlMs: 1000 });
    const host = await connect(baseUrl);
    const created = unwrap(await createRoomAs(host, "Ada"));

    expect(server?.registry.sweepEmpty(NOW + 10_000)).toBe(0);
    expect(server?.registry.has(created.room.code)).toBe(true);
  });

  it("holds an empty room until the TTL, then reclaims it", async () => {
    const baseUrl = await startServer({ emptyRoomTtlMs: 1000 });
    const host = await connect(baseUrl);
    const created = unwrap(await createRoomAs(host, "Ada"));
    await emit(host, "leave_room");

    // Still inside the window: the same table can rejoin the code they just
    // read aloud.
    expect(server?.registry.sweepEmpty(NOW + 500)).toBe(0);
    expect(server?.registry.has(created.room.code)).toBe(true);

    expect(server?.registry.sweepEmpty(NOW + 1500)).toBe(1);
    expect(server?.registry.has(created.room.code)).toBe(false);
  });
});

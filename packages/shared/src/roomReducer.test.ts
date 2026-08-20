import { describe, expect, it } from "vitest";

import {
  createRoom,
  currentPlayer,
  joinRoom,
  leaveRoom,
  MAX_PLAYERS_PER_ROOM,
} from "./roomReducer";
import type { Direction, RoomState } from "./types";

const NOW = 1_700_000_000_000;
const TURN_MS = 60_000;

/** Unwraps a successful reducer result, failing loudly on the error branch. */
function unwrap(result: ReturnType<typeof createRoom>): RoomState {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.data;
}

/** A room seated with the given names, in order. First name is the creator. */
function roomOf(names: readonly string[], direction: Direction = "cw"): RoomState {
  const [first, ...rest] = names;
  if (first === undefined) throw new Error("need at least one player");

  let room = unwrap(
    createRoom({
      code: "A2B3",
      creator: { id: first, name: first },
      now: NOW,
      turnDurationMs: TURN_MS,
    }),
  );
  for (const name of rest) {
    room = unwrap(joinRoom(room, { id: name, name }));
  }
  return { ...room, direction };
}

/** Who holds the turn, by id — the invariant that actually matters. */
function turnHolder(room: RoomState): string | undefined {
  return currentPlayer(room)?.id;
}

describe("createRoom", () => {
  it("seats the creator first", () => {
    const room = unwrap(
      createRoom({
        code: "A2B3",
        creator: { id: "p1", name: "Ada" },
        now: NOW,
        turnDurationMs: TURN_MS,
      }),
    );
    expect(room.players).toHaveLength(1);
    expect(room.players[0]).toEqual({ id: "p1", name: "Ada", connected: true });
    expect(room.currentSeatIndex).toBe(0);
  });

  it("stamps createdBy and createdAt", () => {
    const room = unwrap(
      createRoom({
        code: "A2B3",
        creator: { id: "p1", name: "Ada" },
        now: NOW,
        turnDurationMs: TURN_MS,
      }),
    );
    expect(room.createdBy).toBe("p1");
    expect(room.createdAt).toBe(NOW);
  });

  it("starts the first turn immediately, clockwise", () => {
    const room = unwrap(
      createRoom({
        code: "A2B3",
        creator: { id: "p1", name: "Ada" },
        now: NOW,
        turnDurationMs: TURN_MS,
      }),
    );
    expect(room.turnStartedAt).toBe(NOW);
    expect(room.turnDurationMs).toBe(TURN_MS);
    expect(room.direction).toBe("cw");
  });

  it("trims the creator's name", () => {
    const room = unwrap(
      createRoom({
        code: "A2B3",
        creator: { id: "p1", name: "  Ada  " },
        now: NOW,
        turnDurationMs: TURN_MS,
      }),
    );
    expect(room.players[0]?.name).toBe("Ada");
  });

  it("rejects a blank name", () => {
    for (const name of ["", "   ", "\n"]) {
      const result = createRoom({
        code: "A2B3",
        creator: { id: "p1", name },
        now: NOW,
        turnDurationMs: TURN_MS,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("NAME_REQUIRED");
    }
  });
});

describe("joinRoom", () => {
  it("appends to the end of the seat ring", () => {
    const room = roomOf(["a", "b"]);
    const joined = unwrap(joinRoom(room, { id: "c", name: "Cleo" }));
    expect(joined.players.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("does not disturb whose turn it is", () => {
    const room = { ...roomOf(["a", "b"]), currentSeatIndex: 1 };
    const joined = unwrap(joinRoom(room, { id: "c", name: "Cleo" }));
    expect(turnHolder(joined)).toBe("b");
  });

  it("allows duplicate names", () => {
    const room = roomOf(["a"]);
    const joined = unwrap(joinRoom(room, { id: "b", name: room.players[0]?.name ?? "" }));
    expect(joined.players).toHaveLength(2);
  });

  it("rejects a duplicate player id", () => {
    const room = roomOf(["a"]);
    const result = joinRoom(room, { id: "a", name: "Impostor" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("ALREADY_IN_ROOM");
  });

  it("rejects a blank name", () => {
    const result = joinRoom(roomOf(["a"]), { id: "b", name: "   " });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NAME_REQUIRED");
  });

  it("rejects once the room is full", () => {
    const names = Array.from({ length: MAX_PLAYERS_PER_ROOM }, (_, i) => `p${String(i)}`);
    const full = roomOf(names);
    expect(full.players).toHaveLength(MAX_PLAYERS_PER_ROOM);

    const result = joinRoom(full, { id: "one-too-many", name: "Late" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("ROOM_FULL");
  });

  it("does not mutate the room it was given", () => {
    const room = roomOf(["a"]);
    joinRoom(room, { id: "b", name: "Bea" });
    expect(room.players).toHaveLength(1);
  });
});

describe("leaveRoom", () => {
  it("rejects a player who is not seated", () => {
    const result = leaveRoom(roomOf(["a", "b"]), "ghost", NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_IN_ROOM");
  });

  it("keeps the same player on turn when someone BEFORE them leaves", () => {
    // [a, b, c], c is on turn at index 2. Removing a shifts c down to index 1.
    const room = { ...roomOf(["a", "b", "c"]), currentSeatIndex: 2 };
    const after = unwrap(leaveRoom(room, "a", NOW));
    expect(turnHolder(after)).toBe("c");
    expect(after.currentSeatIndex).toBe(1);
  });

  it("keeps the same player on turn when someone AFTER them leaves", () => {
    const room = { ...roomOf(["a", "b", "c"]), currentSeatIndex: 0 };
    const after = unwrap(leaveRoom(room, "c", NOW));
    expect(turnHolder(after)).toBe("a");
    expect(after.currentSeatIndex).toBe(0);
  });

  it("passes the turn clockwise when the current player leaves", () => {
    const room = { ...roomOf(["a", "b", "c"], "cw"), currentSeatIndex: 1 };
    const after = unwrap(leaveRoom(room, "b", NOW));
    expect(turnHolder(after)).toBe("c");
  });

  it("passes the turn counter-clockwise when the current player leaves", () => {
    const room = { ...roomOf(["a", "b", "c"], "ccw"), currentSeatIndex: 1 };
    const after = unwrap(leaveRoom(room, "b", NOW));
    expect(turnHolder(after)).toBe("a");
  });

  it("wraps when the current player is last and leaves clockwise", () => {
    const room = { ...roomOf(["a", "b", "c"], "cw"), currentSeatIndex: 2 };
    const after = unwrap(leaveRoom(room, "c", NOW));
    expect(turnHolder(after)).toBe("a");
    expect(after.currentSeatIndex).toBe(0);
  });

  it("wraps when the current player is first and leaves counter-clockwise", () => {
    const room = { ...roomOf(["a", "b", "c"], "ccw"), currentSeatIndex: 0 };
    const after = unwrap(leaveRoom(room, "a", NOW));
    expect(turnHolder(after)).toBe("c");
  });

  it("always leaves currentSeatIndex pointing at a real seat", () => {
    // Exhaustive: every ring size, every current seat, every leaver, both directions.
    for (const direction of ["cw", "ccw"] as const) {
      for (let size = 2; size <= 6; size += 1) {
        const names = Array.from({ length: size }, (_, i) => `p${String(i)}`);
        for (let current = 0; current < size; current += 1) {
          for (const leaver of names) {
            const room = { ...roomOf(names, direction), currentSeatIndex: current };
            const after = unwrap(leaveRoom(room, leaver, NOW));
            expect(after.currentSeatIndex).toBeGreaterThanOrEqual(0);
            expect(after.currentSeatIndex).toBeLessThan(after.players.length);
            expect(currentPlayer(after)).toBeDefined();
          }
        }
      }
    }
  });

  it("never hands the turn to the player who just left", () => {
    for (const direction of ["cw", "ccw"] as const) {
      for (let size = 2; size <= 6; size += 1) {
        const names = Array.from({ length: size }, (_, i) => `p${String(i)}`);
        for (let current = 0; current < size; current += 1) {
          for (const leaver of names) {
            const room = { ...roomOf(names, direction), currentSeatIndex: current };
            const after = unwrap(leaveRoom(room, leaver, NOW));
            expect(turnHolder(after)).not.toBe(leaver);
          }
        }
      }
    }
  });

  it("skips disconnected players when the current player leaves", () => {
    // T-008 decided leaving uses the same skip rule as nextTurn, via the shared
    // firstConnectedSeat helper — otherwise the turn could land on someone who
    // is not there, and the two rules would drift apart over time.
    const base = roomOf(["a", "b", "c", "d"], "cw");
    const withDropped: RoomState = {
      ...base,
      currentSeatIndex: 0,
      players: base.players.map((p) => (p.id === "b" ? { ...p, connected: false } : p)),
    };

    const after = unwrap(leaveRoom(withDropped, "a", NOW));
    expect(turnHolder(after)).toBe("c");
  });

  it("skips disconnected players counter-clockwise too", () => {
    const base = roomOf(["a", "b", "c", "d"], "ccw");
    const withDropped: RoomState = {
      ...base,
      currentSeatIndex: 0,
      players: base.players.map((p) => (p.id === "d" ? { ...p, connected: false } : p)),
    };

    const after = unwrap(leaveRoom(withDropped, "a", NOW));
    expect(turnHolder(after)).toBe("c");
  });

  it("still moves the turn when every remaining player is disconnected", () => {
    const base = roomOf(["a", "b", "c"], "cw");
    const allDropped: RoomState = {
      ...base,
      currentSeatIndex: 0,
      players: base.players.map((p) => (p.id === "a" ? p : { ...p, connected: false })),
    };

    const after = unwrap(leaveRoom(allDropped, "a", NOW));
    expect(after.currentSeatIndex).toBeGreaterThanOrEqual(0);
    expect(after.currentSeatIndex).toBeLessThan(after.players.length);
    expect(turnHolder(after)).not.toBe("a");
  });

  it("empties the room when the last player leaves", () => {
    const after = unwrap(leaveRoom(roomOf(["a"]), "a", NOW));
    expect(after.players).toEqual([]);
    expect(after.currentSeatIndex).toBe(0);
    expect(currentPlayer(after)).toBeUndefined();
  });

  it("does not mutate the room it was given", () => {
    const room = roomOf(["a", "b"]);
    leaveRoom(room, "a", NOW);
    expect(room.players.map((p) => p.id)).toEqual(["a", "b"]);
  });

  describe("when the creator leaves mid-game", () => {
    it("keeps the room alive and play continuing", () => {
      const room = { ...roomOf(["creator", "b", "c"]), currentSeatIndex: 1 };
      const after = unwrap(leaveRoom(room, "creator", NOW));

      expect(after.players.map((p) => p.id)).toEqual(["b", "c"]);
      expect(turnHolder(after)).toBe("b");
    });

    it("does not transfer ownership — createdBy still names the departed creator", () => {
      // v1 is a flat permission model. createdBy is a record of who opened the
      // room, not a live role, so it deliberately survives their departure
      // rather than being reassigned to whoever is left.
      const room = roomOf(["creator", "b"]);
      const after = unwrap(leaveRoom(room, "creator", NOW));

      expect(after.createdBy).toBe("creator");
      expect(after.players.map((p) => p.id)).toEqual(["b"]);
    });

    it("leaves the room code and creation time untouched", () => {
      const room = roomOf(["creator", "b"]);
      const after = unwrap(leaveRoom(room, "creator", NOW));

      expect(after.code).toBe(room.code);
      expect(after.createdAt).toBe(NOW);
    });
  });
});

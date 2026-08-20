import { describe, expect, it } from "vitest";

import {
  firstConnectedSeat,
  nextSeatIndex,
  nextTurn,
  oppositeDirection,
  previousTurn,
  reverseDirection,
} from "./turnLogic";
import type { Direction, Player, RoomState } from "./types";

/**
 * Builds a ring from a compact spec: an uppercase name is connected, lowercase
 * is disconnected. `ring("A", "b", "C")` seats three players with the middle
 * one dropped.
 */
function ring(...spec: readonly string[]): Player[] {
  return spec.map((name) => ({
    id: name.toUpperCase(),
    name: name.toUpperCase(),
    connected: name === name.toUpperCase(),
  }));
}

function roomWith(
  players: readonly Player[],
  currentSeatIndex: number,
  direction: Direction = "cw",
): RoomState {
  return {
    code: "A2B3",
    players,
    currentSeatIndex,
    direction,
    turnStartedAt: 1_700_000_000_000,
    turnDurationMs: 60_000,
    createdBy: players[0]?.id ?? "none",
    createdAt: 1_700_000_000_000,
  };
}

/** Who holds the turn, by id — asserting on identity, not on an index. */
function holder(room: RoomState): string | undefined {
  return room.players[room.currentSeatIndex]?.id;
}

describe("oppositeDirection", () => {
  it("flips both ways and round-trips", () => {
    expect(oppositeDirection("cw")).toBe("ccw");
    expect(oppositeDirection("ccw")).toBe("cw");
    expect(oppositeDirection(oppositeDirection("cw"))).toBe("cw");
  });
});

describe("nextTurn", () => {
  it("advances one seat clockwise", () => {
    expect(holder(nextTurn(roomWith(ring("A", "B", "C"), 0, "cw")))).toBe("B");
  });

  it("wraps clockwise past the last seat", () => {
    expect(holder(nextTurn(roomWith(ring("A", "B", "C"), 2, "cw")))).toBe("A");
  });

  it("advances one seat counter-clockwise", () => {
    expect(holder(nextTurn(roomWith(ring("A", "B", "C"), 2, "ccw")))).toBe("B");
  });

  it("wraps counter-clockwise past the first seat", () => {
    expect(holder(nextTurn(roomWith(ring("A", "B", "C"), 0, "ccw")))).toBe("C");
  });

  it("keeps the turn on the only player in a room of one", () => {
    for (const direction of ["cw", "ccw"] as const) {
      const room = roomWith(ring("A"), 0, direction);
      expect(holder(nextTurn(room))).toBe("A");
    }
  });

  it("lands on the other player in a room of two, whichever direction", () => {
    // cw and ccw are indistinguishable on a ring of two.
    for (const direction of ["cw", "ccw"] as const) {
      expect(holder(nextTurn(roomWith(ring("A", "B"), 0, direction)))).toBe("B");
      expect(holder(nextTurn(roomWith(ring("A", "B"), 1, direction)))).toBe("A");
    }
  });

  it("skips a disconnected player", () => {
    expect(holder(nextTurn(roomWith(ring("A", "b", "C"), 0, "cw")))).toBe("C");
  });

  it("skips a run of consecutive disconnected players", () => {
    expect(holder(nextTurn(roomWith(ring("A", "b", "c", "d", "E"), 0, "cw")))).toBe("E");
  });

  it("skips disconnected players while wrapping", () => {
    expect(holder(nextTurn(roomWith(ring("A", "B", "c"), 1, "cw")))).toBe("A");
  });

  it("skips counter-clockwise too", () => {
    expect(holder(nextTurn(roomWith(ring("A", "b", "C"), 2, "ccw")))).toBe("A");
  });

  it("still advances exactly one seat when nobody is connected", () => {
    // With no connected seat to find, Next advances one and stops rather than
    // refusing to move — a Next that silently does nothing reads as a broken
    // app. Barely reachable, since anyone able to tap Next is connected.
    const room = roomWith(ring("a", "b", "c"), 1, "cw");
    expect(nextTurn(room).currentSeatIndex).toBe(2);
    expect(nextTurn(roomWith(ring("a", "b", "c"), 2, "cw")).currentSeatIndex).toBe(0);
  });

  it("returns an empty room unchanged", () => {
    const room = roomWith([], 0, "cw");
    expect(nextTurn(room)).toEqual(room);
  });

  it("never changes the direction of play", () => {
    for (const direction of ["cw", "ccw"] as const) {
      expect(nextTurn(roomWith(ring("A", "B", "C"), 0, direction)).direction).toBe(direction);
    }
  });

  it("does not mutate the room it was given", () => {
    const room = roomWith(ring("A", "B", "C"), 0, "cw");
    nextTurn(room);
    expect(room.currentSeatIndex).toBe(0);
  });
});

describe("previousTurn", () => {
  it("steps against the current direction", () => {
    expect(holder(previousTurn(roomWith(ring("A", "B", "C"), 1, "cw")))).toBe("A");
    expect(holder(previousTurn(roomWith(ring("A", "B", "C"), 1, "ccw")))).toBe("C");
  });

  it("wraps backwards", () => {
    expect(holder(previousTurn(roomWith(ring("A", "B", "C"), 0, "cw")))).toBe("C");
  });

  it("skips disconnected players", () => {
    expect(holder(previousTurn(roomWith(ring("A", "b", "C"), 2, "cw")))).toBe("A");
  });

  it("does not flip the room's direction", () => {
    // Stepping back is an undo, not a reversal — the next advance still goes
    // the original way.
    const room = roomWith(ring("A", "B", "C"), 1, "cw");
    expect(previousTurn(room).direction).toBe("cw");
  });

  it("undoes nextTurn when everyone is connected", () => {
    for (const direction of ["cw", "ccw"] as const) {
      for (let size = 1; size <= 6; size += 1) {
        const players = ring(...Array.from({ length: size }, (_, i) => `P${String(i)}`));
        for (let seat = 0; seat < size; seat += 1) {
          const room = roomWith(players, seat, direction);
          expect(previousTurn(nextTurn(room)).currentSeatIndex).toBe(seat);
        }
      }
    }
  });
});

describe("reverseDirection", () => {
  it("flips the direction", () => {
    expect(reverseDirection(roomWith(ring("A", "B"), 0, "cw")).direction).toBe("ccw");
    expect(reverseDirection(roomWith(ring("A", "B"), 0, "ccw")).direction).toBe("cw");
  });

  it("leaves the current player on turn", () => {
    // Reversing changes who comes next, not whose turn it is now. Advancing as
    // well would cost the table a turn every time someone reverses.
    const room = roomWith(ring("A", "B", "C"), 1, "cw");
    const reversed = reverseDirection(room);
    expect(holder(reversed)).toBe("B");
    expect(reversed.currentSeatIndex).toBe(1);
  });

  it("returns to the original direction when applied twice", () => {
    const room = roomWith(ring("A", "B", "C"), 1, "cw");
    expect(reverseDirection(reverseDirection(room))).toEqual(room);
  });

  it("sends the next turn the other way", () => {
    const room = roomWith(ring("A", "B", "C"), 1, "cw");
    expect(holder(nextTurn(room))).toBe("C");
    expect(holder(nextTurn(reverseDirection(room)))).toBe("A");
  });

  it("does not mutate the room it was given", () => {
    const room = roomWith(ring("A", "B"), 0, "cw");
    reverseDirection(room);
    expect(room.direction).toBe("cw");
  });
});

describe("nextSeatIndex and firstConnectedSeat", () => {
  it("always returns a seat that exists", () => {
    for (const direction of ["cw", "ccw"] as const) {
      for (let size = 1; size <= 6; size += 1) {
        // Every possible connected/disconnected combination for this size.
        for (let mask = 0; mask < 2 ** size; mask += 1) {
          const players = ring(
            ...Array.from({ length: size }, (_, i) =>
              (mask & (1 << i)) === 0 ? `p${String(i)}` : `P${String(i)}`,
            ),
          );
          for (let seat = 0; seat < size; seat += 1) {
            const index = nextSeatIndex(players, seat, direction);
            expect(index).toBeGreaterThanOrEqual(0);
            expect(index).toBeLessThan(size);
          }
        }
      }
    }
  });

  it("prefers a connected seat whenever one exists", () => {
    for (const direction of ["cw", "ccw"] as const) {
      for (let size = 2; size <= 6; size += 1) {
        for (let mask = 1; mask < 2 ** size; mask += 1) {
          const players = ring(
            ...Array.from({ length: size }, (_, i) =>
              (mask & (1 << i)) === 0 ? `p${String(i)}` : `P${String(i)}`,
            ),
          );
          for (let seat = 0; seat < size; seat += 1) {
            const index = nextSeatIndex(players, seat, direction);
            expect(players[index]?.connected).toBe(true);
          }
        }
      }
    }
  });

  it("returns the starting seat itself when it is connected", () => {
    expect(firstConnectedSeat(ring("A", "B", "C"), 1, "cw")).toBe(1);
  });

  it("handles an empty ring without throwing", () => {
    expect(firstConnectedSeat([], 0, "cw")).toBe(0);
    expect(nextSeatIndex([], 0, "cw")).toBe(0);
  });
});

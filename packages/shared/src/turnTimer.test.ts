import { describe, expect, it } from "vitest";

import { createRoom, joinRoom, leaveRoom } from "./roomReducer";
import { nextTurn, previousTurn, reverseDirection } from "./turnLogic";
import {
  isTurnExpired,
  startTurn,
  turnElapsedMs,
  turnEndsAt,
  turnOvertimeMs,
  turnRemainingMs,
} from "./turnTimer";
import type { RoomState } from "./types";

const STARTED = 1_700_000_000_000;
const DURATION = 60_000;
const LATER = STARTED + 5_000;

function unwrap(result: ReturnType<typeof createRoom>): RoomState {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.data;
}

function roomOf(names: readonly string[]): RoomState {
  const [first, ...rest] = names;
  if (first === undefined) throw new Error("need at least one player");

  let room = unwrap(
    createRoom({
      code: "A2B3",
      creator: { id: first, name: first },
      now: STARTED,
      turnDurationMs: DURATION,
    }),
  );
  for (const name of rest) {
    room = unwrap(joinRoom(room, { id: name, name }));
  }
  return room;
}

describe("derived countdown", () => {
  const room = roomOf(["a", "b", "c"]);

  it("ends the turn a full duration after it started", () => {
    expect(turnEndsAt(room)).toBe(STARTED + DURATION);
  });

  it("reports the full duration remaining at the instant the turn starts", () => {
    expect(turnRemainingMs(room, STARTED)).toBe(DURATION);
  });

  it("counts down as time passes", () => {
    expect(turnRemainingMs(room, STARTED + 20_000)).toBe(40_000);
  });

  it("reaches exactly zero at the deadline", () => {
    expect(turnRemainingMs(room, STARTED + DURATION)).toBe(0);
  });

  it("clamps at zero rather than going negative past the deadline", () => {
    expect(turnRemainingMs(room, STARTED + DURATION + 30_000)).toBe(0);
  });

  it("reports elapsed time from the start of the turn", () => {
    expect(turnElapsedMs(room, STARTED)).toBe(0);
    expect(turnElapsedMs(room, STARTED + 20_000)).toBe(20_000);
  });

  it("clamps elapsed time at zero when a client clock runs behind", () => {
    // Reachable right after connecting, before the T-013 offset settles.
    // Showing a turn that has not started yet is worse than showing one that
    // just did.
    expect(turnElapsedMs(room, STARTED - 10_000)).toBe(0);
    expect(turnRemainingMs(room, STARTED - 10_000)).toBe(DURATION + 10_000);
  });

  it("reports overtime only once the turn has run out", () => {
    expect(turnOvertimeMs(room, STARTED + 20_000)).toBe(0);
    expect(turnOvertimeMs(room, STARTED + DURATION)).toBe(0);
    expect(turnOvertimeMs(room, STARTED + DURATION + 7_000)).toBe(7_000);
  });

  it("expires at the deadline, not a millisecond later", () => {
    expect(isTurnExpired(room, STARTED + DURATION - 1)).toBe(false);
    expect(isTurnExpired(room, STARTED + DURATION)).toBe(true);
    expect(isTurnExpired(room, STARTED + DURATION + 1)).toBe(true);
  });

  it("treats a zero-duration turn as immediately expired", () => {
    const untimed: RoomState = { ...room, turnDurationMs: 0 };
    expect(isTurnExpired(untimed, STARTED)).toBe(true);
    expect(turnRemainingMs(untimed, STARTED)).toBe(0);
  });

  it("derives from the two stored fields alone", () => {
    // Same turnStartedAt and turnDurationMs, everything else different: the
    // countdown must not depend on any of it.
    const other: RoomState = { ...room, code: "ZZZZ", players: [], currentSeatIndex: 0 };
    expect(turnRemainingMs(other, LATER)).toBe(turnRemainingMs(room, LATER));
  });
});

describe("startTurn", () => {
  it("stamps the new start time", () => {
    expect(startTurn(roomOf(["a"]), LATER).turnStartedAt).toBe(LATER);
  });

  it("changes nothing else", () => {
    const room = roomOf(["a", "b"]);
    expect(startTurn(room, LATER)).toEqual({ ...room, turnStartedAt: LATER });
  });

  it("does not mutate the room it was given", () => {
    const room = roomOf(["a"]);
    startTurn(room, LATER);
    expect(room.turnStartedAt).toBe(STARTED);
  });
});

// The single rule these all express: the clock resets when the turn changes
// hands, and only then.
describe("when the clock resets", () => {
  it("starts running when the room is created", () => {
    expect(roomOf(["a"]).turnStartedAt).toBe(STARTED);
  });

  it("resets on nextTurn", () => {
    expect(nextTurn(roomOf(["a", "b", "c"]), LATER).turnStartedAt).toBe(LATER);
  });

  it("resets on previousTurn", () => {
    expect(previousTurn(roomOf(["a", "b", "c"]), LATER).turnStartedAt).toBe(LATER);
  });

  it("resets on nextTurn even in a room of one", () => {
    // The same player takes another turn, but they deliberately advanced, so a
    // fresh timer is what they expect.
    expect(nextTurn(roomOf(["a"]), LATER).turnStartedAt).toBe(LATER);
  });

  it("does NOT reset on reverseDirection", () => {
    // Reversing changes who comes next, not whose turn it is now. Resetting
    // here would hand the current player a fresh timer for free, every tap.
    expect(reverseDirection(roomOf(["a", "b", "c"])).turnStartedAt).toBe(STARTED);
  });

  it("does NOT reset when a player joins", () => {
    const room = roomOf(["a", "b"]);
    const joined = unwrap(joinRoom(room, { id: "c", name: "c" }));
    expect(joined.turnStartedAt).toBe(STARTED);
  });

  it("does NOT reset when someone other than the current player leaves", () => {
    // A spectator wandering off must not interrupt the turn in progress.
    const room: RoomState = { ...roomOf(["a", "b", "c"]), currentSeatIndex: 0 };
    const after = unwrap(leaveRoom(room, "c", LATER));
    expect(after.turnStartedAt).toBe(STARTED);
  });

  it("DOES reset when the current player leaves", () => {
    // Whoever inherits the turn should not also inherit the two seconds their
    // predecessor had left.
    const room: RoomState = { ...roomOf(["a", "b", "c"]), currentSeatIndex: 0 };
    const after = unwrap(leaveRoom(room, "a", LATER));
    expect(after.turnStartedAt).toBe(LATER);
    expect(turnRemainingMs(after, LATER)).toBe(DURATION);
  });

  it("gives the inheriting player a full turn, not the remainder", () => {
    const nearlyExpired: RoomState = {
      ...roomOf(["a", "b"]),
      currentSeatIndex: 0,
      turnStartedAt: STARTED,
    };
    const atTheWire = STARTED + DURATION - 500;

    expect(turnRemainingMs(nearlyExpired, atTheWire)).toBe(500);
    const after = unwrap(leaveRoom(nearlyExpired, "a", atTheWire));
    expect(turnRemainingMs(after, atTheWire)).toBe(DURATION);
  });
});

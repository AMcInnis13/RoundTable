/**
 * Pure turn movement: who is up next, who was up last, and which way the ring
 * is being walked.
 *
 * This is the file the whole "domain logic before socket handler" ordering was
 * for. Wraparound and direction reversal are cheap to get right here and
 * expensive to debug over a network.
 *
 * **Scope note:** these functions move the pointer and nothing else. Resetting
 * `turnStartedAt` when a turn advances belongs to T-009, which owns timer
 * semantics — putting it here would split that rule across two files.
 */

import type { Direction, Player, RoomState } from "./types";

export function oppositeDirection(direction: Direction): Direction {
  return direction === "cw" ? "ccw" : "cw";
}

/** One seat along the ring, wrapping. Assumes `size > 0`. */
function step(index: number, direction: Direction, size: number): number {
  const delta = direction === "cw" ? 1 : -1;
  return (index + delta + size) % size;
}

/**
 * The first connected seat at or after `start`, walking in `direction`.
 *
 * When nobody in the ring is connected it returns `start` — the first seat it
 * considered, not the caller's previous position. For `nextTurn` that means a
 * fully-disconnected ring still advances exactly one seat rather than refusing
 * to move: the player tapped Next, and a Next that silently does nothing reads
 * as a broken app. Barely reachable in practice, since anyone able to emit
 * `next_turn` is by definition connected.
 *
 * Exported so `leaveRoom` uses this exact rule rather than restating it.
 */
export function firstConnectedSeat(
  players: readonly Player[],
  start: number,
  direction: Direction,
): number {
  const size = players.length;
  if (size === 0) return 0;

  let index = start;
  for (let hops = 0; hops < size; hops += 1) {
    if (players[index]?.connected === true) return index;
    index = step(index, direction, size);
  }
  return start;
}

/**
 * The seat that should hold the turn after `from`, skipping disconnected
 * players.
 *
 * With one player this returns that player — the turn does not vanish. With two
 * players it returns the other one regardless of direction, since `cw` and
 * `ccw` are indistinguishable on a ring of two.
 */
export function nextSeatIndex(
  players: readonly Player[],
  from: number,
  direction: Direction,
): number {
  const size = players.length;
  if (size === 0) return 0;
  return firstConnectedSeat(players, step(from, direction, size), direction);
}

/** Advances the turn one seat in the room's current direction. */
export function nextTurn(room: RoomState): RoomState {
  if (room.players.length === 0) return room;
  return {
    ...room,
    currentSeatIndex: nextSeatIndex(room.players, room.currentSeatIndex, room.direction),
  };
}

/**
 * Steps the turn one seat *against* the current direction, for undoing an
 * accidental `nextTurn`. It does not flip the room's direction — the next
 * `nextTurn` still moves the original way.
 */
export function previousTurn(room: RoomState): RoomState {
  if (room.players.length === 0) return room;
  return {
    ...room,
    currentSeatIndex: nextSeatIndex(
      room.players,
      room.currentSeatIndex,
      oppositeDirection(room.direction),
    ),
  };
}

/**
 * Flips the direction of play, leaving the pointer where it is.
 *
 * The current player keeps their turn — reversing changes who comes *next*, not
 * whose turn it is now. Advancing as well would make a reverse cost the table a
 * turn, which is not what "reverse" means at a table.
 */
export function reverseDirection(room: RoomState): RoomState {
  return { ...room, direction: oppositeDirection(room.direction) };
}

/**
 * Pure turn movement: who is up next, who was up last, and which way the ring
 * is being walked.
 *
 * This is the file the whole "domain logic before socket handler" ordering was
 * for. Wraparound and direction reversal are cheap to get right here and
 * expensive to debug over a network.
 *
 * Movement and the turn clock are wired together here, because they are the
 * same event: the clock resets exactly when the turn changes hands. See
 * `turnTimer.ts` for that rule and why `reverseDirection` is exempt.
 */

import { startTurn } from "./turnTimer";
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

/**
 * Advances the turn one seat in the room's current direction and restarts the
 * clock.
 *
 * The clock restarts even in a room of one, where the same player takes another
 * turn: someone deliberately advanced, so a fresh timer is what they expect.
 */
export function nextTurn(room: RoomState, now: number): RoomState {
  if (room.players.length === 0) return room;
  return startTurn(
    {
      ...room,
      currentSeatIndex: nextSeatIndex(room.players, room.currentSeatIndex, room.direction),
    },
    now,
  );
}

/**
 * Steps the turn one seat *against* the current direction, for undoing an
 * accidental `nextTurn`. It does not flip the room's direction — the next
 * `nextTurn` still moves the original way. The clock restarts, as with any
 * change of holder.
 */
export function previousTurn(room: RoomState, now: number): RoomState {
  if (room.players.length === 0) return room;
  return startTurn(
    {
      ...room,
      currentSeatIndex: nextSeatIndex(
        room.players,
        room.currentSeatIndex,
        oppositeDirection(room.direction),
      ),
    },
    now,
  );
}

/**
 * Flips the direction of play, leaving the pointer where it is and the clock
 * running.
 *
 * The current player keeps their turn — reversing changes who comes *next*, not
 * whose turn it is now. Advancing as well would make a reverse cost the table a
 * turn, which is not what "reverse" means at a table.
 *
 * It takes no `now` because it must not restart the clock: the turn has not
 * changed hands. Resetting here would hand the current player a fresh timer for
 * free, every time they tapped Reverse.
 */
export function reverseDirection(room: RoomState): RoomState {
  return { ...room, direction: oppositeDirection(room.direction) };
}

/**
 * Turn timer state and the functions that derive a countdown from it.
 *
 * The room stores two numbers and nothing else: `turnStartedAt` and
 * `turnDurationMs`. There is no stored "remaining" field and no server-side
 * tick. Every client computes the countdown itself from those two numbers plus
 * its own corrected clock, which is what lets six phones agree on the same
 * number without the server broadcasting once a second.
 *
 * ## When the clock resets
 *
 * One rule covers every case: **`turnStartedAt` resets when the turn changes
 * hands, and only then.**
 *
 * - `nextTurn` / `previousTurn` reset — an explicit advance, even in a room of
 *   one where the same player takes another turn.
 * - `reverseDirection` does **not** reset. It changes who comes next, not whose
 *   turn it is now, so the current player's clock keeps running. This is why it
 *   takes no `now` parameter — the signature states the semantics.
 * - `leaveRoom` resets only when the departing player *was* the current holder.
 *   Someone else leaving must not interrupt the turn in progress.
 *
 * ## About `now`
 *
 * Always passed in, never read from the clock, so these stay pure and testable.
 * On the server it is `Date.now()`. On a client it is `Date.now()` corrected by
 * the offset from `sync_time` (T-013) — which is the whole reason the offset
 * exists, since an uncorrected client clock would render a different countdown
 * from everyone else's.
 */

import type { RoomState } from "./types";

/** Stamps the current turn as starting now. The single place the clock resets. */
export function startTurn(room: RoomState, now: number): RoomState {
  return { ...room, turnStartedAt: now };
}

/** Server-clock instant at which the current turn runs out. */
export function turnEndsAt(room: RoomState): number {
  return room.turnStartedAt + room.turnDurationMs;
}

/**
 * How long the current turn has been running.
 *
 * Clamped at zero. A negative elapsed time means the client's corrected clock
 * still sits behind the server's — possible right after connecting, before the
 * offset settles — and showing a turn that has not started yet is worse than
 * showing one that just did.
 */
export function turnElapsedMs(room: RoomState, now: number): number {
  return Math.max(0, now - room.turnStartedAt);
}

/**
 * How long the current turn has left, clamped at zero.
 *
 * Never negative: expiry is a boolean question, and callers that want to show
 * how far past time a player has run should use {@link turnOvertimeMs}.
 */
export function turnRemainingMs(room: RoomState, now: number): number {
  return Math.max(0, turnEndsAt(room) - now);
}

/** How far past the limit the current turn has run, clamped at zero. */
export function turnOvertimeMs(room: RoomState, now: number): number {
  return Math.max(0, now - turnEndsAt(room));
}

/**
 * Whether the current turn has run out.
 *
 * Expiry is *shown*, never enforced — nothing in v1 forces a turn to end. A
 * turn of zero duration is expired immediately, which is the honest answer for
 * a room configured with no limit rather than a special case worth hiding.
 */
export function isTurnExpired(room: RoomState, now: number): boolean {
  return now >= turnEndsAt(room);
}

/**
 * Core room and player types.
 *
 * Everything here is immutable by construction (`readonly` throughout). The
 * server is authoritative: it owns a `RoomState`, replaces it wholesale on
 * every mutation via the pure reducers in T-007 onward, and broadcasts the
 * resulting snapshot. Clients render what they last received and never mutate.
 */

/** Identifies a player within a room. Assigned by the server on join. */
export type PlayerId = string;

/** Short room identifier, read aloud across a table. Generated in T-006. */
export type RoomCode = string;

/**
 * Which way {@link RoomState.currentSeatIndex} moves on `next_turn`.
 * `cw` walks the seat ring forward, `ccw` walks it backward.
 */
export type Direction = "cw" | "ccw";

export interface Player {
  readonly id: PlayerId;
  readonly name: string;
  /**
   * False while the player's socket is dropped but their grace period has not
   * expired. Disconnected players keep their seat (T-012) and are skipped by
   * turn advancement (T-008) — a phone locking its screen mid-game must not
   * reshuffle everyone's seats.
   */
  readonly connected: boolean;
}

export interface RoomState {
  readonly code: RoomCode;
  /**
   * The seat ring, in order. Array index *is* the seat number, so the order of
   * this array is meaningful state, not a rendering detail.
   */
  readonly players: readonly Player[];
  /**
   * Index into {@link players} of whose turn it is. Meaningless while the room
   * is empty; T-007 and T-008 own keeping it within bounds as players join and
   * leave.
   */
  readonly currentSeatIndex: number;
  readonly direction: Direction;
  /**
   * Server-clock epoch milliseconds at which the current turn began.
   *
   * Remaining time is *derived* on each client from `turnStartedAt +
   * turnDurationMs`, corrected by the clock offset obtained through
   * `sync_time`. The server never ticks a countdown and never broadcasts one —
   * that is what keeps every device agreeing without per-second traffic.
   */
  readonly turnStartedAt: number;
  readonly turnDurationMs: number;
  /**
   * Who created the room. **Recorded, never enforced.** v1 has a flat
   * permission model: any player may advance or reverse the turn, and a room
   * outlives its creator with no ownership transfer. This field exists so
   * T-025 (host-only lock) is a small change rather than a data migration.
   */
  readonly createdBy: PlayerId;
  readonly createdAt: number;
}

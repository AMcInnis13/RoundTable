/**
 * The socket event contract, shared verbatim by server and app.
 *
 * This file is the single definition of how the two halves talk. It must never
 * be duplicated into `server` or `app` — a drifting contract is precisely the
 * bug class the shared package exists to prevent.
 *
 * Two conventions run through it:
 *
 * 1. **Requests acknowledge, state broadcasts.** Anything a client asks for
 *    resolves through an ack callback carrying success or a typed error. State
 *    itself arrives separately, as a full `room_state` snapshot pushed to
 *    everyone in the room — including the player who triggered the change.
 * 2. **Snapshots, not diffs.** The server always sends the whole room. At
 *    tabletop scale the payload is trivial, and it removes any possibility of
 *    clients drifting out of sync from a missed delta.
 */

import type { PlayerId, RoomCode, RoomState } from "./types";

export type RoomErrorCode =
  /** Code was malformed — wrong length or characters outside the alphabet. */
  | "INVALID_CODE"
  /** Code was well-formed but no room holds it. */
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "NAME_REQUIRED"
  /** This socket is already seated in a room. */
  | "ALREADY_IN_ROOM"
  /** This socket asked to act on a room it is not seated in. */
  | "NOT_IN_ROOM";

export interface RoomError {
  readonly code: RoomErrorCode;
  /** Human-readable detail for display. Never the sole basis for logic. */
  readonly message: string;
}

/**
 * Result of an acknowledged request. Discriminated on `ok`, so callers are
 * forced by the type system to handle the failure branch.
 */
export type Ack<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: RoomError };

/** Returned when a socket successfully creates or joins a room. */
export interface JoinedRoom {
  /** The id the server assigned to this socket's player. */
  readonly playerId: PlayerId;
  readonly room: RoomState;
}

export interface ClientToServerEvents {
  create_room: (payload: { readonly name: string }, ack: (result: Ack<JoinedRoom>) => void) => void;

  /**
   * Joins a room, or reclaims a seat in one.
   *
   * Passing `playerId` from a previous session asks the server to hand back
   * that seat rather than seat a new player — this is how a phone that locked
   * its screen returns to the same place in the ring (T-012). If the id is
   * unknown, because the grace period already expired, the request falls
   * through to an ordinary join rather than failing: arriving as a new player
   * beats being told "no".
   */
  join_room: (
    payload: {
      readonly code: RoomCode;
      readonly name: string;
      readonly playerId?: PlayerId;
    },
    ack: (result: Ack<JoinedRoom>) => void,
  ) => void;

  leave_room: (ack: (result: Ack<null>) => void) => void;

  /** Advance one seat in the current direction, skipping disconnected players. */
  next_turn: (ack: (result: Ack<null>) => void) => void;

  /** Step one seat against the current direction. Undoes an accidental `next_turn`. */
  previous_turn: (ack: (result: Ack<null>) => void) => void;

  /** Flip `cw`/`ccw` without advancing the pointer. */
  reverse_direction: (ack: (result: Ack<null>) => void) => void;

  /**
   * Clock synchronisation (T-013). The client sends its own timestamp and gets
   * the server's back, letting it compute an offset that accounts for round
   * trip. Without this the derived turn timer reads differently on every phone.
   */
  sync_time: (clientSentAt: number, ack: (serverTime: number) => void) => void;
}

export interface ServerToClientEvents {
  /**
   * The room changed. Carries the complete new state — there is deliberately
   * no partial-update event.
   */
  room_state: (room: RoomState) => void;
}

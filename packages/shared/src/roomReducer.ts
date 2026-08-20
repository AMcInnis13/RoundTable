/**
 * Pure reducers for room membership and seat assignment.
 *
 * Every function here takes a `RoomState` and returns a new one — nothing is
 * mutated, nothing reads the clock, nothing touches a socket. The server (T-011)
 * is a thin wrapper that calls these and broadcasts the result.
 *
 * The hard part is not adding and removing players; it is keeping
 * `currentSeatIndex` honest while the array underneath it changes length. An
 * index into a shifting array is a bug waiting to happen, so every path here
 * resolves *which player* should hold the turn first, then finds their new
 * index — rather than trying to patch the number arithmetically.
 */

import { firstConnectedSeat } from "./turnLogic";
import { startTurn } from "./turnTimer";
import type { Ack, RoomErrorCode } from "./events";
import type { Player, PlayerId, RoomCode, RoomState } from "./types";

/**
 * Generous for any tabletop game — the largest common table is well under this
 * — while still bounding per-room memory on a public server. Adjustable; there
 * is no protocol reason for this exact number.
 */
export const MAX_PLAYERS_PER_ROOM = 16;

function fail(code: RoomErrorCode, message: string): Ack<RoomState> {
  return { ok: false, error: { code, message } };
}

function succeed(room: RoomState): Ack<RoomState> {
  return { ok: true, data: room };
}

export interface RoomMember {
  readonly id: PlayerId;
  readonly name: string;
}

export interface CreateRoomInput {
  readonly code: RoomCode;
  readonly creator: RoomMember;
  /** Injected rather than read from the clock, so these stay pure. */
  readonly now: number;
  readonly turnDurationMs: number;
}

/** Seat index of a player, or -1. */
export function findSeatIndex(room: RoomState, playerId: PlayerId): number {
  return room.players.findIndex((player) => player.id === playerId);
}

/** The player whose turn it currently is, or undefined in an empty room. */
export function currentPlayer(room: RoomState): Player | undefined {
  return room.players[room.currentSeatIndex];
}

export function createRoom(input: CreateRoomInput): Ack<RoomState> {
  const name = input.creator.name.trim();
  if (name.length === 0) {
    return fail("NAME_REQUIRED", "A player name is required to create a room.");
  }

  return succeed({
    code: input.code,
    players: [{ id: input.creator.id, name, connected: true }],
    currentSeatIndex: 0,
    direction: "cw",
    turnStartedAt: input.now,
    turnDurationMs: input.turnDurationMs,
    createdBy: input.creator.id,
    createdAt: input.now,
  });
}

/**
 * Appends a player to the end of the seat ring.
 *
 * Joining never disturbs whose turn it is: a latecomer sits down at the end of
 * the table, they do not interrupt the round in progress.
 */
export function joinRoom(room: RoomState, member: RoomMember): Ack<RoomState> {
  const name = member.name.trim();
  if (name.length === 0) {
    return fail("NAME_REQUIRED", "A player name is required to join a room.");
  }
  if (findSeatIndex(room, member.id) !== -1) {
    return fail("ALREADY_IN_ROOM", "That player is already seated in this room.");
  }
  if (room.players.length >= MAX_PLAYERS_PER_ROOM) {
    return fail("ROOM_FULL", `A room holds at most ${String(MAX_PLAYERS_PER_ROOM)} players.`);
  }

  return succeed({
    ...room,
    players: [...room.players, { id: member.id, name, connected: true }],
  });
}

/**
 * Flags a player as connected or not, leaving their seat exactly where it is.
 *
 * This is the difference between a phone locking its screen and a player
 * leaving the table. A dropped socket must not reshuffle the ring: the seat
 * order is what everyone is looking at, and rebuilding it because someone's
 * screen timed out would be worse than briefly showing them greyed out.
 *
 * The turn pointer is deliberately untouched too. If the current player drops,
 * the turn stays theirs — they may be back in seconds — and the table can move
 * past them with `nextTurn`, which skips disconnected seats.
 */
export function setPlayerConnected(
  room: RoomState,
  playerId: PlayerId,
  connected: boolean,
): Ack<RoomState> {
  const seat = findSeatIndex(room, playerId);
  if (seat === -1) {
    return fail("NOT_IN_ROOM", "That player is not seated in this room.");
  }

  return succeed({
    ...room,
    players: room.players.map((player) =>
      player.id === playerId ? { ...player, connected } : player,
    ),
  });
}

/**
 * Removes a player and repairs `currentSeatIndex`.
 *
 * Three cases, and the reason this is done by player id rather than by
 * adjusting the index:
 *
 * - The leaver sits **before** the current player — every later seat shifts
 *   down one, so the raw index would now point at the wrong person.
 * - The leaver sits **after** — the index is still correct by luck, not design.
 * - The leaver **is** the current player — the turn has to go somewhere, so it
 *   passes to the next *connected* seat in the current direction, using
 *   `firstConnectedSeat` from T-008 rather than restating the skip rule here.
 *   One definition of "who is next", shared with `nextTurn`.
 *
 * The turn clock restarts only in that third case. Someone else leaving must
 * not interrupt a turn in progress, but a player who inherits the turn should
 * not also inherit the two seconds their predecessor had left.
 */
export function leaveRoom(room: RoomState, playerId: PlayerId, now: number): Ack<RoomState> {
  const leavingIndex = findSeatIndex(room, playerId);
  if (leavingIndex === -1) {
    return fail("NOT_IN_ROOM", "That player is not seated in this room.");
  }

  const remaining = room.players.filter((player) => player.id !== playerId);
  if (remaining.length === 0) {
    // Last player out. T-011 sweeps the empty room on its TTL.
    return succeed({ ...room, players: [], currentSeatIndex: 0 });
  }

  const holder = currentPlayer(room);
  if (holder && holder.id !== playerId) {
    // Someone else left. The same person keeps the turn; only their index moved.
    const movedTo = remaining.findIndex((player) => player.id === holder.id);
    return succeed({
      ...room,
      players: remaining,
      currentSeatIndex: movedTo === -1 ? 0 : movedTo,
    });
  }

  // The current player left. Removing them already shifted the ring, so the
  // seat that "comes next" now sits at the leaver's own index going clockwise,
  // or one before it going counter-clockwise.
  const start =
    room.direction === "cw"
      ? leavingIndex % remaining.length
      : (leavingIndex - 1 + remaining.length) % remaining.length;

  return succeed(
    startTurn(
      {
        ...room,
        players: remaining,
        currentSeatIndex: firstConnectedSeat(remaining, start, room.direction),
      },
      now,
    ),
  );
}

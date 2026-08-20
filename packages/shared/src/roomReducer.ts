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

import type { Ack, RoomErrorCode } from "./events";
import type { Direction, Player, PlayerId, RoomCode, RoomState } from "./types";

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

/**
 * The id of the seat adjacent to `index` in `direction`, wrapping the ring.
 * Adjacency only — it does not skip disconnected players, which is T-008's
 * concern.
 */
function neighbourId(
  players: readonly Player[],
  index: number,
  direction: Direction,
): PlayerId | undefined {
  const size = players.length;
  if (size === 0) return undefined;
  const step = direction === "cw" ? 1 : -1;
  return players[(index + step + size) % size]?.id;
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
 * Removes a player and repairs `currentSeatIndex`.
 *
 * Three cases, and the reason this is done by player id rather than by
 * adjusting the index:
 *
 * - The leaver sits **before** the current player — every later seat shifts
 *   down one, so the raw index would now point at the wrong person.
 * - The leaver sits **after** — the index is still correct by luck, not design.
 * - The leaver **is** the current player — the turn has to go somewhere, so it
 *   passes to the adjacent seat in the current direction.
 *
 * Resolving the holder's id first and looking it up afterwards makes all three
 * fall out of the same code path.
 */
export function leaveRoom(room: RoomState, playerId: PlayerId): Ack<RoomState> {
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
  const holderId =
    holder && holder.id !== playerId
      ? holder.id
      : neighbourId(room.players, leavingIndex, room.direction);

  const nextIndex = remaining.findIndex((player) => player.id === holderId);

  return succeed({
    ...room,
    players: remaining,
    // -1 is unreachable given the branches above, but falling back to a valid
    // seat is cheaper than trusting that and being wrong.
    currentSeatIndex: nextIndex === -1 ? 0 : nextIndex,
  });
}

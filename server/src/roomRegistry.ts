/**
 * In-memory room storage.
 *
 * Rooms live in a `Map` keyed by code and nowhere else. A restart ends every
 * game in progress, which is accepted for v1 — but it means this map is the
 * only thing bounding the server's memory, so empty rooms have to be reclaimed
 * rather than left to accumulate.
 *
 * A room goes empty the moment its last player leaves. It is not deleted
 * immediately: the TTL gives a brief window in which the same table can rejoin
 * the code they just read aloud, instead of finding it gone because everyone
 * happened to background their phones at once.
 */

import type { RoomCode, RoomState } from "@roundtable/shared";

/** Long enough to survive a brief lull, short enough to bound memory. */
export const DEFAULT_EMPTY_ROOM_TTL_MS = 5 * 60 * 1000;

interface RoomEntry {
  readonly room: RoomState;
  /** When the room last became empty, or undefined while it has players. */
  readonly emptySince: number | undefined;
}

export interface RoomRegistry {
  has: (code: RoomCode) => boolean;
  get: (code: RoomCode) => RoomState | undefined;
  /** Stores a room, tracking when it became empty so the sweep can find it. */
  save: (room: RoomState, now: number) => void;
  remove: (code: RoomCode) => void;
  /** Deletes rooms that have been empty for longer than the TTL. */
  sweepEmpty: (now: number) => number;
  readonly size: number;
  codes: () => RoomCode[];
}

export interface RoomRegistryOptions {
  readonly emptyRoomTtlMs?: number;
}

export function createRoomRegistry(options: RoomRegistryOptions = {}): RoomRegistry {
  const { emptyRoomTtlMs = DEFAULT_EMPTY_ROOM_TTL_MS } = options;
  const rooms = new Map<RoomCode, RoomEntry>();

  return {
    has: (code) => rooms.has(code),

    get: (code) => rooms.get(code)?.room,

    save: (room, now) => {
      const isEmpty = room.players.length === 0;
      const previous = rooms.get(room.code);
      rooms.set(room.code, {
        room,
        // Keep the original timestamp if it was already empty, so the TTL
        // measures how long it has been empty rather than restarting on every
        // save.
        emptySince: isEmpty ? (previous?.emptySince ?? now) : undefined,
      });
    },

    remove: (code) => {
      rooms.delete(code);
    },

    sweepEmpty: (now) => {
      let removed = 0;
      for (const [code, entry] of rooms) {
        if (entry.emptySince !== undefined && now - entry.emptySince >= emptyRoomTtlMs) {
          rooms.delete(code);
          removed += 1;
        }
      }
      return removed;
    },

    get size() {
      return rooms.size;
    },

    codes: () => [...rooms.keys()],
  };
}

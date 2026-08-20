/**
 * The socket layer. Deliberately thin.
 *
 * Every handler does the same four things: resolve the room this socket is in,
 * call a pure reducer from `@roundtable/shared`, save the result, and broadcast
 * the new snapshot to everyone in the room. No turn logic, no seat arithmetic,
 * no direction handling lives here — that all got settled in Phase 2 without a
 * network in the loop, which is exactly why this file is short.
 *
 * The broadcast goes to the whole room *including* the player who acted. They
 * get their new state the same way everyone else does, so no client is ever
 * running ahead of the server on an optimistic guess.
 */

import { randomUUID } from "node:crypto";

import {
  createRoom,
  generateRoomCode,
  isValidRoomCode,
  joinRoom,
  leaveRoom,
  nextTurn,
  normalizeRoomCode,
  previousTurn,
  reverseDirection,
} from "@roundtable/shared";
import type { Ack, RoomError, RoomState } from "@roundtable/shared";

import type { RoomRegistry } from "./roomRegistry";
import type { RoundTableIo, RoundTableSocket } from "./socketTypes";

/** T-021 formalises configuration; this is a sane table default until then. */
export const DEFAULT_TURN_DURATION_MS = 60 * 1000;

export interface HandlerOptions {
  readonly registry: RoomRegistry;
  readonly turnDurationMs?: number;
  readonly now?: () => number;
  readonly generatePlayerId?: () => string;
}

function failure(code: RoomError["code"], message: string): Ack<never> {
  return { ok: false, error: { code, message } };
}

export function registerRoomHandlers(io: RoundTableIo, options: HandlerOptions): void {
  const {
    registry,
    turnDurationMs = DEFAULT_TURN_DURATION_MS,
    now = () => Date.now(),
    generatePlayerId = () => randomUUID(),
  } = options;

  /** Saves and broadcasts in one step, so no path can do one without the other. */
  function publish(room: RoomState): void {
    registry.save(room, now());
    io.to(room.code).emit("room_state", room);
  }

  /**
   * Resolves the room a socket is acting on.
   *
   * Returns a typed error rather than throwing, because every caller needs to
   * hand that straight back through an ack.
   */
  function roomFor(socket: RoundTableSocket): Ack<RoomState> {
    const code = socket.data.roomCode;
    if (code === undefined) {
      return failure("NOT_IN_ROOM", "This connection is not in a room.");
    }
    const room = registry.get(code);
    if (!room) {
      // The room was swept or removed while this socket still thought it was
      // seated. Treat it as not being in a room rather than crashing.
      return failure("NOT_IN_ROOM", "That room no longer exists.");
    }
    return { ok: true, data: room };
  }

  /** Shared shape for next / previous / reverse. */
  function applyTurnAction(
    socket: RoundTableSocket,
    ack: (result: Ack<null>) => void,
    apply: (room: RoomState) => RoomState,
  ): void {
    const current = roomFor(socket);
    if (!current.ok) {
      ack(current);
      return;
    }
    publish(apply(current.data));
    ack({ ok: true, data: null });
  }

  io.on("connection", (socket) => {
    socket.data.playerId = undefined;
    socket.data.roomCode = undefined;

    socket.on("create_room", (payload, ack) => {
      if (socket.data.roomCode !== undefined) {
        ack(failure("ALREADY_IN_ROOM", "This connection is already in a room."));
        return;
      }

      const code = generateRoomCode({ isTaken: (candidate) => registry.has(candidate) });
      const playerId = generatePlayerId();

      const result = createRoom({
        code,
        creator: { id: playerId, name: payload.name },
        now: now(),
        turnDurationMs,
      });
      if (!result.ok) {
        ack(result);
        return;
      }

      socket.data.playerId = playerId;
      socket.data.roomCode = code;
      void socket.join(code);
      publish(result.data);

      ack({ ok: true, data: { playerId, room: result.data } });
    });

    socket.on("join_room", (payload, ack) => {
      if (socket.data.roomCode !== undefined) {
        ack(failure("ALREADY_IN_ROOM", "This connection is already in a room."));
        return;
      }
      // Players type what they heard: lowercase, with spaces or a hyphen.
      // Normalise before judging the code invalid.
      if (!isValidRoomCode(payload.code)) {
        ack(failure("INVALID_CODE", "That is not a valid room code."));
        return;
      }

      const code = normalizeRoomCode(payload.code);
      const room = registry.get(code);
      if (!room) {
        ack(failure("ROOM_NOT_FOUND", "No room is using that code."));
        return;
      }

      const playerId = generatePlayerId();
      const result = joinRoom(room, { id: playerId, name: payload.name });
      if (!result.ok) {
        ack(result);
        return;
      }

      socket.data.playerId = playerId;
      socket.data.roomCode = code;
      void socket.join(code);
      publish(result.data);

      ack({ ok: true, data: { playerId, room: result.data } });
    });

    socket.on("leave_room", (ack) => {
      const current = roomFor(socket);
      const playerId = socket.data.playerId;
      if (!current.ok || playerId === undefined) {
        ack(current.ok ? failure("NOT_IN_ROOM", "This connection has no player.") : current);
        return;
      }

      const result = leaveRoom(current.data, playerId, now());
      if (!result.ok) {
        ack(result);
        return;
      }

      void socket.leave(current.data.code);
      socket.data.playerId = undefined;
      socket.data.roomCode = undefined;
      publish(result.data);

      ack({ ok: true, data: null });
    });

    socket.on("next_turn", (ack) => {
      applyTurnAction(socket, ack, (room) => nextTurn(room, now()));
    });

    socket.on("previous_turn", (ack) => {
      applyTurnAction(socket, ack, (room) => previousTurn(room, now()));
    });

    socket.on("reverse_direction", (ack) => {
      // No `now`: reversing does not change whose turn it is, so it must not
      // restart the clock. See turnTimer.ts.
      applyTurnAction(socket, ack, reverseDirection);
    });

    socket.on("disconnect", () => {
      /**
       * Provisional, and replaced by T-012. Dropping the seat outright is wrong
       * for a phone that merely locked its screen — T-012 marks the player
       * disconnected and holds the seat for a grace period. Until then, doing
       * nothing would strand every departed player in the ring forever and stop
       * rooms from ever going empty, so the TTL sweep would never fire.
       */
      const code = socket.data.roomCode;
      const playerId = socket.data.playerId;
      if (code === undefined || playerId === undefined) return;

      const room = registry.get(code);
      if (!room) return;

      const result = leaveRoom(room, playerId, now());
      if (result.ok) publish(result.data);
    });
  });
}

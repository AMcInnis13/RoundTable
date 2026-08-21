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
  setPlayerConnected,
} from "@roundtable/shared";
import type { Ack, RoomError, RoomState } from "@roundtable/shared";

import { createPendingDisconnects, DEFAULT_DISCONNECT_GRACE_MS } from "./pendingDisconnects";
import type { RoomRegistry } from "./roomRegistry";
import type { RoundTableIo, RoundTableSocket } from "./socketTypes";

/** T-021 formalises configuration; this is a sane table default until then. */
export const DEFAULT_TURN_DURATION_MS = 60 * 1000;

export interface HandlerOptions {
  readonly registry: RoomRegistry;
  readonly turnDurationMs?: number;
  readonly disconnectGraceMs?: number;
  readonly now?: () => number;
  readonly generatePlayerId?: () => string;
}

export interface RoomHandlers {
  /**
   * Reclaims expired seats and empty rooms. Driven by the server's interval in
   * production and called directly by tests, so time is an argument rather than
   * something to wait for.
   */
  sweep: (now: number) => void;
}

function failure(code: RoomError["code"], message: string): Ack<never> {
  return { ok: false, error: { code, message } };
}

export function registerRoomHandlers(io: RoundTableIo, options: HandlerOptions): RoomHandlers {
  const {
    registry,
    turnDurationMs = DEFAULT_TURN_DURATION_MS,
    disconnectGraceMs = DEFAULT_DISCONNECT_GRACE_MS,
    now = () => Date.now(),
    generatePlayerId = () => randomUUID(),
  } = options;

  const pending = createPendingDisconnects();

  /**
   * Which socket currently holds each seat, keyed by room and player.
   *
   * Needed because a seat can outlive the socket that opened it. When a player
   * reconnects, the old socket's `disconnect` may still be in flight — sockets
   * close asynchronously and the new connection can be fully established first.
   * Without this check that late event would mark a player disconnected who is
   * demonstrably back, and the next sweep would evict them from a game they are
   * actively playing.
   */
  const seatOwner = new Map<string, string>();

  const seatKey = (code: string, playerId: string): string => `${code} ${playerId}`;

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
      seatOwner.set(seatKey(code, playerId), socket.id);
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

      // Reclaiming a seat: the caller presented an id that is still in the ring,
      // so they get their original position back rather than a new seat at the
      // end. Their name is left as-is — the seat is the thing being restored.
      const returning = payload.playerId;
      if (returning !== undefined && room.players.some((player) => player.id === returning)) {
        const result = setPlayerConnected(room, returning, true);
        if (!result.ok) {
          ack(result);
          return;
        }

        pending.clear(code, returning);
        socket.data.playerId = returning;
        socket.data.roomCode = code;
        seatOwner.set(seatKey(code, returning), socket.id);
        void socket.join(code);
        publish(result.data);

        ack({ ok: true, data: { playerId: returning, room: result.data } });
        return;
      }

      // Either a first-time join, or a return after the grace period already
      // reclaimed the seat. Both become an ordinary join — arriving as a new
      // player beats being told no.
      const playerId = generatePlayerId();
      const result = joinRoom(room, { id: playerId, name: payload.name });
      if (!result.ok) {
        ack(result);
        return;
      }

      socket.data.playerId = playerId;
      socket.data.roomCode = code;
      seatOwner.set(seatKey(code, playerId), socket.id);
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
      seatOwner.delete(seatKey(current.data.code, playerId));
      pending.clear(current.data.code, playerId);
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

    socket.on("sync_time", (_clientSentAt, ack) => {
      /**
       * Deliberately unconditional: no room required, no state touched. A
       * client needs its offset before it can render a countdown, which may be
       * before it has joined anything — and gating this behind membership would
       * mean the first room_state arrives with no way to interpret its
       * timestamps.
       *
       * `clientSentAt` is unused here. The client already holds it, and pairing
       * it with the arrival time is a client-side calculation; the server's
       * only job is to answer honestly and fast, since every millisecond it
       * spends here becomes error in the estimate.
       */
      ack(now());
    });

    socket.on("disconnect", () => {
      /**
       * The seat is held, not vacated. A phone that locks its screen drops the
       * socket, and rebuilding the seat ring every time that happens would be
       * far more disruptive than showing the player greyed out for a moment.
       *
       * `leave_room` is the explicit way to give up a seat; this is not that.
       */
      const code = socket.data.roomCode;
      const playerId = socket.data.playerId;
      if (code === undefined || playerId === undefined) return;

      const key = seatKey(code, playerId);
      if (seatOwner.get(key) !== socket.id) {
        // The player already reconnected on a newer socket. This event is a
        // straggler from the old one and must not touch their seat.
        return;
      }
      seatOwner.delete(key);

      const room = registry.get(code);
      if (!room) return;

      const result = setPlayerConnected(room, playerId, false);
      if (!result.ok) return;

      pending.mark(code, playerId, now());
      publish(result.data);
    });
  });

  return {
    sweep: (at: number) => {
      // Expire held seats first, so a room emptied by that expiry is eligible
      // for the TTL sweep in the same pass rather than lingering a cycle.
      for (const { code, playerId } of pending.expired(at, disconnectGraceMs)) {
        const room = registry.get(code);
        if (!room) continue;

        seatOwner.delete(seatKey(code, playerId));
        const result = leaveRoom(room, playerId, at);
        if (result.ok) publish(result.data);
      }

      registry.sweepEmpty(at);
    },
  };
}

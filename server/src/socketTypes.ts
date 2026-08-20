/**
 * Server-side socket types, bound to the shared event contract.
 *
 * Typing the `Server` and `Socket` generics here means every handler is checked
 * against `ClientToServerEvents` rather than trusted to match it — a misspelled
 * event name or a wrong ack shape fails `tsc` instead of failing silently at
 * runtime against a client that is listening for something else.
 */

import type { Server as SocketServer, Socket } from "socket.io";

import type {
  ClientToServerEvents,
  PlayerId,
  RoomCode,
  ServerToClientEvents,
} from "@roundtable/shared";

/** No server-to-server events: v1 is a single instance with no adapter. */
export type InterServerEvents = Record<string, never>;

/**
 * Per-connection state. Kept on the socket rather than in a side map so it
 * cannot outlive the connection it describes.
 */
export interface SocketData {
  playerId: PlayerId | undefined;
  roomCode: RoomCode | undefined;
}

export type RoundTableIo = SocketServer<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export type RoundTableSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

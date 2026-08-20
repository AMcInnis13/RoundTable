/**
 * Builds the HTTP + Socket.io server without starting it.
 *
 * Construction is separated from listening so tests can start an instance on an
 * ephemeral port and shut it down cleanly, rather than fighting over a fixed
 * one. `index.ts` is the only place that binds.
 */

import { createServer as createHttpServer } from "node:http";
import type { Server as HttpServer } from "node:http";

import express from "express";
import type { Express } from "express";
import { Server as SocketServer } from "socket.io";

import { registerRoomHandlers } from "./registerHandlers";
import { createRoomRegistry } from "./roomRegistry";
import type { RoomRegistry } from "./roomRegistry";
import type { InterServerEvents, RoundTableIo, SocketData } from "./socketTypes";
import type { ClientToServerEvents, ServerToClientEvents } from "@roundtable/shared";

/** How often empty rooms are reclaimed. Cheap: it walks a map of tens of entries. */
export const DEFAULT_SWEEP_INTERVAL_MS = 60 * 1000;

export interface RoundTableServer {
  readonly app: Express;
  readonly httpServer: HttpServer;
  readonly io: RoundTableIo;
  readonly registry: RoomRegistry;
  /**
   * Runs the reclaim pass — expired seats, then empty rooms. Exposed so tests
   * can advance time directly instead of waiting out a grace period in real
   * seconds.
   */
  readonly sweep: (now: number) => void;
  /** Stops the sweep timer and closes the socket and HTTP servers. */
  readonly close: () => Promise<void>;
}

export interface CreateServerOptions {
  /**
   * Allowed CORS origin. `*` while the app is the only client and there is
   * nothing to protect — T-021 makes this configurable, and T-024 will want it
   * narrowed once the server is public.
   */
  readonly corsOrigin?: string;
  readonly turnDurationMs?: number;
  readonly emptyRoomTtlMs?: number;
  readonly disconnectGraceMs?: number;
  readonly sweepIntervalMs?: number;
  /** Injectable so tests can drive time rather than wait for it. */
  readonly now?: () => number;
  readonly generatePlayerId?: () => string;
}

export function createRoundTableServer(options: CreateServerOptions = {}): RoundTableServer {
  const {
    corsOrigin = "*",
    turnDurationMs,
    emptyRoomTtlMs,
    disconnectGraceMs,
    sweepIntervalMs = DEFAULT_SWEEP_INTERVAL_MS,
    now = () => Date.now(),
    generatePlayerId,
  } = options;

  const app = express();
  app.use(express.json());

  /**
   * Liveness probe. Northflank polls this to decide whether the instance is
   * healthy (T-024), so it must stay cheap and must not touch room state.
   */
  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  const httpServer = createHttpServer(app);

  const io: RoundTableIo = new SocketServer<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, { cors: { origin: corsOrigin } });

  const registry = createRoomRegistry(emptyRoomTtlMs === undefined ? {} : { emptyRoomTtlMs });

  const handlers = registerRoomHandlers(io, {
    registry,
    ...(turnDurationMs === undefined ? {} : { turnDurationMs }),
    ...(disconnectGraceMs === undefined ? {} : { disconnectGraceMs }),
    now,
    ...(generatePlayerId === undefined ? {} : { generatePlayerId }),
  });

  // `unref` so a running sweep never keeps the process — or a test run — alive.
  const sweepTimer = setInterval(() => {
    handlers.sweep(now());
  }, sweepIntervalMs);
  sweepTimer.unref();

  return {
    app,
    httpServer,
    io,
    registry,
    sweep: handlers.sweep,
    close: async () => {
      clearInterval(sweepTimer);
      // Closing io also closes the HTTP server it was attached to.
      await new Promise<void>((resolve) => {
        io.close(() => {
          resolve();
        });
      });
    },
  };
}

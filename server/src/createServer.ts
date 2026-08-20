/**
 * Builds the HTTP + Socket.io server without starting it.
 *
 * Construction is separated from listening so tests can start an instance on an
 * ephemeral port and shut it down cleanly, rather than fighting over a fixed
 * one. `index.ts` is the only place that binds.
 *
 * **Scope:** this is bootstrap only. No socket event handlers are registered
 * here — T-011 wires the contract to the Phase 2 reducers.
 */

import { createServer as createHttpServer } from "node:http";
import type { Server as HttpServer } from "node:http";

import express from "express";
import type { Express } from "express";
import { Server as SocketServer } from "socket.io";

import type { ClientToServerEvents, ServerToClientEvents } from "@roundtable/shared";

export type RoundTableIo = SocketServer<ClientToServerEvents, ServerToClientEvents>;

export interface RoundTableServer {
  readonly app: Express;
  readonly httpServer: HttpServer;
  readonly io: RoundTableIo;
}

export interface CreateServerOptions {
  /**
   * Allowed CORS origin. `*` while the app is the only client and there is
   * nothing to protect — T-021 makes this configurable, and T-024 will want it
   * narrowed once the server is public.
   */
  readonly corsOrigin?: string;
}

export function createRoundTableServer(options: CreateServerOptions = {}): RoundTableServer {
  const { corsOrigin = "*" } = options;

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

  const io: RoundTableIo = new SocketServer<ClientToServerEvents, ServerToClientEvents>(
    httpServer,
    { cors: { origin: corsOrigin } },
  );

  return { app, httpServer, io };
}

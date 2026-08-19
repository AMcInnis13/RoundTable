# TASKS

**Project:** RoundTable — real-time turn tracking for tabletop games.
**v1 done means:** two phones on the same wifi, one creates a room and reads out the code, the
other joins. Both see the same ordered seat list, the same highlighted current player, the same
direction arrow, and the same counting-down turn timer. Tapping Next or Reverse on either device
updates the other in under a second.

State markers: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked

---

## Phase 1 — Foundation

- [ ] **T-001** Initialize the npm workspaces root
  - Root `package.json` is private, workspaces `["packages/*", "server", "app"]`, with the
    `test` / `typecheck` / `lint` scripts named in `CLAUDE.md`.
  - Notes: `git init` and `.gitignore` were done during bootstrap, because Step 8 of the
    bootstrap needed a repo to commit into. The repo root is now `RoundTable/`, verified with
    `git rev-parse --show-toplevel`. Only the workspaces setup remains.
  - Verify: `npm install` exits 0

- [ ] **T-002** Create `@roundtable/shared` package with strict TypeScript
  - Depends: T-001
  - Source-only package (no build step); server and app consume the TS directly.
    `strict: true`, `noUncheckedIndexedAccess: true`.
  - Verify: `npm run typecheck` exits 0

- [ ] **T-003** Set up Vitest at the workspace root
  - Depends: T-001
  - One root Vitest config covering `packages/shared` and `server`. Include one trivial passing
    test so the harness itself is proven.
  - Verify: `npm test` runs and reports 0 failures

- [ ] **T-004** Set up ESLint and Prettier
  - Depends: T-002
  - Verify: `npm run lint` exits 0

---

## Phase 2 — Domain model (pure functions, no network)

> Everything in this phase is plain TypeScript in `@roundtable/shared` with unit tests.
> The server later becomes a thin socket wrapper around it. This is deliberate: turn-order
> wraparound and direction reversal are where the bugs live, and they are much cheaper to get
> right without a socket in the loop.

- [ ] **T-005** Define room/player types and the socket event contract
  - Depends: T-002
  - `RoomState`, `Player`, `Direction`, and typed `ClientToServerEvents` /
    `ServerToClientEvents` maps. Server is authoritative and broadcasts a full `room_state`
    snapshot on every change — no client-side state diffing in v1.
  - Verify: `npm run typecheck` exits 0

- [ ] **T-006** Room code generator
  - Depends: T-005
  - Fixed-length code from an unambiguous alphabet (no O/0, I/1/L). Must be readable aloud
    across a table. Caller-supplied collision check.
  - Verify: `npm test -- roomCode` passes

- [ ] **T-007** Pure room reducer — create, join, leave, seat assignment
  - Depends: T-005
  - Joining appends to the seat ring. Leaving must not corrupt `currentSeatIndex` when the
    leaver sits before, at, or after the current seat. Duplicate names allowed; duplicate
    player IDs are not.
  - Verify: `npm test -- roomReducer` passes

- [ ] **T-008** Pure turn logic — next, previous, reverse
  - Depends: T-007
  - `next` moves one seat in the current direction with wraparound; `previous` moves against it;
    `reverse` flips direction without advancing the pointer. Disconnected players are skipped.
    Must behave correctly at 1 player and at 2 players (where cw and ccw are indistinguishable).
  - Verify: `npm test -- turnLogic` passes

- [ ] **T-009** Turn timer state
  - Depends: T-008
  - Store `turnStartedAt` and `turnDurationMs` only. Remaining time is *derived*, never stored
    or ticked server-side — that keeps all devices agreeing without a broadcast every second.
    Advancing or reversing a turn resets `turnStartedAt`.
  - Verify: `npm test -- turnTimer` passes

---

## Phase 3 — Server

- [ ] **T-010** Express + Socket.io server bootstrap
  - Depends: T-003, T-005
  - Binds `0.0.0.0` so phones on the LAN can reach it. Prints its LAN IP and port on start so
    you can type it into the app. `GET /health` returns 200.
  - Verify: `npm test -- serverHealth` passes

- [ ] **T-011** Wire socket handlers to the reducer, with an in-memory room registry
  - Depends: T-007, T-010
  - Rooms live in a `Map`, keyed by code. Every mutation goes through the Phase 2 reducer and
    broadcasts the resulting snapshot to the room. Empty rooms are swept after a TTL.
  - Verify: `npm test -- socketIntegration` passes (real `socket.io-client` against a real server)

- [ ] **T-012** Disconnect and reconnect handling
  - Depends: T-011
  - A dropped socket marks its player `connected: false` and keeps the seat for a grace period —
    it does not vacate the ring, because a phone locking its screen mid-game must not reshuffle
    everyone's seats. Reconnect with the same player ID reclaims the seat.
  - Verify: `npm test -- reconnect` passes

- [ ] **T-013** Server clock sync event
  - Depends: T-010
  - Server emits its own timestamp so each client can compute an offset. Without this, the timer
    reads differently on every phone.
  - Verify: `npm test -- clockSync` passes

---

## Phase 4 — App (Expo + TypeScript)

- [ ] **T-014** Initialize the Expo app and make the monorepo import work
  - Depends: T-002, T-004
  - Expo managed workflow, TypeScript. Metro must resolve `@roundtable/shared` from the
    workspace root — this needs explicit `metro.config.js` `watchFolders` and
    `nodeModulesPaths`. Prove the import by using a real shared symbol on screen.
  - Verify: `npm run typecheck` exits 0 and `npx expo export --platform android` exits 0

- [ ] **T-015** Typed socket client service
  - Depends: T-013, T-014
  - Wraps `socket.io-client` with the shared event types. Owns connection state and exposes the
    latest room snapshot. Server URL is user-entered (LAN IP) and persisted locally.
  - Verify: `npm test -- socketClient` passes

- [ ] **T-016** Home screen — create room / join by code
  - Depends: T-015
  - Name entry, server address entry, Create and Join. Invalid or unknown codes show an error
    rather than hanging.
  - Verify: `npx expo export --platform android` exits 0, plus manual check on device

- [ ] **T-017** Room screen — seat list, current player, direction arrow
  - Depends: T-016
  - Ordered seats, current player clearly highlighted, direction arrow, room code always visible
    so a latecomer can join. Disconnected players are visibly dimmed.
  - Verify: `npx expo export --platform android` exits 0, plus manual check on device

- [ ] **T-018** Turn controls — Next, Previous, Reverse
  - Depends: T-017
  - Any player can act in v1 (no turn enforcement — the table polices itself, and a host-only
    lock is a v2 question).
  - Verify: two devices in one room; an action on either updates the other in under a second

- [ ] **T-019** Turn timer display
  - Depends: T-009, T-018
  - Counts down locally from `turnStartedAt + turnDurationMs`, corrected by the T-013 clock
    offset. Expiry is shown, not enforced.
  - Verify: `npm test -- clockOffset` passes, plus two devices showing the same remaining time

- [ ] **T-020** Connection status and reconnect UI
  - Depends: T-012, T-017
  - A persistent banner when disconnected or reconnecting. Silent failure is the worst outcome
    for a shared-truth app — a stale screen that looks live is worse than a visible error.
  - Verify: kill the server with two devices connected; both show disconnected, both recover on
    restart

---

## Phase 5 — v1 completion

- [ ] **T-021** Server configuration via environment
  - Depends: T-011
  - Port, default turn duration, room TTL. Documented defaults, no secrets.
  - Verify: `npm test -- config` passes

- [ ] **T-022** README with LAN setup instructions
  - Depends: T-014, T-021
  - How to start the server, find the LAN IP on Windows, and connect Expo Go. Includes the
    Windows Firewall prompt, which will otherwise silently block the phones.
  - Verify: follow the README from a clean shell and reach a running server plus a loaded app

- [ ] **T-023** Two-device end-to-end smoke test
  - Depends: T-018, T-019, T-020, T-022
  - Written checklist walking the full v1 "done" scenario, run and recorded.
  - Verify: every checklist item passes, recorded in `status.md`

---

## Backlog — discovered, unscheduled

- [ ] **T-024** Deploy the server to a host (Render / Fly / Railway) so play works off-LAN
- [ ] **T-025** Host-only turn control lock
- [ ] **T-026** Drag-to-reorder seats
- [ ] **T-027** Haptics and sound on turn change
- [ ] **T-028** Persist room state so a server restart doesn't drop a game in progress
- [ ] **T-029** Spectator mode
- [ ] **T-030** Room rejoin after full app kill

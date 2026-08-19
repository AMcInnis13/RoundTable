# CLAUDE.md — RoundTable

## Project overview

RoundTable is a cross-platform mobile app for real-time turn tracking at a tabletop. Players join a
shared room with a spoken-aloud code; every device then shows the same ordered seat ring, the same
current-player pointer, the same direction arrow, and the same turn timer.

**v1 is done when** two phones on the same wifi can join one room and a Next or Reverse tap on
either device updates the other in under a second, with matching timers.

## Stack & conventions

- **TypeScript everywhere**, `strict: true` and `noUncheckedIndexedAccess: true`. No `any`.
- **npm workspaces** monorepo. Node 24, npm 11.
  - `packages/shared` — `@roundtable/shared`. Types, the socket event contract, and all pure
    domain logic. Source-only, no build step; consumers import the TS directly.
  - `server` — `@roundtable/server`. Express + Socket.io. A thin wrapper over `shared`.
  - `app` — `@roundtable/app`. Expo managed workflow, run via Expo Go.
- **The server is authoritative.** Every mutation goes through a pure reducer in `shared`, and the
  server broadcasts a full `room_state` snapshot to the room. Clients never mutate local state
  optimistically and never diff — they render the last snapshot received.
- **The turn timer is never ticked server-side.** State holds only `turnStartedAt` and
  `turnDurationMs`; remaining time is derived on each client, corrected by a server clock offset.
- **Domain logic must be a pure function before it is a socket handler.** Turn wraparound and
  direction reversal are tested without a network in the loop.
- Test files sit next to their source as `*.test.ts`.
- Rooms are in-memory only. A server restart ends the games in progress; that is accepted for v1.

## Commands

Run from the repo root.

```
npm install                              # install all workspaces
npm test                                 # vitest, shared + server
npm test -- <pattern>                    # single suite, e.g. npm test -- turnLogic
npm run typecheck                        # tsc --noEmit across all workspaces
npm run lint                             # eslint
npm run dev -w @roundtable/server        # start the socket server, prints its LAN IP
npm run start -w @roundtable/app         # expo start, scan the QR with Expo Go
npx expo export --platform android       # headless app build check (run from app/)
```

## Constraints

**Out of scope for v1** — do not build these, and do not let a task drift into them:

- Accounts, auth, or any user identity beyond a per-session name
- Persistence of any kind (no database, no room state surviving a restart)
- Push notifications
- Game-specific rules: life totals, scores, dice, decks, phases
- Spectator mode, host-only controls, drag-to-reorder seats
- Deployment or hosting — v1 is LAN-only. Off-LAN play is backlog T-024.
- App store submission

**Never:**

- Mark a task `[x]` without pasting the actual passing output of its Verify command.
- Duplicate the socket event contract into `server` or `app`. It lives in `shared`, once.
- Add a dependency that is not required by the current task.
- Broadcast per-second timer ticks from the server.

---

## The Iterative Loop

**Run exactly one task per invocation, then stop.** Stopping is a feature: it gives the user a
review checkpoint and keeps context windows clean.

### 1. Orient

Read `status.md`, then `TASKS.md`. Read nothing else until you know which task you're on.
If they disagree, `TASKS.md` wins — fix `status.md` and note the correction.

### 2. Select

Take the lowest-numbered task that is not `[x]`, not `[!]`, and whose dependencies are all `[x]`.
Prefer resuming an existing `[~]` over starting new work. If every candidate is blocked, do not
invent work — report the blockers and stop.

### 3. Claim

State the task ID and title, and what verification will run. Mark it `[~]` in `TASKS.md` **now**,
before writing code, so an interrupted session leaves a truthful record.

### 4. Execute

Implement only what this task describes. If you discover adjacent work:

- **Blocks this task** → do the minimum needed and note it in the task's `Notes`.
- **Doesn't block it** → append to the `Backlog` section of `TASKS.md` with a new ID. Do not do it.

If the task turns out to be larger than one session, split it: mark the original `[x]` if its stated
verification passes, and file the remainder as new tasks. Never silently expand a task's scope.

### 5. Verify

Run the task's **Verify** command. Paste the actual result. If it fails, fix and re-run.
Never mark `[x]` on an unrun or failing check — a false green corrupts every later decision.

### 6. Record

Update `TASKS.md`:

- Passed → `[x]`, add `Done: <date>`
- Partial → keep `[~]`, rewrite the `Progress` line to describe the *actual* state
- Blocked → `[!]`, add a `Blocked:` line stating what's needed and who can unblock it

Update `status.md`: rewrite the snapshot, refresh blockers, prepend a history entry.
History entries are for a human returning cold — what happened, what it means, what's next.
Not a diff summary.

### 7. Commit

One commit per task: `<type>(T-0NN): <description>`, e.g. `feat(T-004): add auth middleware`.
Include the task file updates in the same commit so the record and the code move together.

### 8. Report and stop

Two or three sentences: what was done, verification result, what's next. Then **stop.**
Do not start the next task. Do not ask whether to continue — the user will say so.

### Loop invariants

- `TASKS.md` and `status.md` are updated in the **same run** as the work they describe.
- No task is `[x]` without a passing verification pasted into the conversation.
- Exactly one task is `[~]` at any time.
- New work becomes a task; it never becomes untracked scope.

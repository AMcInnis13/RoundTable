# STATUS

_Updated: 2026-08-19 16:58_

## Snapshot

- **Phase:** 3 of 5 — Server
- **Progress:** 12 / 30 tasks complete
- **Current:** none — T-011 complete, nothing claimed
- **Next:** T-012 — Disconnect and reconnect handling
- **Health:** 0 blockers, 1 watch item, 1 decision awaiting review. `npm run verify` green: 131
  tests, typecheck and lint clean across both workspaces.

## Blockers

None.

## Awaiting review — one deliberate deviation

**T-009 did not implement "reversing resets the turn clock", which its own task text called
for.** T-008 had established that `reverseDirection` leaves the pointer where it is, so the turn
does not change hands; resetting would hand the current player a fresh full timer every time they
tapped Reverse. Since Reverse is most often used to *correct* the arrow rather than as a play,
that reads as free time rather than a feature.

The rule implemented instead is one sentence: **the clock resets when the turn changes hands, and
only then.** Flipping it back is a two-line change — give `reverseDirection` a `now` and wrap in
`startTurn`. Say so if you want the original behaviour.

## Watch items

- **TypeScript is pinned to `~6.0.3`, not 7.x.** `typescript-eslint@8.67.0` requires
  `>=4.8.4 <6.1.0`, so 7.0.2 was genuinely incompatible. 6.0.3 is stable and inside that range,
  which beat the `~5.9` fallback originally planned. The `~` is load-bearing: `^6.0.3` would
  allow 6.1.x and break the peer again. **T-014 is the last unknown** — Expo templates may
  expect 5.x. If so it's one command (`npm i -D typescript@~5.9`) and no config changes, since
  `tsconfig.base.json` uses no 6.x-only options.

## Open questions

- **T-031 (GitHub Actions CI gate) is marked optional.** Northflank deploys on its own, so this
  only exists to make a red test suite visible before it ships. Drop it if it feels like
  ceremony — nothing depends on it.

## Recent history

### 2026-08-19 16:58 — T-011 → complete
Socket handlers wired to the Phase 2 reducers, backed by an in-memory registry. 131 tests green,
19 of them real `socket.io-client` connections against a real server on an ephemeral port.

**The payoff for Phase 2's ordering showed up here.** `registerHandlers.ts` contains no turn
logic, no seat arithmetic, and no direction handling — every handler resolves the room, calls a
pure reducer, saves, and broadcasts. All the hard reasoning about wraparound and disconnected
seats was settled without a socket in the loop, so this file had nothing left to get wrong.

`publish()` saves and broadcasts in one step, so no code path can persist a mutation without
telling the room about it. The broadcast includes the player who acted, which is what stops any
client from running ahead of the server on an optimistic guess.

The empty-room TTL turned out to be more than memory hygiene. It gives a table a window to rejoin
the code they just read aloud, instead of finding it gone because everyone happened to background
their phones at the same moment. The registry keeps the original `emptySince` across saves so the
TTL measures how long a room has been empty rather than restarting on every write, and the sweep
interval is `unref()`d — a background timer that keeps a test run alive is its own kind of bug.

**Two verification steps beyond the stated command, both of which paid.** Integration suites over
real sockets are the classic flaky test, so it was run five times: 19/19 every time. Then, to
check the broadcast assertions were not quietly resolving off a stale event, `publish` was swapped
for a save-only call. Exactly the four broadcast tests failed and the other fifteen passed — and
**the ack still returned `ok`**. A suite that only checked `result.ok` would have stayed
completely green over a server that never told anyone anything. That is the failure this suite
exists to catch, and it demonstrably catches it.

One wrinkle worth remembering: `git checkout --` could not revert that probe, because the file was
new and git had never seen it. Untracked files have no version to restore, so a probe in one needs
an explicit undo rather than a git one.

Two known holes, both owned by later tasks. `disconnect` currently removes the player outright —
wrong for a phone that merely locked its screen, and T-012 replaces it — but doing nothing would
strand departed players in the ring forever, so rooms would never go empty and the TTL sweep would
never fire. And `sync_time` is declared in the contract with no handler; T-013 owns it, and no
client calls it yet.

Next session picks up T-012.

### 2026-08-19 16:41 — T-010 → complete, Phase 3 begins
The `server` workspace exists — the path T-001 declared and left empty. Express 5 with
`GET /health`, a Socket.io instance typed against the shared contract, and LAN address discovery
for local development. 112 tests green; typecheck now covers two workspaces.

**Construction is deliberately separate from listening.** `createRoundTableServer()` builds the
app, HTTP server, and `io` without binding; `index.ts` is the only place that listens. That lets
every test start its own instance on port 0 and tear it down, rather than contending for a fixed
port with each other or with a dev server the developer forgot to stop. Tests that fail because
something else holds port 3000 are the kind that erode trust in the suite.

The Socket.io instance is typed `Server<ClientToServerEvents, ServerToClientEvents>`, so T-011's
handlers will be **checked against the contract rather than trusted to match it**. That is the
payoff for the shared package existing at all.

**The suite would have missed the thing the task actually asked for.** `serverHealth.test.ts`
exercises `createRoundTableServer` — but binding `0.0.0.0` and printing the LAN address live in
`index.ts`, which no test imports. A green gate would have said nothing about either. Verified
against a real process instead: `PORT=3999 npx tsx server/src/index.ts` printed
`listening on 0.0.0.0:3999` and `network: http://192.168.1.245:3999/health`, and `curl` got
`{"status":"ok"}` with HTTP 200 plus a 200 on the engine.io handshake. Third time now that the
stated verification and the stated requirement have not been the same thing.

Two dependency notes worth carrying forward:

- **`tsx` was added** for the dev and start scripts. Node's native type stripping cannot run this
  source directly, because `@roundtable/shared` uses extensionless relative imports that the ESM
  resolver rejects. Adding `.js` to every import in `shared` would have been the alternative, and
  more invasive for a package Metro also consumes. If running through `tsx` in production is
  unwelcome, T-024 is the place to revisit it.
- **CORS is `origin: "*"`**, which is fine while the app is the only client and there is nothing
  to protect. T-021 makes it configurable; T-024 should narrow it once the server is public.

Next session picks up T-011 — the in-memory room registry, and the first place the Phase 2
reducers get called from a socket.

### 2026-08-19 16:26 — T-009 → complete, Phase 2 done
`turnTimer.ts` holds the derivation — `turnEndsAt`, `turnElapsedMs`, `turnRemainingMs`,
`turnOvertimeMs`, `isTurnExpired` — plus `startTurn`, the single place `turnStartedAt` is ever
written. 102 tests green.

Nothing stores a countdown and nothing ticks. Two numbers on the room, `now` passed in by the
caller, and every client computes the same figure from them. That is the whole reason the server
never broadcasts per-second — and the reason T-013's clock offset matters, since an uncorrected
client clock would render a different number from everyone else's.

Both clamps are deliberate. `turnElapsedMs` cannot go negative, because a client whose corrected
clock still trails the server's would otherwise render a turn that has not begun; showing one
that just started is the less confusing lie. `turnRemainingMs` cannot go negative either —
callers wanting time *past* the limit ask `turnOvertimeMs`, which keeps "has it expired" a clean
boolean.

**The reset rule collapsed to one sentence: the clock resets when the turn changes hands, and
only then.** `nextTurn` and `previousTurn` reset, including in a room of one where the same
player takes another turn — they deliberately advanced, so a fresh timer is what they expect.
`leaveRoom` resets only when the departing player *was* the holder. `joinRoom` and
`reverseDirection` never do.

That last one is a **deviation from what T-009's task text asked for**, which said advancing *or
reversing* resets. It is flagged in Awaiting Review above rather than buried here. Briefly: T-008
had already settled that reversing does not move the pointer, so the turn has not changed hands,
and resetting would give the current player a free full timer per tap. `reverseDirection` takes
no `now` at all now, so the type signature states the semantics rather than relying on someone
reading a comment.

Also settled the question T-008 deferred: a leave that transfers the turn **does** reset. The
inheriting player should not get the two seconds their predecessor had left, and there is no
exploit in it — the leaver gives up their seat and the turn moves away from them.

`now` was threaded through `nextTurn`, `previousTurn`, and `leaveRoom` rather than left to
call-site wrapping. Wrapping would have worked and touched fewer tests, but it makes the reset
something T-011 has to remember; a required parameter makes it something T-011 cannot forget.
That cost 42 mechanical call-site updates in existing suites, done by balanced-paren matching
rather than regex, since the calls nest.

**Phase 2 is complete.** The entire turn model — seats, joins, leaves, direction, wraparound,
disconnect skipping, and the timer — is pure functions with 102 tests and no network anywhere
near it. Phase 3 wraps it in Socket.io, and that ordering is exactly what makes T-011 a thin
wrapper rather than the place all this logic gets debugged over a wire.

### 2026-08-19 16:12 — T-008 → complete
`turnLogic.ts` provides `nextTurn`, `previousTurn`, `reverseDirection`, plus the shared
`firstConnectedSeat` and `nextSeatIndex` helpers. 79 tests green across three suites.

**Answered the question T-007 handed over: yes, leaving skips disconnected players too.**
`leaveRoom` now calls `firstConnectedSeat` instead of restating adjacency, so "who is next" has
exactly one definition. Two copies of that rule sitting in two files would have drifted the first
time either was touched, and the drift would have shown up as a turn landing on the wrong person
in a live game — nearly impossible to reproduce after the fact.

Two semantics worth stating plainly, because both could reasonably have gone the other way:

- `previousTurn` steps against the direction but does **not** flip it. It is an undo, so the next
  advance still goes the original way.
- `reverseDirection` leaves the pointer where it is. The current player keeps their turn;
  reversing changes who comes *next*. Advancing as well would cost the table a turn every time
  someone reversed, which is not what the word means at a table.

**A failing test earned its keep.** I had written one asserting that `nextTurn` leaves the
pointer alone when nobody in the ring is connected. It failed — the pointer advanced one seat,
because `firstConnectedSeat` falls back to the first seat it considered rather than the caller's
previous position. That forced a real decision instead of an accidental one: advancing is
correct, since a Next that silently does nothing reads as a broken app. The test and the
docstring were both wrong; the code was right. Fixed both to say so.

Two suites sweep **every** connected/disconnected combination by bitmask, for ring sizes 1–6 in
both directions, asserting the result is always a real seat and always prefers a connected one
when any exists. Hand-picked cases would not have covered runs of consecutive disconnected
players that wrap the end of the ring, which is exactly where this logic is most likely to be
wrong.

One question still deferred, now recorded on T-009: nothing resets `turnStartedAt` yet, so a new
holder inherits a partly-elapsed turn. T-009 also needs to decide whether a *leave* that
transfers the turn restarts the clock — there is a real argument each way, since a full turn is
fairer but a player could otherwise leave and rejoin to refresh their own timer.

Next session picks up T-009, the last task in Phase 2.

### 2026-08-19 16:04 — T-007 → complete
`roomReducer.ts` provides `createRoom`, `joinRoom`, `leaveRoom`, plus `findSeatIndex` and
`currentPlayer`. All pure — nothing mutates, nothing reads the clock (`now` is injected),
nothing touches a socket. 26 new tests; the full gate is green at 47.

**The one decision worth remembering:** `leaveRoom` never patches `currentSeatIndex`
arithmetically. It resolves *which player* should hold the turn, removes the leaver, then looks
that player's new index up. An index into an array that just changed length is precisely where
off-by-one bugs live, and doing it by identity makes all three cases — leaver sits before the
current player, after them, or *is* them — fall out of a single code path instead of three
hand-tuned branches.

Two tests are **exhaustive rather than sampled**: every ring size 2–6 × every current seat ×
every leaver × both directions, asserting the index always lands on a real seat and that the turn
is never handed to the player who just left. Hand-picked cases would plausibly have missed a
wraparound combination, and this is the file where that would hurt most.

Also settled: joining never disturbs whose turn it is — a latecomer sits at the end of the table
rather than interrupting the round. And the reducers return `Ack<RoomState>`, reusing the event
contract's result type rather than inventing a parallel `Result`, so T-011 becomes close to
`ack(reducerResult)`.

`MAX_PLAYERS_PER_ROOM = 16` exists because T-005 defined a `ROOM_FULL` error that nothing could
raise. The number is a judgement call, not a protocol constraint.

**Found another gap in the gate.** `events.ts` had been unformatted since **T-005** and passed
`verify` three times, because `verify` runs typecheck, lint, and test but no format check. Same
shape as the T-006 finding — the gate did not cover what it was assumed to cover. Normalised the
formatting and filed **T-036** to add `prettier --check` to `verify`. Worth noticing that this is
the second time the *gate itself* was the thing at fault rather than the code.

Two open questions were handed to T-008 rather than answered here, both recorded on that task:

- `leaveRoom` passes the turn to the **adjacent** seat without skipping disconnected players.
  Skip semantics belong to T-008, and defining them twice would guarantee they diverge — so the
  pointer can currently rest on a disconnected player until T-008 decides.
- A leave that transfers the turn does **not** reset `turnStartedAt`, so the new holder inherits
  a partly-elapsed turn. T-009 owns timer semantics and should confirm.

Task count 29 → 30. Next session picks up T-008.

### 2026-08-19 15:52 — T-035 → complete (promoted from backlog)
`npm run verify` now chains typecheck → lint → test, ordered so the cheapest and most diagnostic
failure reports first. It is the gate; `npm test` is for iterating. Recorded in `CLAUDE.md` as a
standing rule, not just a script, so it survives a cold session.

The proof is a side-by-side against one broken file, `const wrong: Direction = "sideways"`:

- `npm test` → `21 passed`, **exit 0**. Green over code that does not compile.
- `npm run verify` → `TS2322`, **exit 2**, short-circuiting before the tests ran.

The lint stage was probed separately with a type-valid but unused variable — `no-unused-vars`,
exit 1 — so all three links of the chain are known to bite rather than assumed to. Both probes
deleted.

13 Verify lines were rewritten across T-007 through T-024 plus the app tasks. No incomplete task
now verifies on tests alone. Each keeps the name of the suite it should add, so the gate did not
cost the per-task specificity that made those lines useful.

**Also found and fixed a bookkeeping error.** T-005 was still marked `[~]` despite carrying a
`Done:` date — the completion edit rewrote its body but never flipped the marker. That breaks the
"exactly one `[~]` at a time" invariant and, left alone, would have made the next cold session
resume a finished task. Now `[x]`, with an audit confirming the rest: 7 done, 1 in progress, 0
blocked, no task carrying `Done:` without `[x]`.

Worth noting the shape of both problems this task dealt with. Neither was a bug in the product —
both were a **record that disagreed with reality**, one in the verification and one in the task
markers. Those are the failures that compound silently, because nothing fails loudly when they
happen.

Next session picks up T-007 — the seat ring, where leaving mid-game must not corrupt
`currentSeatIndex`. It is the first task to run under the new gate.

### 2026-08-19 15:34 — T-006 → complete
`roomCode.ts` ships the generator plus `normalizeRoomCode` and `isValidRoomCode`. 21 tests pass,
typecheck and lint clean. `harness.test.ts` deleted as T-003 planned, now that a real suite
exists.

Three decisions in the implementation are worth knowing before touching this file:

- **Rejection sampling, not `% 30`.** 256 is not a multiple of the 30-character alphabet, so a
  bare modulo would over-represent its first 16 characters. Bytes ≥ 240 are discarded instead.
  Small thing, but it is the difference between uniform codes and subtly biased ones.
- **Throws rather than falling back to `Math.random`.** If the platform CSPRNG is missing, code
  generation fails loudly. On a public server a predictable generator is a genuine weakness, and
  a silent downgrade is worse than an outage because nothing ever reports it.
- **`U` is excluded from the alphabet** on top of the confusable characters the task named,
  which keeps generated codes from spelling words nobody wants to read aloud at a table.

`ROOM_CODE_LENGTH` is a named constant precisely so T-032 raises it with a one-line change.

**The important finding is about verification, not the code.** T-006's stated Verify was
`npm test -- roomCode`. It passed — 21 of 21 green — while `tsc` was failing with a real
`TS2740` in `roomCode.ts`. Extracting `getRandomValues` into a variable and invoking it through
`.call` erased the generic and widened the return to `ArrayBufferView`. The tests never noticed
because **Vitest transpiles without typechecking**. Only running the full chain caught it.

That is not a one-off. Every remaining Phase 2 and Phase 3 task has a Verify of the form
`npm test -- <pattern>`, so every one of them can go green over code that does not compile. Filed
as **T-035** and flagged as a recommendation above rather than fixed inline, since it changes the
Verify line of a dozen tasks and that is the user's call.

Task count 28 → 29. Next session picks up T-007 — the seat ring, where leaving mid-game must not
corrupt `currentSeatIndex`.

### 2026-08-19 15:18 — T-005 → complete
The socket contract exists, split across `types.ts` (room and player shape) and `events.ts` (the
wire protocol), re-exported through `index.ts`. Typecheck, lint, and tests all exit 0.

Two conventions are now baked into the contract and worth understanding before touching it:

- **Requests acknowledge, state broadcasts.** A client request resolves through a typed
  `Ack<T>` carrying success or a typed error. State arrives separately, as a full `room_state`
  snapshot pushed to everyone in the room including the actor. Mixing the two — returning new
  state from the ack — would give the actor a different update path from everyone else, which is
  exactly how one device ends up authoritative over the others.
- **Snapshots, not diffs.** The server always sends the whole room. At tabletop scale the
  payload is trivial, and it removes any way for a missed delta to desync a client.

`Ack<T>` is a discriminated union on `ok`, so callers cannot reach `.data` without handling the
failure branch first — the compiler enforces error handling rather than trusting it.

Verification needed extending again, and again it mattered. A typecheck over pure type
definitions proves they *compile*, not that they *constrain* — types that are far too loose
compile perfectly. So four deliberate violations were probed, and all four were rejected:
`"clockwise"` not assignable to `Direction`, assignment to `currentSeatIndex`, assignment to
nested `players[0].connected` (confirming immutability holds through the array, not just at the
top level), and `.data` reached without narrowing the `Ack`. Probe deleted.

Two design decisions recorded rather than silently made:

- `ServerToClientEvents` holds **only** `room_state`. A `room_closed` event was considered and
  rejected — T-011 sweeps rooms only once they are empty, so there is nobody left to notify.
- `create_room` takes only a name. Turn duration comes from server config (T-021), meaning every
  room gets the same one. Letting the creator pick is now **T-033** in the backlog rather than
  quietly added here.

Also filed **T-034**: the contract's constraints were proven with a throwaway probe, so nothing
currently stops a later edit from loosening `readonly` or widening `Direction` unnoticed.
Permanent `@ts-expect-error` assertions would make that fail typecheck. Best done once the
contract settles, probably after T-013.

Task count 26 → 28. Next session picks up T-006.

### 2026-08-19 15:08 — T-004 → complete, Phase 1 done
ESLint 10.8.1 flat config with `typescript-eslint` 8.67.0 recommended, `eslint-config-prettier`
last so the two tools don't fight — formatting is Prettier's job, correctness is ESLint's.
Prettier 3.9.6 at `printWidth: 100`. `npm run lint`, `npm run typecheck`, and `npm test` all
exit 0.

**The TypeScript 7 watch item resolved better than planned.** `typescript-eslint@8.67.0` declares
`typescript: ">=4.8.4 <6.1.0"` and does refuse 7.0.2, exactly as T-004's note predicted. But the
fallback that note prescribed — pin back to `~5.9` — was written before checking what actually
exists. **TypeScript 6.0.3 is stable and inside the supported range**, so the root is pinned to
`~6.0.3` instead: current enough to be worth having, supported enough to install without
argument. The tilde is load-bearing. `^6.0.3` would permit 6.1.x and silently re-break the peer
the moment someone reinstalls.

Verification went past the stated command for the third task running, and it mattered again.
`eslint .` exits 0 whether it lints every file or **none of them** — the same shape of false
green as an empty test suite. So coverage was measured directly: `eslint . -f json` reports 4
files inspected, including both TypeScript sources. Then a probe with an unused variable and an
explicit `any` produced 2 errors and exit code 1. Both directions confirmed, probe deleted.

Prettier caught `eslint.config.js` as its first real finding — my own file, wrapped wider than
needed. Ran `npm run format`; `--check` is clean now. `*.md` is in `.prettierignore` on purpose:
the planning docs are hand-wrapped and read far more often than edited, so reformatting them
every run is pure churn.

**Phase 1 is complete.** The foundation now has a workspace, strict types, a test runner that
can go red, and a linter that actually inspects files — each verified rather than assumed. Phase
2 starts at T-005 and is where the real domain work begins: types and the socket event contract,
then the seat/turn/direction/timer logic as pure functions.

### 2026-08-19 14:44 — T-003 → complete
Vitest 4.1.11 at the workspace root, `environment: "node"`, `include` covering
`packages/*/src/**/*.test.ts` and `server/src/**/*.test.ts`. Installed with no peer conflict
against TypeScript 7, which retires half of that watch item. `npm test` reports
`Test Files 1 passed (1)` and exits 0.

Adding `"type": "module"` to the **root** `package.json` turned out to be required. Without it
`vitest.config.ts` loads as CommonJS and Vite warns that this breaks under the
`configLoader: 'native'` default planned for a future major version. Fixed now rather than
inherited as a failure later. The root is ESM anyway — `packages/shared` already declared it.

Verification went beyond the stated command again, for the same reason as T-002: a test asserting
`true === true` proves the runner *discovers* tests, not that a failure actually fails the
command — and a suite that cannot go red is worse than no suite, because it reports success
forever. Probed both directions. A deliberate `expect(1 + 1).toBe(3)` produced
`Test Files 1 failed | 1 passed (2)` and **exit code 1**. Probe deleted, final run clean.

`packages/shared/src/harness.test.ts` is a placeholder and is marked for deletion once T-006
lands real tests.

**Found a gap in the plan while doing this.** The Vitest `include` covers `packages/*` and
`server` exactly as T-003 specified — but not `app`. T-015 and T-019 are both app-side tasks that
verify with `npm test`, so they would find no tests and quietly appear to pass. Rather than widen
the config beyond what this task called for, the fix is recorded on T-015: add
`app/src/**/*.test.ts` to the include when the first app test lands, and keep app tests to pure
logic since component tests need a React Native environment that is out of scope.

Next session picks up T-004.

### 2026-08-19 14:31 — T-002 → complete
`packages/shared` exists as `@roundtable/shared`: source-only, `"type": "module"`, entry points
aimed straight at `./src/index.ts` with no build step. Compiler options live in root
`tsconfig.base.json` so `server` and `app` extend one config instead of drifting apart.

`src/index.ts` is deliberately an empty barrel. T-005 fills it with the types and event
contract; T-002 was only ever the package and its configuration.

**The verification needed more than the stated command.** `npm run typecheck` exits 0 — but over
a file containing only `export {}` that proves nothing about whether the strict flags took
effect. So strictness was checked directly: a probe file indexing `string[]` and calling a method
on the result produced `error TS18048: 'first' is possibly 'undefined'`. That error only appears
when `noUncheckedIndexedAccess` is on, since the index would otherwise be plain `string`. Probe
deleted, final run clean. Worth repeating the pattern whenever a config's verification could pass
vacuously.

Two deliberate settings beyond what the task asked for: `verbatimModuleSyntax` and
`isolatedModules`. Metro and Babel transpile file-by-file and erase types, so type-only imports
have to be explicit — without these, T-014 would hit runtime errors that `tsc` alone never
surfaces. Cheap now, expensive to retrofit once there are files to migrate.

This also resolved the empty-state issue T-001 flagged: with a real workspace on disk, the root's
`--workspaces` delegation reaches it and exits 0.

Raised one watch item — see above. Next session picks up T-003.

### 2026-08-19 14:02 — T-001 → complete
Root `package.json` created: private, workspaces `["packages/*", "server", "app"]`, Node >=20,
with the `test` / `typecheck` / `lint` / `format` scripts named in `CLAUDE.md`. `npm install`
exits 0 and wrote `package-lock.json`. No dependencies yet, so `node_modules` is empty — the
toolchain arrives with T-003 and T-004.

Two things learned that the next session should not have to rediscover:

- npm **does not error** on workspace paths that don't exist yet. `server` and `app` are declared
  but unmatched, and install is clean. They get created by T-010 and T-014.
- `npm run typecheck` **currently exits 1** with `No workspaces found!`. `--if-present` guards
  against a missing script, not a missing workspace, and there are zero workspaces on disk right
  now. This is an empty-state artifact, not a broken script — T-002 creates `packages/shared`
  and the delegation starts working. T-002's verify is exactly that command, so it proves the
  fix rather than assuming it. Same story for `npm test` and `npm run lint`, whose tools install
  in T-003 and T-004.

Nothing was worked ahead. Next session picks up T-002.

Commit: `149eb2c`

### 2026-08-19 13:52 — plan amended: hosted server replaces LAN-only
User asked whether the server could be hosted for free rather than working around the Windows
Firewall. Verified the current landscape rather than trusting stale knowledge: Fly.io killed its
free allowance in 2024; Vercel and Netlify can't hold WebSockets at all; Render's free tier spins
down after 15 minutes and closes open connections when it does. Chose **Northflank's free
Sandbox** — two always-on services, no sleep, no card. Always-on is the deciding property for a
socket server.

Plan changes, all recorded in `TASKS.md`:

- **T-024 promoted** from backlog into Phase 3. It had to land before Phase 4, because the app's
  server-address handling differs between a typed LAN IP and a fixed hosted URL — retrofitting
  that after the home screen exists would mean rebuilding it.
- **T-021 moved up** from Phase 5 into Phase 3. A deploy needs env-driven `PORT` and
  `CORS_ORIGIN`, so config had to precede deployment. Dependency ordering, not scope change.
- **T-032 added** — public hosting makes room codes guessable in a way a LAN never did. Lengthen
  codes, rate-limit failed joins.
- **T-031 added, optional** — GitHub Actions purely as a test gate. Neither Jenkins nor Actions
  is needed for the deploy itself; both platforms deploy on a git push natively.
- **T-015 / T-016 revised** — the server-address input field is gone from the home screen. URL
  now comes from Expo config, hosted by default, overridable to a LAN address for dev.
- **T-022 / T-023 revised** — the smoke test now requires one device on **cellular**. That is the
  only check that actually proves hosting works; a two-device wifi test would pass either way.

Also worth knowing: the app must reach the server over `wss://`, because iOS App Transport
Security and Android's cleartext policy both reject plain `ws://` to a public host. The hosts
provide TLS free, so this costs nothing — but it means local `ws://` and hosted `wss://` are
genuinely different paths and both need to work.

Task count went 23 → 26. Implementation had not started at this point.

Commit: `0f21291`, followed by `45d2e57` pinning down room-creation semantics (any player creates
a room; `createdBy` is recorded but unenforced; a room outlives its creator).

### 2026-08-19 13:35 — bootstrap complete
Interviewed and locked the four decisions that shape everything downstream: the full turn model
(ordered seat ring + current-player pointer + direction + per-turn timer), Expo managed workflow
with TypeScript, the Socket.io server, and a standalone git repo.

Wrote `TASKS.md` — 23 tasks across 5 phases, plus a backlog. The shape worth knowing when
returning cold: Phase 2 builds the entire turn/direction/timer model as pure functions with no
network, and Phase 3's server is a thin socket wrapper over it. That ordering is deliberate —
wraparound and direction reversal are the bug-prone parts and are far cheaper to test without a
socket in the loop.

`RoundTable/` was previously inside a git repo rooted at `C:\Users\Andrew`, meaning commits would
have landed alongside `AppData/` and `NTUSER.DAT`. Ran `git init` here during bootstrap so this
commit had a correct home; T-001 was narrowed to the workspaces setup and now carries a note
saying so.

Commit: `b6da5fd`

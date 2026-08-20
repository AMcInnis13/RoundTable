# TASKS

**Project:** RoundTable — real-time turn tracking for tabletop games.
**v1 done means:** two phones — on any network, not just the same wifi — join one room via a
spoken-aloud code against the hosted server. Both see the same ordered seat list, the same
highlighted current player, the same direction arrow, and the same counting-down turn timer.
Tapping Next or Reverse on either device updates the other in under a second.

State markers: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked

---

## Phase 1 — Foundation

- [x] **T-001** Initialize the npm workspaces root
  - Root `package.json` is private, workspaces `["packages/*", "server", "app"]`, with the
    `test` / `typecheck` / `lint` scripts named in `CLAUDE.md`.
  - Notes: `git init` and `.gitignore` were done during bootstrap, because Step 8 of the
    bootstrap needed a repo to commit into. The repo root is now `RoundTable/`, verified with
    `git rev-parse --show-toplevel`. Only the workspaces setup remained.
  - Notes: npm tolerates the declared `server` and `app` paths not existing yet — unmatched
    workspace entries are skipped rather than erroring. They get created by T-010 and T-014.
  - Notes: `npm run typecheck` exits 1 right now with `No workspaces found!` — `--if-present`
    guards a missing *script*, not a missing *workspace*. Not a defect; T-002 fixes it by
    creating the first workspace. Same applies to `npm test` and `npm run lint`, whose tools
    aren't installed until T-003 and T-004.
  - Verify: `npm install` exits 0 ✅ — `up to date, audited 1 package`, exit code 0
  - Done: 2026-08-19

- [x] **T-002** Create `@roundtable/shared` package with strict TypeScript
  - Depends: T-001
  - Source-only package (no build step); server and app consume the TS directly.
    `strict: true`, `noUncheckedIndexedAccess: true`.
  - Compiler options live in root `tsconfig.base.json` so `server` and `app` extend one config
    rather than drifting. `verbatimModuleSyntax` and `isolatedModules` are on deliberately:
    Metro and Babel transpile file-by-file and erase types, so type-only imports must be
    explicit or T-014 hits runtime errors that `tsc` alone would never surface.
  - `src/index.ts` is an intentionally empty barrel (`export {}`). T-005 fills it.
  - Notes: `npm` resolved `typescript` to **7.0.2** (the Go-based compiler), not the 5.x line.
    Typecheck works, but ecosystem support is the open risk — see the notes on T-004 and T-014.
    Fallback if either breaks: `npm i -D typescript@~5.9` at the root.
  - Verify: `npm run typecheck` exits 0 ✅ — see below
  - Notes: a passing typecheck over an empty barrel proves nothing, so strictness was verified
    directly: a probe file indexing `string[]` and calling a method on the result produced
    `error TS18048: 'first' is possibly 'undefined'`, which only appears when
    `noUncheckedIndexedAccess` is active. Probe deleted; final run exits 0 clean.
  - Done: 2026-08-19

- [x] **T-003** Set up Vitest at the workspace root
  - Depends: T-001
  - One root Vitest config covering `packages/shared` and `server`. Include one trivial passing
    test so the harness itself is proven.
  - Vitest 4.1.11, `environment: "node"` — the domain logic and socket handlers both run under
    plain Node with no DOM and no React Native runtime, so no environment shim is needed.
  - `packages/shared/src/harness.test.ts` is a smoke test, not a real suite. Delete it once
    T-006 lands actual tests.
  - Notes: adding `"type": "module"` to the **root** `package.json` was required. Without it
    `vitest.config.ts` loads as CommonJS and Vite warns that this breaks under the
    `configLoader: 'native'` default planned for a future major. Fixed now rather than left to
    become an error later.
  - Verify: `npm test` runs and reports 0 failures ✅ — `Test Files 1 passed (1)`,
    `Tests 1 passed (1)`, exit code 0
  - Notes: a test asserting `true === true` proves discovery, not that failures fail the
    command. Probed both directions — a deliberate `expect(1 + 1).toBe(3)` produced
    `Test Files 1 failed | 1 passed (2)` and **exit code 1**. Probe deleted; final run clean.
  - Done: 2026-08-19

- [x] **T-004** Set up ESLint and Prettier
  - Depends: T-002
  - ESLint 10.8.1 flat config + `typescript-eslint` 8.67.0 recommended, with
    `eslint-config-prettier` last so formatting stays Prettier's job and correctness stays
    ESLint's. Prettier 3.9.6, `printWidth: 100`, `trailingComma: "all"`.
  - `.prettierignore` excludes `*.md`: the planning docs are hand-wrapped, read far more often
    than edited, and Prettier's list handling would churn them on every run for no benefit.
  - **Resolved the TypeScript 7 watch item.** `typescript-eslint@8.67.0` declares
    `typescript: ">=4.8.4 <6.1.0"`, so it does refuse 7.0.2 — as the note predicted. But the
    prescribed `~5.9` fallback turned out not to be the best option: **6.0.3 is stable and
    inside the supported range**, so the root is pinned to `~6.0.3`. The `~` matters — `^6.0.3`
    would allow 6.1.x and silently break the peer again.
  - Notes: this leaves T-014 as the only remaining TypeScript-version unknown. Expo templates
    may still expect 5.x; if so, `npm i -D typescript@~5.9` at the root and nothing else
    changes, since `tsconfig.base.json` uses no 6.x-only options.
  - Verify: `npm run lint` exits 0 ✅ — see below
  - Notes: `eslint .` exits 0 whether it lints everything or **nothing**, so coverage was
    checked directly — `eslint . -f json` reports 4 files inspected (`eslint.config.js`,
    `vitest.config.ts`, `index.ts`, `harness.test.ts`). A probe file with an unused variable
    and an explicit `any` produced 2 errors and **exit code 1**
    (`no-unused-vars`, `no-explicit-any`). Probe deleted; final run clean.
  - Done: 2026-08-19

---

## Phase 2 — Domain model (pure functions, no network)

> Everything in this phase is plain TypeScript in `@roundtable/shared` with unit tests.
> The server later becomes a thin socket wrapper around it. This is deliberate: turn-order
> wraparound and direction reversal are where the bugs live, and they are much cheaper to get
> right without a socket in the loop.

- [x] **T-005** Define room/player types and the socket event contract
  - Depends: T-002
  - `RoomState`, `Player`, `Direction`, and typed `ClientToServerEvents` /
    `ServerToClientEvents` maps. Server is authoritative and broadcasts a full `room_state`
    snapshot on every change — no client-side state diffing in v1.
  - `RoomState` carries `createdBy: PlayerId` and `createdAt`. **Record it, enforce nothing with
    it** — v1 is a flat permission model. This exists so T-025 (host-only lock) is a small
    change later rather than a data migration.
  - Split across `types.ts` (room/player shape) and `events.ts` (the wire contract), re-exported
    through `index.ts`. Everything is `readonly` throughout, which the probe confirmed holds
    even nested inside `players[]`.
  - Two conventions, both load-bearing: **requests acknowledge, state broadcasts** — a client
    request resolves through a typed `Ack<T>` while state arrives separately as a full snapshot
    to the whole room; and **snapshots, not diffs**, so a missed delta cannot desync a client.
  - `Ack<T>` is a discriminated union on `ok`, so callers cannot reach `.data` without first
    handling the error branch. Verified by probe.
  - Notes: `ServerToClientEvents` deliberately holds only `room_state`. A `room_closed` event
    was considered and rejected — rooms are swept only once empty (T-011), so there is nobody
    left to notify.
  - Notes: `create_room` takes only a name; turn duration comes from server config (T-021).
    Letting the creator choose it is filed as T-033 rather than assumed.
  - Verify: `npm run typecheck` exits 0 ✅ — see below
  - Notes: a typecheck over type *definitions* proves they compile, not that they constrain
    anything, so the contract was probed with four deliberate violations. All four were
    rejected: `"clockwise"` not assignable to `Direction` (TS2322), assignment to
    `currentSeatIndex` and to nested `players[0].connected` (TS2540 ×2), and `.data` reached
    without narrowing `Ack` (TS2339). Probe deleted; final run exits 0.
  - Done: 2026-08-19

- [x] **T-006** Room code generator
  - Depends: T-005
  - Fixed-length code from an unambiguous alphabet (no O/0, I/1/L). Must be readable aloud
    across a table. Caller-supplied collision check.
  - 30-character alphabet, also excluding `U` so generated codes don't spell words nobody wants
    to read aloud. `ROOM_CODE_LENGTH = 4` → 810,000 possibilities, kept as a named constant so
    T-032 raises it with a one-line change rather than an algorithm change.
  - Uses **rejection sampling**, not `% 30`. 256 is not a multiple of 30, so a bare modulo would
    over-represent the first 16 characters of the alphabet. Bytes ≥ 240 are discarded.
  - Uses the platform CSPRNG and **throws rather than falling back to `Math.random`** — on a
    public server a predictable generator is a real weakness, and a silent fallback is worse
    than a loud failure. Reached via a narrow local type since `lib` is ES2022 with no DOM.
  - Scope note: also ships `normalizeRoomCode` and `isValidRoomCode` alongside the generator.
    They share the alphabet and length definitions, and T-011 needs a validator to return the
    `INVALID_CODE` error T-005 defined. Splitting them would have meant duplicating the format.
  - Verify: `npm test -- roomCode` passes ✅ — `Test Files 1 passed (1)`, `Tests 21 passed (21)`
  - Notes: **the stated Verify passed while the code did not typecheck.** Vitest transpiles
    without checking types, so all 21 tests were green against a real `TS2740` in
    `roomCode.ts` — extracting `getRandomValues` and invoking it via `.call` erased the generic
    and widened the return to `ArrayBufferView`. Fixed by calling it as a method. See T-035:
    a per-task Verify that runs only tests cannot catch this class of error.
  - Notes: `harness.test.ts` deleted as planned in T-003, now that real suites exist.
  - Done: 2026-08-19

- [x] **T-035** Add a single `npm run verify` gate (typecheck + lint + test)
  - Depends: T-004
  - *Promoted from the backlog on 2026-08-19, ahead of T-007. Surfaced during T-006, where the
    stated Verify (`npm test -- roomCode`) passed with 21 green tests while `tsc` was failing on
    a real `TS2740` in the file under test — Vitest transpiles without typechecking. 11
    incomplete tasks carried the same blind spot.*
  - One root script chaining typecheck → lint → test, ordered so the cheapest and most
    diagnostic failure reports first. Every incomplete task's Verify line points at it.
  - Installed against a clean tree on purpose: the first time it goes red, the cause is
    unambiguous rather than tangled with pre-existing breakage.
  - T-031's CI runs this same script, so local and CI cannot drift into two definitions of
    "passing".
  - Verify: `npm run verify` exits 0, **and** a deliberate type error makes it exit non-zero —
    a gate that cannot go red is the exact problem this task exists to fix ✅
  - Notes: proven side by side against one broken file (`const wrong: Direction = "sideways"`).
    `npm test` reported `21 passed`, **exit 0**. `npm run verify` reported `TS2322`, **exit 2**,
    short-circuiting before the tests ran. The lint stage was probed separately with a
    type-valid but unused variable: `no-unused-vars`, **exit 1**. Both probes deleted.
  - Notes: 13 Verify lines rewritten across T-007–T-024, plus T-032, T-015, T-019, T-014,
    T-016, T-017. No remaining incomplete task verifies on tests alone.
  - Notes: found and fixed a stale marker while auditing — **T-005 was still `[~]`** despite
    carrying a `Done:` date, breaking the "exactly one `[~]`" invariant. Now `[x]`. Audit is
    clean: 7 done, 1 in progress, 0 blocked, no `Done:` without `[x]`.
  - Done: 2026-08-19

- [x] **T-007** Pure room reducer — create, join, leave, seat assignment
  - Depends: T-005, T-035
  - Creating a room seats the creator first and stamps `createdBy`. Joining appends to the seat
    ring. Leaving must not corrupt `currentSeatIndex` when the leaver sits before, at, or after
    the current seat. Duplicate names allowed; duplicate player IDs are not.
  - **The room outlives its creator.** If `createdBy` leaves, play continues unchanged and no
    ownership transfers — there is no privileged role in v1 to transfer.
  - **Key implementation decision:** `leaveRoom` resolves *which player* should hold the turn,
    then looks up their new index — it never patches `currentSeatIndex` arithmetically. An index
    into an array that just changed length is exactly where off-by-one bugs live, and this makes
    all three cases (leaver before / after / is the current player) fall out of one code path.
  - Joining never disturbs whose turn it is: a latecomer sits at the end of the table rather
    than interrupting the round.
  - Reuses `Ack<RoomState>` from the event contract as the reducer's result type rather than
    inventing a parallel `Result`. Shape is identical, and it makes T-011 close to
    `ack(reducerResult)`.
  - `MAX_PLAYERS_PER_ROOM = 16` — needed because T-005 defined a `ROOM_FULL` error that nothing
    could yet raise. Generous for any table, still bounds per-room memory on a public server.
    No protocol reason for that exact number.
  - Verify: `npm run verify` exits 0 ✅ — typecheck clean, lint clean,
    `Test Files 2 passed (2)`, `Tests 47 passed (47)`. The `roomReducer` suite contributes 26,
    including a `when the creator leaves mid-game` block.
  - Notes: two of those tests are **exhaustive rather than sampled** — every ring size 2–6 ×
    every current seat × every leaver × both directions, asserting that `currentSeatIndex`
    always lands on a real seat and that the turn is never handed to the player who just left.
    Hand-picked cases would likely have missed a wraparound combination.
  - Notes: found formatting drift while finishing — `events.ts` had been unformatted since
    **T-005** and passed the gate three times, because `verify` has no format check. Normalised,
    and filed as T-036.
  - Done: 2026-08-19

- [x] **T-008** Pure turn logic — next, previous, reverse
  - Depends: T-007
  - `next` moves one seat in the current direction with wraparound; `previous` moves against it;
    `reverse` flips direction without advancing the pointer. Disconnected players are skipped.
    Must behave correctly at 1 player and at 2 players (where cw and ccw are indistinguishable).
  - **Resolved the inherited skip question: yes, leaving skips too.** `leaveRoom` now calls
    `firstConnectedSeat` from this module rather than restating adjacency, so "who is next" has
    exactly one definition shared with `nextTurn`. Two copies of that rule would have drifted.
  - `previousTurn` steps against the direction but does **not** flip it — it is an undo, so the
    following `nextTurn` still moves the original way.
  - `reverseDirection` leaves the pointer alone. The current player keeps their turn; reversing
    changes who comes *next*. Advancing as well would cost the table a turn every reverse, which
    is not what the word means at a table.
  - Notes: a test forced a genuine semantic decision into the open. When **no** player in the
    ring is connected, `nextTurn` advances exactly one seat rather than staying put — a Next
    that silently does nothing reads as a broken app. Barely reachable, since anyone able to
    emit `next_turn` is by definition connected, but now it is decided rather than accidental.
  - Notes: still deferred to T-009 — a leave or advance does not reset `turnStartedAt`, so a new
    holder inherits a partly-elapsed turn. T-009 owns that.
  - Verify: `npm run verify` exits 0 ✅ — typecheck clean, lint clean,
    `Test Files 3 passed (3)`, `Tests 79 passed (79)`. `turnLogic` contributes 29; `roomReducer`
    gained 3 covering the new skip-on-leave behaviour.
  - Notes: two suites sweep **every connected/disconnected combination** via bitmask for ring
    sizes 1–6 in both directions, asserting the result is always a real seat and always prefers
    a connected one when any exists. Hand-picked cases would not have covered the runs of
    consecutive disconnected players that wrap the end of the ring.
  - Done: 2026-08-19

- [x] **T-009** Turn timer state
  - Depends: T-008
  - Store `turnStartedAt` and `turnDurationMs` only. Remaining time is *derived*, never stored
    or ticked server-side — that keeps all devices agreeing without a broadcast every second.
  - Derivation is `turnEndsAt` / `turnElapsedMs` / `turnRemainingMs` / `turnOvertimeMs` /
    `isTurnExpired`, all taking `now` rather than reading the clock. On the server `now` is
    `Date.now()`; on a client it is `Date.now()` corrected by the T-013 offset.
  - `turnRemainingMs` and `turnElapsedMs` clamp at zero. Negative elapsed is reachable right
    after connecting, before the offset settles — showing a turn that has not started yet is
    worse than showing one that just did. Callers wanting time *past* the limit use
    `turnOvertimeMs`.
  - **Reset rule, one sentence: `turnStartedAt` resets when the turn changes hands, and only
    then.** `nextTurn` / `previousTurn` reset (explicit advance, including in a room of one);
    `leaveRoom` resets only when the departing player *was* the holder; `joinRoom` and
    `reverseDirection` never reset.
  - **⚠️ Deviation from this task's original wording, which said "advancing *or reversing* a
    turn resets `turnStartedAt`".** Reversing does **not** reset, because T-008 established that
    `reverseDirection` leaves the pointer where it is. If the turn has not changed hands, a
    reset would hand the current player a fresh full timer every time they tapped Reverse —
    free time for a button that is most often used to correct the arrow. The `now`-free
    signature of `reverseDirection` now states this in the type. **Easy to flip if you disagree:
    take `now` and wrap in `startTurn`.**
  - Resolved the deferred leave question: **a leave that transfers the turn does reset.** The
    inheriting player should not also inherit the two seconds their predecessor had left, and
    there is no self-benefit exploit, since the leaver gives up their seat and the turn passes
    away from them.
  - Threaded `now` through `nextTurn`, `previousTurn`, and `leaveRoom` rather than wrapping at
    the call site, so the reset cannot be forgotten by T-011. `startTurn` is the single place
    the field is written.
  - Verify: `npm run verify` exits 0 ✅ — typecheck clean, lint clean,
    `Test Files 4 passed (4)`, `Tests 102 passed (102)`. `turnTimer` contributes 23, including a
    `when the clock resets` block asserting each of the six reset/no-reset cases by name.
  - Done: 2026-08-19

---

## Phase 3 — Server

- [x] **T-010** Express + Socket.io server bootstrap
  - Depends: T-003, T-005
  - Binds `0.0.0.0` so phones on the LAN can reach it. Prints its LAN IP and port on start so
    you can type it into the app. `GET /health` returns 200.
  - **Construction is separate from listening.** `createRoundTableServer()` builds the Express
    app, HTTP server, and typed Socket.io instance without binding; `index.ts` is the only place
    that listens. Tests therefore start instances on port 0 and shut them down cleanly instead
    of fighting over a fixed port or a dev server left running.
  - The Socket.io instance is typed `Server<ClientToServerEvents, ServerToClientEvents>` against
    the shared contract, so T-011's handlers are checked against it rather than trusted.
  - **Bootstrap only — no event handlers registered.** T-011 wires the contract to the Phase 2
    reducers. The `Socket.io attachment` test asserts the transport is mounted and sharing the
    HTTP server, which is the part T-011 depends on.
  - `findLanAddresses` takes injectable interfaces, so it is tested against a fixed fixture
    rather than whatever network the machine is on. Drops loopback and IPv6 — neither helps
    anyone typing an address into a phone, and `localhost` on a phone resolves to the phone.
  - Notes: added `tsx` for the dev/start scripts. Node's native type stripping cannot run this
    source directly, because `@roundtable/shared` uses extensionless relative imports that the
    ESM resolver rejects. The alternative — adding `.js` to every import in `shared` — would
    have been more invasive for a package Metro also consumes. Revisit at T-024 if running
    through `tsx` in production is unwelcome.
  - Notes: `PORT` is read with a default of 3000, the minimum needed to listen anywhere. T-021
    formalises configuration and validation.
  - Notes: CORS is `origin: "*"`. Fine while the app is the only client and there is nothing to
    protect; T-021 makes it configurable and T-024 should narrow it once public.
  - Verify: `npm run verify` exits 0 ✅ — typecheck clean across both workspaces, lint clean,
    `Test Files 5 passed (5)`, `Tests 112 passed (112)`. `serverHealth` contributes 10.
  - Notes: the suite exercises `createRoundTableServer`, **not** `index.ts` — so binding and the
    LAN print would have gone unrun. Verified separately against a real process:
    `PORT=3999 npx tsx server/src/index.ts` printed
    `listening on 0.0.0.0:3999` and `network: http://192.168.1.245:3999/health`; `curl /health`
    returned `{"status":"ok"}` with HTTP 200, and the engine.io handshake returned 200 on the
    same port.
  - Done: 2026-08-19

- [x] **T-011** Wire socket handlers to the reducer, with an in-memory room registry
  - Depends: T-007, T-010
  - Rooms live in a `Map`, keyed by code. Every mutation goes through the Phase 2 reducer and
    broadcasts the resulting snapshot to the room. Empty rooms are swept after a TTL.
  - **The handler file is thin, which was the point of Phase 2.** Every handler resolves the
    room, calls a pure reducer, saves, and broadcasts. No turn logic, seat arithmetic, or
    direction handling appears anywhere in `server/`.
  - `publish()` saves and broadcasts together, so no code path can persist a mutation without
    telling the room about it. The broadcast includes the acting player — they get state the
    same way everyone else does, so no client runs ahead on an optimistic guess.
  - Per-connection state (`playerId`, `roomCode`) lives on `socket.data`, typed through
    `socketTypes.ts`, so it cannot outlive the connection it describes.
  - Registry tracks `emptySince` and keeps the original timestamp across saves, so the TTL
    measures how long a room has been empty rather than restarting on every write. The sweep
    interval is `unref()`d — a background timer must never keep a process or a test run alive.
  - The TTL is not just memory hygiene: it gives a table a window to rejoin the code they just
    read aloud, rather than finding it gone because everyone backgrounded their phones at once.
  - Notes: **`disconnect` currently removes the player outright, and T-012 replaces that.** It is
    wrong for a phone that merely locked its screen, but doing nothing would strand departed
    players in the ring forever, meaning rooms never go empty and the TTL sweep never fires.
  - Notes: `sync_time` is declared in the contract but has no handler yet — T-013 owns it. No
    client calls it, so nothing is broken, but the ack would never fire if one did.
  - Verify: `npm run verify` exits 0 ✅ — typecheck clean across both workspaces, lint clean,
    `Test Files 6 passed (6)`, `Tests 131 passed (131)`. `socketIntegration` contributes 19,
    driving real `socket.io-client` connections against a real server on an ephemeral port.
  - Notes: integration suites over real sockets are the classic flaky test, so it was run **five
    times** — 19/19 each time.
  - Notes: proved the broadcast assertions are load-bearing rather than resolving off a stale
    event. With `publish` swapped for a save-only call, exactly the 4 broadcast tests failed and
    the other 15 passed — and critically, **the ack still returned `ok`**, so a suite checking
    only `result.ok` would have stayed green over a server that never told anyone anything.
  - Done: 2026-08-19

- [ ] **T-012** Disconnect and reconnect handling
  - Depends: T-011
  - A dropped socket marks its player `connected: false` and keeps the seat for a grace period —
    it does not vacate the ring, because a phone locking its screen mid-game must not reshuffle
    everyone's seats. Reconnect with the same player ID reclaims the seat.
  - Verify: `npm run verify` exits 0, with a `reconnect` suite

- [ ] **T-013** Server clock sync event
  - Depends: T-010
  - Server emits its own timestamp so each client can compute an offset. Without this, the timer
    reads differently on every phone.
  - Verify: `npm run verify` exits 0, with a `clockSync` suite

- [ ] **T-021** Server configuration via environment
  - Depends: T-011
  - *Moved up from Phase 5 on 2026-08-19: T-024 deploys the server, and a deploy needs
    `PORT`, `CORS_ORIGIN`, default turn duration, and room TTL to be env-driven first.*
  - Documented defaults, no secrets committed.
  - Verify: `npm run verify` exits 0, with a `config` suite

- [ ] **T-024** Deploy the server to Northflank's free Sandbox
  - Depends: T-011, T-021
  - *Promoted from backlog on 2026-08-19 at the user's request — hosting replaces LAN-only play,
    so this must land before the app hardcodes how it reaches a server.*
  - Northflank free Sandbox: always-on, no sleep, no card. Deploy on push to `main` via the
    platform's native git integration — no Jenkins, no Actions needed for the deploy itself.
    Configure Socket.io CORS for the app origin. Confirm the public URL serves `wss://`, since
    iOS ATS and Android cleartext policy both block plain `ws://`.
  - The server must still run locally over plain `ws://` for fast iteration — hosted and local
    are both first-class, selected by config, not by editing code.
  - Verify: `wscat -c wss://<public-host>` connects from a network that is not your LAN, and
    `GET https://<public-host>/health` returns 200

- [ ] **T-032** Harden room codes for a public server
  - Depends: T-006, T-024
  - On a LAN a short code was safe because an attacker had to be on your wifi. Public changes
    that. Lengthen the code, and rate-limit failed joins per socket so codes can't be swept.
    Worst case today is a stranger reversing your turn order — cheap to prevent, so prevent it.
  - Verify: `npm run verify` exits 0, with a `joinRateLimit` suite

- [ ] **T-031** GitHub Actions CI gate _(optional — skip if you want deploys unblocked)_
  - Depends: T-024
  - Runs `npm test`, `npm run typecheck`, and `npm run lint` on push and PR. Northflank deploys
    on its own; this exists so a red test suite is visible before it ships, not to do the deploy.
  - Verify: a pushed branch shows a green check; a deliberately broken test shows a red one

---

## Phase 4 — App (Expo + TypeScript)

- [ ] **T-014** Initialize the Expo app and make the monorepo import work
  - Depends: T-002, T-004
  - Expo managed workflow, TypeScript. Metro must resolve `@roundtable/shared` from the
    workspace root — this needs explicit `metro.config.js` `watchFolders` and
    `nodeModulesPaths`. Prove the import by using a real shared symbol on screen.
  - Notes: the root has **TypeScript 7.0.2**, while `create-expo-app` templates expect the 5.x
    line. If Expo's own types or `expo-doctor` reject it, pin the root to `typescript@~5.9` —
    `tsconfig.base.json` needs no changes either way, only the compiler version.
  - Verify: `npm run verify` exits 0 and `npx expo export --platform android` exits 0

- [ ] **T-015** Typed socket client service
  - Depends: T-013, T-024
  - Wraps `socket.io-client` with the shared event types. Owns connection state and exposes the
    latest room snapshot. Server URL comes from Expo config — the hosted `wss://` URL by
    default, overridable to a local `ws://` LAN address for development. Not user-entered.
  - Notes: T-003 scoped the root Vitest `include` to `packages/*` and `server` as specified, so
    it does **not** currently match `app`. This task and T-019 both verify with `npm test`, so
    add `app/src/**/*.test.ts` to the include when the first app-side test lands. Keep app tests
    to pure logic — component tests would need a React Native environment that is out of scope.
  - Verify: `npm run verify` exits 0, with a `socketClient` suite

- [ ] **T-016** Home screen — create room / join by code
  - Depends: T-015
  - Name entry, Create, and Join. No server-address field — hosting removed that whole surface.
    Invalid or unknown codes show an error rather than hanging.
  - Verify: `npm run verify` exits 0, `npx expo export --platform android` exits 0, plus a
    manual check on device

- [ ] **T-017** Room screen — seat list, current player, direction arrow
  - Depends: T-016
  - Ordered seats, current player clearly highlighted, direction arrow, room code always visible
    so a latecomer can join. Disconnected players are visibly dimmed.
  - Verify: `npm run verify` exits 0, `npx expo export --platform android` exits 0, plus a
    manual check on device

- [ ] **T-018** Turn controls — Next, Previous, Reverse
  - Depends: T-017
  - Any player can act in v1 (no turn enforcement — the table polices itself, and a host-only
    lock is a v2 question).
  - Verify: two devices in one room; an action on either updates the other in under a second

- [ ] **T-019** Turn timer display
  - Depends: T-009, T-018
  - Counts down locally from `turnStartedAt + turnDurationMs`, corrected by the T-013 clock
    offset. Expiry is shown, not enforced.
  - Verify: `npm run verify` exits 0 with a `clockOffset` suite, plus two devices showing the
    same remaining time

- [ ] **T-020** Connection status and reconnect UI
  - Depends: T-012, T-017
  - A persistent banner when disconnected or reconnecting. Silent failure is the worst outcome
    for a shared-truth app — a stale screen that looks live is worse than a visible error.
  - Verify: kill the server with two devices connected; both show disconnected, both recover on
    restart

---

## Phase 5 — v1 completion

- [ ] **T-022** README — hosted setup and local development
  - Depends: T-014, T-024
  - How the hosted deploy works and how to point the app at a local server instead. Local dev
    still meets the Windows Firewall prompt, so keep that note — it is now a development
    footnote rather than something every player hits.
  - Verify: follow the README from a clean shell and reach both a running local server and an
    app connected to the hosted one

- [ ] **T-023** Two-device end-to-end smoke test
  - Depends: T-018, T-019, T-020, T-022
  - Written checklist walking the full v1 "done" scenario, run and recorded. **One device must
    be on cellular, not wifi** — that is the whole point of hosting, and it is the one thing a
    LAN test cannot prove.
  - Verify: every checklist item passes, recorded in `status.md`

---

## Backlog — discovered, unscheduled

- [ ] **T-036** Add `prettier --check` to the `verify` gate
  - Surfaced during T-007. `verify` runs typecheck, lint, and test — but not a format check, so
    unformatted code passes it. `events.ts` had been drifting since **T-005** and nothing
    caught it across three tasks. Same shape as the T-006 finding: the gate did not cover what
    it was assumed to cover.
  - Add `prettier --check .` to `verify`, ahead of the test step. Cheap, and it makes formatting
    a gate rather than a habit — the same argument that justified T-035.

- [ ] **T-033** Let the room creator choose the turn duration at `create_room`
  - Surfaced during T-005. v1 takes the duration from server config (T-021) only, so every room
    gets the same one. Needs a contract change plus UI, so it is a task rather than a tweak.

- [ ] **T-034** Permanent type-level tests for the socket contract
  - Surfaced during T-005. The contract's constraints were verified with a throwaway probe, so
    nothing stops a later edit from silently loosening `readonly` or widening `Direction`.
    `@ts-expect-error` assertions or `expectTypeOf` would make that loosening fail typecheck.
    Worth doing once the contract stops changing — probably after T-013.

- [ ] **T-025** Host-only turn control lock
- [ ] **T-026** Drag-to-reorder seats
- [ ] **T-027** Haptics and sound on turn change
- [ ] **T-028** Persist room state so a server restart doesn't drop a game in progress
- [ ] **T-029** Spectator mode
- [ ] **T-030** Room rejoin after full app kill

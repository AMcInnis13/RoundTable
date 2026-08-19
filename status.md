# STATUS

_Updated: 2026-08-19 14:31_

## Snapshot

- **Phase:** 1 of 5 — Foundation
- **Progress:** 2 / 26 tasks complete
- **Current:** none — T-002 complete, nothing claimed
- **Next:** T-003 — Set up Vitest at the workspace root
- **Health:** 0 blockers, 1 watch item (TypeScript 7), no test suite yet

## Blockers

None.

## Watch items

- **TypeScript resolved to 7.0.2**, the Go-based compiler, not the 5.x line. Typechecking works
  fine, but the ecosystem is the risk: `typescript-eslint` (T-004) and `create-expo-app`
  (T-014) both may expect 5.x. Both tasks carry a note. Fallback is one command —
  `npm i -D typescript@~5.9` at the root — and `tsconfig.base.json` needs no changes either way.
  Not worth pre-solving; worth not being surprised by.

## Open questions

- **T-031 (GitHub Actions CI gate) is marked optional.** Northflank deploys on its own, so this
  only exists to make a red test suite visible before it ships. Drop it if it feels like
  ceremony — nothing depends on it.

## Recent history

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

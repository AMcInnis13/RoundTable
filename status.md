# STATUS

_Updated: 2026-08-19 13:52_

## Snapshot

- **Phase:** 1 of 5 — Foundation
- **Progress:** 0 / 26 tasks complete
- **Current:** none — bootstrap complete, no task claimed
- **Next:** T-001 — Initialize the npm workspaces root
- **Health:** 0 blockers, no test suite yet

## Blockers

None.

## Open questions

- **T-031 (GitHub Actions CI gate) is marked optional.** Northflank deploys on its own, so this
  only exists to make a red test suite visible before it ships. Drop it if it feels like
  ceremony — nothing depends on it.

## Recent history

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

Task count went 23 → 26. Implementation still has not started.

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

# STATUS

_Updated: 2026-08-19 13:35_

## Snapshot

- **Phase:** 1 of 5 — Foundation
- **Progress:** 0 / 23 tasks complete
- **Current:** none — bootstrap complete, no task claimed
- **Next:** T-001 — Initialize the npm workspaces root
- **Health:** 0 blockers, no test suite yet

## Blockers

None.

## Open questions

- **Off-LAN play.** Backlog T-024 covers deploying the server so phones don't need to be on the
  same wifi as the dev machine. Not scheduled. If it gets promoted, it belongs before Phase 4 —
  the app's server-address handling differs between a typed LAN IP and a fixed public URL.

## Recent history

### 2026-08-19 13:35 — bootstrap complete
Interviewed and locked the four decisions that shape everything downstream: the full turn model
(ordered seat ring + current-player pointer + direction + per-turn timer), Expo managed workflow
with TypeScript, a LAN-only Socket.io server, and a standalone git repo.

Wrote `TASKS.md` — 23 tasks across 5 phases, plus a 7-item backlog. The shape worth knowing when
returning cold: Phase 2 builds the entire turn/direction/timer model as pure functions with no
network, and Phase 3's server is a thin socket wrapper over it. That ordering is deliberate —
wraparound and direction reversal are the bug-prone parts and are far cheaper to test without a
socket in the loop.

`RoundTable/` was previously inside a git repo rooted at `C:\Users\Andrew`, meaning commits would
have landed alongside `AppData/` and `NTUSER.DAT`. Ran `git init` here during bootstrap so this
commit had a correct home; T-001 was narrowed to the workspaces setup and now carries a note
saying so.

Implementation has not started. Next session picks up T-001.

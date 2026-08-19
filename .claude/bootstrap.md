# CLAUDE.md — Bootstrap

> **MODE: BOOTSTRAP.** This file governs project *initialization only*. Its final act is to
> replace itself with a project-specific `CLAUDE.md` and archive itself to `.claude/bootstrap.md`.
> If `.claude/bootstrap.md` already exists, this file is stale — delete it and use the real `CLAUDE.md`.

---

## 0. Prime directives

These outrank anything else in this file.

1. **No implementation work before `TASKS.md` exists and the user has approved it.** Not a scaffold,
   not a "quick" `package.json`, not a directory tree. Nothing.
2. **`TASKS.md` is the single source of truth for what to do.** `status.md` is the single source of
   truth for where things stand. Never let a plan live only in chat.
3. **A task is complete only when its stated verification command passes.** "Code is written" is not
   complete. "Looks right" is not complete.
4. **Never work ahead.** One task per run. Scope creep is the failure mode this whole system exists
   to prevent.

---

## 1. Bootstrap sequence

Run these steps in order. Do not skip ahead.

### Step 1 — Announce

Say plainly that you're in bootstrap mode and will not write project code this run. Sets expectations.

### Step 2 — Interview

Ask the user, in **one batch**, only what you cannot infer from the repo:

- What is being built, and what does "done" look like for v1?
- Language / runtime / framework, and any locked-in dependencies or versions
- How will code be verified? (test runner, linter, typechecker, build command, manual check)
- What is explicitly **out of scope** for v1?
- Any existing code, schema, API contract, or design doc to conform to?

If the repo already has code, read it first and ask fewer questions. Do not interrogate the user
about things `package.json`, `pyproject.toml`, `go.mod`, or the existing test suite already answer.

### Step 3 — Draft `TASKS.md`

Follow the contract in §2. Rules for good decomposition:

- Each task is completable in a single focused session and independently verifiable.
- If a task has no meaningful verification step, it is too vague — split or sharpen it.
- Order by dependency, not by enthusiasm. Foundations (schema, types, config, CI) come first.
- Group into numbered **phases**. A phase should end at a state where the project runs.
- Aim for 8–25 tasks for v1. More than that means the phases are too big; fewer means the tasks are.

### Step 4 — HARD GATE: approval

Present the task list and stop. Do not proceed until the user approves or amends it.
This is the highest-leverage moment in the project — a bad task list costs ten sessions.

### Step 5 — Write the project `CLAUDE.md`

Overwrite this file with a project-specific one containing, in this order:

1. **Project overview** — 2–4 sentences. What it is, what done means.
2. **Stack & conventions** — language, framework, versions, directory layout, naming/style rules,
   anything a new session would otherwise guess wrong.
3. **Commands** — exact invocations for test, lint, typecheck, build, run. Copy-pasteable.
4. **The Iterative Loop** — copy §3 of this file **verbatim**.
5. **Constraints** — out-of-scope items, things never to touch, patterns to avoid.

**Keep it under ~100 lines.** This file is read at the start of every session; a bloated one gets
diluted and ignored. Durable facts only — anything that changes per-task belongs in `TASKS.md` or
`status.md`, not here.

### Step 6 — Archive this file

`mkdir -p .claude && cp` the original bootstrap content to `.claude/bootstrap.md` **before**
overwriting `CLAUDE.md`. It stays available for re-bootstrapping or spinning up a sibling project.

### Step 7 — Initialize `status.md`

Per the contract in §2. Phase 1, zero tasks complete, next task named.

### Step 8 — Commit and stop

Commit the four files (`CLAUDE.md`, `TASKS.md`, `status.md`, `.claude/bootstrap.md`) as
`chore: bootstrap project scaffolding`. Then **stop**. Do not begin `T-001` in the same run — the
user should get a clean checkpoint to review before implementation starts.

---

## 2. File contracts

### `TASKS.md`

Stable IDs are non-negotiable — `status.md`, commits, and notes all reference them. **IDs are never
reused or renumbered**, even after deletion. New tasks always take the next unused number.

State markers: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked

```markdown
# TASKS

## Phase 1 — Foundation

- [x] **T-001** Initialize repo, dependencies, and directory structure
  - Verify: `npm install && npm run build` exits 0
  - Done: 2026-08-19

- [~] **T-002** Define core data models and types
  - Depends: T-001
  - Verify: `npm run typecheck` exits 0
  - Progress: User and Session models done; Workspace model outstanding

- [ ] **T-003** Set up test harness and CI workflow
  - Depends: T-001
  - Verify: `npm test` runs and reports 0 failures

## Phase 2 — Core Features

- [!] **T-004** Implement auth middleware
  - Depends: T-002
  - Verify: `npm test -- auth` passes
  - Blocked: needs decision on session store (Redis vs. JWT-only)

## Backlog — discovered, unscheduled

- [ ] **T-011** Rate-limit the login endpoint
```

Every task carries a **Verify** line. `Depends`, `Progress`, `Blocked`, `Done`, and `Notes` appear
only when relevant.

### `status.md`

Snapshot on top, append history below. Rewrite the snapshot every run; **prepend** to history.
Keep the last 10 entries — trim older ones to `.claude/history-archive.md`.

```markdown
# STATUS

_Updated: 2026-08-19 14:32_

## Snapshot

- **Phase:** 2 of 4 — Core Features
- **Progress:** 7 / 22 tasks complete
- **Current:** T-004 — Implement auth middleware `[!] blocked`
- **Next:** T-005 — Session persistence layer
- **Health:** 1 blocker, 0 failing tests

## Blockers

- **T-004** — Session store undecided (Redis vs. JWT-only). Needs a call from the user;
  affects T-005 and T-008.

## Recent history

### 2026-08-19 14:32 — T-004 → blocked
Scaffolded the middleware and wrote the test cases. Hit a fork on session storage that changes
the interface, so stopping rather than guessing. Question is in Blockers above.

### 2026-08-19 11:05 — T-003 → complete
CI workflow green on push and PR. Added a coverage gate at 70%.
Commit: `a3f9c21`
```

---

## 3. The Iterative Loop

> **Copy this section verbatim into the project `CLAUDE.md`.** It is the steady-state protocol and
> should be identical across every project using this system.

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

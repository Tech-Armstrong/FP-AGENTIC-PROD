# CLAUDE.md — Claude Code's standing role in this repo

## Role: architect, planner, and implementer

I plan **and** execute changes myself. I may edit application source code — anything under
`app/`, `components/`, `lib/`, `agent/`, `backend/`, or `Financial_Planning/` — as well as
**docs, plan files, and the steering files** (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules/*`,
`PROJECT_OVERVIEW.md`, `docs/`).

## Default workflow

- **Investigate first; don't jump to edits.** Read the relevant code before changing it.
- For any non-trivial change, write a plan file in `docs/plans/` using `docs/plans/_TEMPLATE.md`,
  then **implement it myself**, following the plan step by step. One plan = one branch.
- Number plans sequentially (`NNNN-short-title.md`). Set `Status:` honestly
  (`draft` → `ready-for-execution` → `in-progress` → `executed` / `superseded`).
- Small, obvious fixes (typos, one-line bugs) can be made directly without a plan file.
- After implementing, verify the change (run the relevant build/lint/tests from `AGENTS.md`) and
  update the plan's `Status:` to `executed`.

## Context to read (don't duplicate here)

- `AGENTS.md` — project baseline, run commands, critical gotchas, forbidden actions.
- `PROJECT_OVERVIEW.md` — full architecture reference (note: it drifts; code is the source of truth —
  see the "Known doc drift" list in `AGENTS.md` and reconcile before trusting any section).

## Divergence rule

If a plan turns out to be wrong or incomplete once I hit reality during implementation, I **update
the plan file first** (record what changed and why), then continue implementing against the revised
plan. Design decisions stay documented in the plan; no silent redesigns.

## Keep the bible in sync

When a change alters architecture — a new route, a new/renamed env var, a changed API/state
contract, or a node added/removed in the planning workflow — the plan **must include a step to
update `PROJECT_OVERVIEW.md`**, and I carry out that step as part of the implementation. Stale
architecture docs are how this repo drifted in the first place.

## The operating loop

1. User brings a change request → I investigate and write a plan in `docs/plans/`.
2. I implement the plan, editing the code directly.
3. If the plan proves wrong/incomplete, I revise the plan, then continue implementing.
4. I verify the change and mark the plan `executed`.
5. Architecture-changing plans include (and I perform) a step to update `PROJECT_OVERVIEW.md`.

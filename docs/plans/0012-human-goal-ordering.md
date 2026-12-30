# Plan 0012 — Advisor sets the goal order (human in the loop)

- **Status:** executed
- **Branch / PR:** `human-goal-ordering`
- **Owner:** Claude Code (planner and implementer)

## Goal
When an advisor clicks **Make plan**, the workflow pauses at goal prioritization, shows the
client's goals in the order the existing AI scoring suggests, lets the advisor reorder them, and
then funds the goals in the advisor's order.

## Context & rationale
Today `goal_prioritization` (`Financial_Planning/Nodes/agentic_nodes.py`) asks an LLM agent to
score goals (`calculate_priority_score`: 60% weight, 40% urgency) and sort them, then re-parses the
reply into `PrioritizedGoals`. `plan_goals` funds goals greedily in that order, so the order decides
the whole plan. Problems seen on real runs (2026-12-17):

- The order changes between runs of the same client. One run put the child's UG first, the next put
  Retirement first, which left UG with no funding at all.
- The re-parse is lossy. It dropped retirement's `funded_from` (EPF ₹2.40 Cr) in one run, renamed
  "Vaccation" to "Vacation" in another, and always drops `stream` / `destination` from education goals.
- It does one thing downstream code relies on: it renames `retirement` to `Retirement`.
  `plan_goals` checks `goal_name == 'Retirement'` (postpone limit, 40/60 split), and the
  `sourced_from` code reads `{'source', 'amount'}` entries.

Decision (user, 2026-12-17): the dialog opens pre-filled with the **current algorithm's
suggestion**. The advisor can accept it or reorder.

**Mechanism: LangGraph `interrupt()` plus an in-memory checkpointer.** The run pauses inside the
graph, the API returns the goals, and a second call resumes the same thread with
`Command(resume=order)`. Nothing before the pause runs twice: not the risk LLM call, not the
suggestion LLM call. LangGraph re-runs the whole interrupted node on resume, so the LLM suggestion is
moved into its own node (`suggest_goal_order`) and the node that pauses (`goal_prioritization`)
is cheap and deterministic. Trade-off: a paused run lives in the API process's memory. A restart,
or an abandoned dialog after 2 h, loses it, and the UI asks the advisor to click Make plan again.
The API runs as one process (`uvicorn.run(app)`, `deploy/supervisord.conf`), so resume always
reaches the process holding the thread.

`sorted_goals` is now built deterministically from `state['goals']`, not from the LLM reply:

- names kept as entered, except `retirement` → `Retirement`
- `funded_from` converted to `{'source', 'amount'}`
- extra fields kept
- `priority_score` = the AI score
- new `priority_rank` (1 = funded first)

Related overview sections: §5.3 (graph), §5.5 (node table), §5.4 (determinism), §12 (API).

## Affected files
- `Financial_Planning/Nodes/agentic_nodes.py`: edit (`suggest_goal_order` new; `goal_prioritization` rewritten; helpers)
- `Financial_Planning/Models/client_data_state.py`: edit (new state keys)
- `Financial_Planning/Workflow/workflow.py`: edit (new node and edge; interactive graph; start/resume/cancel helpers)
- `backend/financial_plan_runner.py`: edit (interactive start/resume/cancel, session TTL; summary rank fields)
- `backend-airtable/main.py`: edit (`interactive_goal_order` on run; `POST /financial-plan/resume`, `POST /financial-plan/cancel`)
- `app/api/financial-plan/run/route.ts`: edit (pass `interactive_goal_order`)
- `app/api/financial-plan/resume/route.ts`, `app/api/financial-plan/cancel/route.ts`: create
- `components/GoalOrderDialog.tsx`: create
- `components/FinancialPlanPanel.tsx`: edit (pause → dialog → resume; prioritized-goals table shows rank)
- `Financial_Planning/tests/test_goal_order_hitl.py`: create
- `Financial_Planning/tests/test_prepayment_workflow_integration.py`: edit (stub the new LLM node too)
- `components/__tests__/GoalOrderDialog.test.tsx`, `components/__tests__/FinancialPlanPanel.goalOrder.test.tsx`: create
- `PROJECT_OVERVIEW.md`: edit; `docs/diagrams/fp_workflow.*`: regenerate

## Implementation steps
1. **State.** In `ClientState`, add:
   - `suggested_goal_order: list[dict]` (`{goal_name, priority_score}`)
   - `goal_order_mode: str` (`"human"` or `"auto"`)
   - `goal_order: list[str]` (a preset order; skips the pause)
   - `goal_order_source: str` (`"advisor"`, `"preset"` or `"suggested"`)
   - `goal_order_note: str`
2. **`agentic_nodes.py`.** The helpers and the two nodes:
   - `_normalise_goal(g)`: applies the rules above.
   - `_llm_rank_goals(goals, overview, age) -> list[dict]`: today's agent plus structured-output call, unchanged, returning `[{goal_name, priority_score}]`.
   - `_match_suggestion(goals, ranked)`: maps the LLM names back to the original goals:
     - first by exact name, then by name ignoring case and non-alphanumerics, then by target year plus nearest amount;
     - goals it can't place are appended by target year.
   - `suggest_goal_order(state)`: with 2 or more goals, calls `_llm_rank_goals`. With fewer, or if the LLM fails, it orders by target year and leaves the score as `None`. Returns `suggested_goal_order`.
   - `goal_prioritization(state)`, in order:
     1. Normalise the goals.
     2. Apply the suggested order.
     3. Pick the final order: a preset `goal_order` wins. Otherwise, in `human` mode with 2 or more goals, call `interrupt({"type": "goal_order", "goals": [...]})`. Otherwise use the suggestion.
     4. Validate that the order is an exact permutation of the goal names (`ValueError` if not).
     5. Build `sorted_goals` with `priority_rank`, and `sip_for_goal` as today.
3. **`workflow.py`.**
   - New node `suggest_goal_order`: the edge `calculate_asset_percentages_and_ratios → suggest_goal_order → goal_prioritization` replaces the direct edge.
   - `workflow = graph.compile()` (unchanged, auto mode). New `interactive_workflow = graph.compile(checkpointer=InMemorySaver())`.
   - `run_financial_plan_workflow(client_data, recursion_limit=50, goal_order=None)`.
   - `start_interactive_workflow(client_data, thread_id)` and `resume_interactive_workflow(thread_id, goal_order)` return `{"status": "awaiting_goal_order", "goals": [...]}` or `{"status": "complete", "state": {...}}`.
   - `cancel_interactive_workflow(thread_id)`; `interactive_thread_exists(thread_id)`.
4. **`financial_plan_runner.py`.**
   - `start_financial_plan_for_client(payload)`, `resume_financial_plan(thread_id, goal_order)`, `cancel_financial_plan(thread_id)`.
   - Sessions are tracked with their start time. Sessions older than 2 h are purged on each start. The thread is deleted when a run completes.
   - `PlanSessionNotFound` is raised for unknown or expired threads.
   - `sorted_goals_preview` rows gain `priority_rank`; the summary gains `goal_order_source`.
5. **API.**
   - `FinancialPlanRequest.interactive_goal_order: bool = False`. When true, `/financial-plan/run` calls the start function.
   - `POST /financial-plan/resume {thread_id, goal_order}`: 404 for an unknown thread, 400 for an invalid order.
   - `POST /financial-plan/cancel {thread_id}`.
6. **Next routes.** Pass `interactive_goal_order` through. Add the `resume` and `cancel` proxies.
7. **UI.**
   - `GoalOrderDialog`:
     - a ranked list showing name, year, amount needed and the AI's position;
     - up/down buttons;
     - "Reset to suggested order", **Continue** and **Cancel**.
   - `FinancialPlanPanel`:
     - the run sends `interactive_goal_order: true`;
     - `status === "awaiting_goal_order"` hides the loader and opens the dialog;
     - Continue resumes (loader again), then completes as before;
     - Cancel calls cancel.
   - The prioritized-goals table shows Priority (#), Goal, Year, Corpus and AI score, with a note when the advisor set the order.
8. **Docs.** Update the `PROJECT_OVERVIEW.md` sections listed below and regenerate the diagram.

## Contract / interface changes
- `POST /financial-plan/run` body adds `interactive_goal_order?: boolean`. When true, the response is either
  `{ok, status: "awaiting_goal_order", thread_id, goals: [{goal_name, target_year, target_corpus, corpus_needed, priority_score, suggested_rank, mostly_funded}]}`
  or the usual plan `{ok, status: "complete", summary, workflow_state}`.
- New `POST /financial-plan/resume` `{thread_id, goal_order: string[]}` → the plan response.
- New `POST /financial-plan/cancel` `{thread_id}` → `{ok: true}`.
- Workflow: new node `suggest_goal_order`. `goal_prioritization` may interrupt.
- State: the new keys above. `sorted_goals[i].priority_rank`.

## Env / ports touched
`AZURE_API_*` (unchanged LLM use). Ports 3000 and 8001.

## Acceptance criteria & how to verify
- Make plan shows the loader, then the dialog with the goals in the AI order.
  Reordering and clicking Continue produces a plan whose "Prioritized goals" follow that order,
  and `plan_goals` funds them in that order (`terminal: Node: plan_goals`).
- Cancel closes the dialog with "Plan cancelled". A later Make plan works.
- A client with 0 or 1 goals goes straight through, with no dialog.
- Non-interactive callers (`run_financial_plan_workflow`, scripts) run without pausing.

## Tests
- Python `test_goal_order_hitl.py`:
  - normalisation and suggestion matching;
  - an interactive start → resume run with stubbed LLM nodes, checking order, `Retirement`, `funded_from`, rank and thread cleanup;
  - an invalid order and an unknown thread;
  - the single-goal pass-through;
  - auto mode.
- Vitest:
  - the dialog: reorder, reset, continue payload;
  - the panel: run → dialog → resume → `onPlanComplete`.

## Risks & rollback
- A paused run is lost on an API restart. The UI shows the 404 detail and asks for a new run.
- `goal_name` is no longer LLM-"cleaned". It now matches `financial_goals` exactly (safer for the deck).
- Rollback: revert the commit. The old node behaviour is the `auto` path minus the pause.

## Out of scope
- `invest_monthly_surplus` clean-up (separate change).
- Persisting paused runs across restarts (would need a DB checkpointer).
- Changing `plan_goals` funding logic.

## Docs to update
`PROJECT_OVERVIEW.md`: §5.3 graph, §5.5 node table, §5.4 determinism, §12 API table and run response. `docs/diagrams/fp_workflow.png`.

## Execution notes (2026-12-17)
- Overview section numbers drifted from the plan: the API table is §11, not §12. Also updated §3 diagram label, §5.1, §5.2 initial state, §16 verify, §17 failure modes, §19 limitations.
- Verification:
  - `pytest Financial_Planning/tests backend/tests`: 195 passed;
  - `backend-airtable/tests`: 14 passed;
  - vitest: 134 passed, 5 pre-existing `educationTargetYear` failures;
  - `tsc`: the same 9 baseline errors.
- Live run (real Azure LLM, sample client): the run paused at `goal_prioritization` with the AI order Retirement, Vaccation, Marriage, Car. It was resumed with Vaccation, Marriage, Car, Retirement and completed with `goal_order_source = "advisor"`. `plan_goals` funded in that order: the three near-term goals were fully funded; retirement was left with the gap. Goal names came through unchanged ("Vaccation" was not renamed).

# Plan 0010 — Deck builds for clients with no income, no assets, or no goals

- **Status:** executed (2026-11-15, by Claude Code at the user's request: "Do one and two" / "just fix it")
- **Branch / PR:** `fix/deck-empty-data-fallbacks` (not created; the working copy is not a git repository)
- **Owner:** Claude Code (planner)

## Execution notes
- **Implemented as written.** In `adapter.py`: `_health_score(None, …)`, plus three new helpers —
  `_emi_note` (the same logic as the income path), `_health_tone`, and `_cashflow_without_income` —
  and the `_assets` / `_goals_section` else-branches. The `cashflow-health` skill has a no-income rule.
  New test file: `test_deck_empty_data.py`, 6 tests.
- **Rollback copy:** `.pre_0008_backup/adapter_pre_0010.py`.
- **Tests:** `Financial_Planning/tests` 77/77.
- **Unchanged path:** `adapt()` output for all 9 real client states from the 2026-11-14 sweep is
  **byte-identical** before and after.
- **Edge sweep:** 34/34 variants build strictly (17 each for Bismaya and Ritesh). That includes no
  income, no assets, no goals, and all three combined. Before the change, 3 variants failed, and "no
  income" had not been exercised (see below).
- **Example (Ritesh with no income):**
  - score 34%
  - cashflow_comment: "No monthly income is recorded. Monthly outgoings are ₹42,000 of household
    expenses, ₹31,200 of EMIs and ₹46,000 of SIPs."
  - health_summary: "…With no monthly income recorded, the score rests on liquid assets, which cover
    8 months of outgoings, against ₹31,200 a month in EMIs."
- **Dashboard:** :8001 was restarted. `POST /api/financial-plan/ppt` for Ritesh with no income and no
  assets returns 200.
- **Note on the sweep script:** the first sweep's "no salary" variant was a silent no-op, because
  `financial_summary` is a list in real data. Once corrected, it reproduced the 12-token failure
  before this change was made.

## Goal
Download PPT fails in strict rendering for three kinds of client data. The adapter leaves tokens
unset where it should state the empty case. Fill each one with a factual fallback.

## Context & rationale
Found on 2026-11-14 by an edge-case sweep after plan 0009. Two real client states (Bismaya
Sebastian, Ritesh Kumar) were built with one thing removed at a time, with no `--allow-missing`:

| Case | Missing tokens | Where |
|---|---|---|
| **Monthly income is 0** (retired client, or salary missing in Airtable) | 12: `cashflow_comment`, `emergency_reserve`, `emi_note`, `emis_pct`, `expenses_pct`, `gross_monthly_income`, `gross_monthly_income_short`, `health_score`, `health_summary`, `monthly_expenses`, `monthly_surplus`, `savings_pct` | `_cashflow` returns `{}` when `income == 0` |
| **No assets recorded** | `allocation_comment` | `_assets` sets it only when `totals` is non-empty |
| **No goals at all** (not even retirement) | `goals_section_intro`, `goals_funding_intro`, `first_goal_year`, `last_goal_year` | `_goals_section` sets the intros only when goals have years. `pptx_derive` sets the years only from a non-empty roadmap. |

The other 13 variants per client built fine: no loans, no FDs, no policies, no SIPs, no other goals,
retirement-only, no freed-EMI schedule, 0 or 3 goal sources, no term summary, no retirement schemes,
and no children. A live sweep of all 10 Airtable clients built every deck whose Make plan succeeded.
Chandan Singh's Make plan fails with a `GraphRecursionError` on both old and new pins; that is out of
scope here.

**Renderer constraints checked:**
- `pptx_graphics.pct()` parses `"—"` as 0. Slide 3's bar then shows no expense or savings segments,
  and slide 7's gauge uses the numeric `health_score`.
- `first_goal_year` and `last_goal_year` are derived only when the roadmap is non-empty, so an adapter
  value for the empty case does not conflict.

**Health score with no income.** The four sub-scores are savings rate, EMI ratio, reserve months and
liquidity. The first two are ratios to income and are undefined at zero income. The design choice:
- leave the savings part out
- score EMIs 1 if there are none, 0 if there are any (debt with no income is maximum strain)
- keep reserve and liquidity unchanged
- state this in the summary sentence, so the gauge reads honestly

## Affected files
- `Financial_Planning/PPTX_Migration/adapter.py`: **edit** (`_health_score`, `_cashflow`, `_assets`, `_goals_section`)
- `Financial_Planning/PPTX_Migration/commentary/skills/cashflow-health/SKILL.md`: **edit** (rules for the no-income case)
- `Financial_Planning/tests/test_deck_empty_data.py`: **create**

## Implementation steps
1. **`_health_score`:** accept `savings_rate=None` to mean "no income". Drop the savings part and
   average the remaining three.
2. **`_cashflow`,** when `income == 0` (no early return any more):
   - `gross_monthly_income` and `gross_monthly_income_short`: `"Nil"`.
   - `monthly_expenses`: as today.
   - `expenses_pct`, `emis_pct` and `savings_pct`: `"—"`.
   - `emi_note`: as today.
   - `monthly_surplus`: `"Nil"`.
   - `emergency_reserve`: as today.
   - `health_score`: `_health_score(None, 0.0 if no EMIs else 1.0, months, liquidity)`.
   - `cashflow_comment`: "No monthly income is recorded. Monthly outgoings are {expenses} of household
     expenses[, {emis} of EMIs][ and {sips} of SIPs]." With no outgoings either: "No monthly income or
     outgoings are recorded."
   - `health_summary`: "Your financial health is {tone}, with a score of {score}. With no monthly
     income recorded, the score rests on liquid assets, which cover {reserve} of outgoings, [and
     {emis} a month in EMIs | with no EMIs to service]."
   - The path for income > 0 is unchanged.
3. **`_assets`:** when `totals` is empty, `allocation_comment` = "No assets are recorded yet, so there
   is no allocation to show."
4. **`_goals_section`:** when there are no goals with a target year:
   - `goals_section_intro` = "No goals are recorded in this plan yet."
   - `goals_funding_intro` = "With no goals recorded, there is nothing to fund yet."
   - `first_goal_year` and `last_goal_year` = `"—"`
5. **`cashflow-health` skill:** add rules for the no-income wording, so LLM mode (plan 0008) rewrites
   it correctly.

## Contract / interface changes
None. These tokens were already in the schema; they now always have values.

## Env / ports touched
None. Restart :8001 to pick up the change.

## Acceptance criteria & how to verify
- The edge sweep, rerun: all 16 variants build for both clients.
- Values for the unchanged path are byte-identical: `adapt()` output for the reference states
  (Bismaya, Ritesh) is equal before and after.
- `python -m pytest Financial_Planning/tests -q` is all green.

## Tests
`Financial_Planning/tests/test_deck_empty_data.py`:
- With no income, `_cashflow` returns all 12 tokens and the documented score.
- With income, it is unchanged (spot values).
- No assets gives the comment.
- No goals gives the intros and the years.

## Risks & rollback
- The wording on a no-income deck is new. Review one such deck.
- Rollback: revert the `adapter.py` edits.

## Out of scope
- Chandan Singh's Make plan recursion error.
- Making the cash-flow bar visually explain "no income". It shows empty segments.

## Docs to update
None. No architecture change.

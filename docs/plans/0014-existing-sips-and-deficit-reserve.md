# Plan 0014 — Count existing SIPs towards retirement; keep savings aside for a monthly deficit

- **Status:** executed (20 December 2026)
- **Branch / PR:** uncommitted on `main`, for review with the funding-reconciliation changes
- **Owner:** Claude Code

## Goal
Stop overstating the retirement gap for clients who already run SIPs, and stop allocating savings to
goals when the household needs them to pay its monthly bills.

## Context & rationale
1. `calculate_age` deducts existing mutual fund SIPs from `monthly_surplus`, but their future value was
   credited nowhere. A ₹40,000 SIP lowered the surplus and left the retirement corpus unchanged.
   Airtable stores one total (`current_sip_going_on`) with no purpose, so it is counted towards
   retirement (user decision, 20 December 2026).
2. `plan_goals` could spend the whole liquid pool on goals for a household whose outgoings exceed its
   income. The pool must first cover the projected deficit.

## Affected files
- `Financial_Planning/Nodes/retirement_nodes.py` (edit)
- `Financial_Planning/Nodes/allocations_nodes.py` (edit)
- `Financial_Planning/PPTX_Migration/adapter.py` (edit)
- `backend/financial_plan_runner.py`, `components/FinancialPlanPanel.tsx` (edit)
- `Financial_Planning/tests/test_existing_sips_and_deficit_reserve.py` (create)
- `components/__tests__/FinancialPlanPanel.goalAllocation.test.tsx` (edit)
- `PROJECT_OVERVIEW.md` (edit)

## Implementation steps
1. `_existing_sips_fv(investments, years)`: each fund's `sip_amount` invested monthly to retirement at
   that fund's `expected_annual_return` (10% when missing, as for existing holdings).
2. `retirement_goal`: subtract it from the need, as a separate `future_values_existing_sips` source.
3. `wealth_at_retirement`: new `existing_sips` bucket, included in `total_corpus`. The annuity check
   adds it to the mutual fund row.
4. `_deficit_reserve`: 12 × the deficit remaining in each year to retirement, after EMI releases.
   Releases fall on whole-year boundaries, like goal SIPs, so the reserve rounds up by under a year
   per loan. No growth is assumed, matching the cash-flow warning.
5. `plan_goals`: take the reserve out of the liquid pool before any goal is funded. Record
   `deficit_reserve` and `deficit_reserve_needed`.
6. `plan_prepayments`: pass a monthly balance of at least zero. The reserve already covers the
   deficit, so the engine must not charge it to the remaining pool a second time.
7. Show both in the plan panel and the deck.

## Contract / interface changes
- `goal_funding[]` / `optimal_goal_allocation`: `deficit_reserve`, `deficit_reserve_needed`.
- `wealth_at_retirement.breakdown.existing_sips`.
- `summary.deficit_reserve`: `{reserved, needed}` or `null`. No new routes, env vars or graph nodes.

## Env / ports touched
None.

## Acceptance criteria & how to verify
- A running SIP raises the retirement corpus by exactly its future value and lowers the need by the same.
- A household in deficit funds no goal from savings needed for the deficit. When savings suffice, the
  cash-flow warning reports no cash shortfall.
- Clients with no SIP and no deficit get the same plan as before.

## Tests
`Financial_Planning/tests`, `backend/tests`, `backend-airtable/tests`, Vitest and `tsc --noEmit`.

## Risks & rollback
A SIP meant for another goal makes retirement look better than it is. Revert this plan's edits to undo.

## Out of scope
Tagging SIPs to goals, using reserved savings to close a loan early, and note wording.

## Docs to update
`PROJECT_OVERVIEW.md` §5.3, §5.5, the summary shape and known issues.

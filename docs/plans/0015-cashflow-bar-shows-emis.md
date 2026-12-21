# Plan 0015 — Show EMIs and prepayments in the cash-flow bar; bring the docs up to date

- **Status:** executed (21 December 2026)
- **Branch / PR:** uncommitted on `main`, for review with the funding-reconciliation changes
- **Owner:** Claude Code

## Goal
Make the bar on the deck's Monthly Income & Surplus slide account for the whole of a client's income.

## Context & rationale
The renderer dropped the bar's EMI segment and stretched the rest to full width. For a client with
loans the segments did not match their own labels: expenses of 82% filled the bar. Money reserved for
prepayments had no segment either, so it was drawn as unallocated surplus (₹1,568 appeared as about
13% of income). The template already has an EMI segment and legend entry, so no template change is needed.

Prepayments share the EMI segment. Both go to the lender, and a fifth colour would crowd the legend.

## Affected files
- `Financial_Planning/PPTX_Migration/adapter.py`, `schema.py` (edit)
- `FP-PPT-AI-NEW/placeholder_template_package/pptx_graphics.py` (edit)
- `Financial_Planning/PPTX_Migration/commentary/skills/cashflow-health/SKILL.md` (edit)
- `Financial_Planning/tests/test_cashflow_bar.py` (create)
- `PROJECT_OVERVIEW.md`, `FP-PPT-AI-NEW/README.md` (edit)

## Implementation steps
1. `adapter._cashflow`: include the prepayment reserve when sharing out income, and return it as
   `prepayment_pct`. `_cashflow_without_income` returns a dash, like the other shares.
2. `schema.GRAPHIC_INPUTS`: allow `prepayment_pct`, which only the bar reads.
3. `graphics()` slide 3: draw expenses, EMIs plus prepayments, savings and unallocated surplus.
   Rename the legend entry to "Loan EMIs and prepayments" when there is a reserve and move the later
   entries along. With no loans, remove the entry and close the gap, as before.
4. When commitments exceed income, scale the segments to total commitments. Labels remain shares of
   income, so they add up to more than 100%, and the comment states the shortfall.
5. Update `PROJECT_OVERVIEW.md` for this change and the undocumented funding and deck changes.

## Contract / interface changes
New deck value `prepayment_pct`. No routes, env vars, state keys or graph nodes.

## Env / ports touched
None.

## Acceptance criteria & how to verify
- With a loan, each segment's width matches its share of income.
- Unallocated surplus is drawn at its own size when money is reserved for prepayments.
- Clients without loans get the same bar as before.

## Tests
`Financial_Planning/tests/test_cashflow_bar.py`, the Python suites, and rendered slides.

## Risks & rollback
Presentation only; no plan figure changes. Revert this plan's edits to undo.

## Out of scope
The health score formula and the template file.

## Docs to update
`PROJECT_OVERVIEW.md` §5.3, §5.5, §5.6, §11 and §19; `FP-PPT-AI-NEW/README.md`.

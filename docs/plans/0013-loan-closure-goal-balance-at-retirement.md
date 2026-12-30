# Plan 0013 — Loan-closure goal: fund only what is left at retirement, and pay it off then

- **Status:** executed
- **Branch / PR:** direct to `main` (user asked for direct commits)
- **Owner:** Claude Code

## Goal
When a loan would still be running after retirement, the plan should save only the balance left on
the retirement date, and show that balance being paid off at retirement on the loan slide and in the
UI. Today it saves the whole of today's outstanding amount and never uses the money on the loan.

## Context & rationale
`add_goals` (`Financial_Planning/Nodes/goal_consolidation_nodes.py`) adds a goal
"Loan Closure: <type>" for each loan whose close date falls after the retirement year
(PROJECT_OVERVIEW §5.5). Two problems, seen in Mr. Ginnu George's deck (December 2026):

1. **The amount is wrong.**
   - The goal amount is the outstanding balance **today**: ₹1.40 Cr.
   - The client keeps paying the EMI (₹1.4 L a month) from salary until retirement. At 7.5% the
     loan has about 157 months left, so only about **₹1.98 L** remains after 156 months, at
     retirement in Dec 2039.
   - The plan diverted ₹22,345 a month of SIP and a ₹10.4 L lumpsum to build ₹1.32 Cr for that.
2. **Nothing pays the loan with the money.**
   - The prepayment engine (plan 0011) leaves loan-closure goals out on purpose (K1). It decides
     prepayment on its own (7.5% loan against a 12% return, so no prepayment).
   - The deck therefore says both "save ₹1.40 Cr to close the loan by 2039" and "no prepayment;
     the loan runs to 2040".

**Fix (option 1, chosen by the user):**
- The goal is the balance left at retirement, from the loan's own amortisation at the current EMI.
- That balance is recorded as a one-time payoff at retirement, which the deck's loan slide and the
  UI loan table show.
- The prepayment engine is not changed.

## Affected files
- `Financial_Planning/Nodes/goal_consolidation_nodes.py`: **edit** (`add_goals`; new helper
  `_balance_after`).
- `Financial_Planning/Models/client_data_state.py`: **edit** (new key `loan_closure_at_retirement`).
- `Financial_Planning/PPTX_Migration/adapter.py`: **edit** (`_loans`, `_misc_goals`).
- `backend/financial_plan_runner.py`: **edit** (`_build_loan_prepayment_preview`: add
  `closure_at_retirement` to each loan).
- `components/FinancialPlanPanel.tsx`: **edit** (type + show the retirement payoff in the loan
  table).
- `Financial_Planning/tests/test_loan_closure_at_retirement.py`: **create**.
- `PROJECT_OVERVIEW.md`: **edit**.

## Implementation steps
1. **`add_goals`.**
   - Months to retirement `m = max(0, (retirement_age − client_age) × 12)`, the same convention as
     `retirement_year`.
   - For each loan with `P > 0`, `EMI > 0` and a finite `n = remaining_tenure(P, r, EMI)`:
     - Trigger the goal when `n > m` (month-accurate). Before, it compared calendar years, which
       missed loans closing later in the retirement year and fired on a loan ending a month later.
     - `balance = _balance_after(P, r, EMI, m)`, where
       `P(1+r)^m − EMI((1+r)^m − 1)/r`, and `P − EMI·m` when `r = 0`; never below 0.
     - Skip when `balance < 1`.
   - Goal: `target_corpus = corpus_needed = corpus_gap = capital_required_at_target_year = balance`,
     `target_year = retirement_year`. All other keys as before.
   - Add a `loan_closure` dict to the goal: `loan_index`, `loan_type`, `outstanding_today`,
     `balance_at_retirement`, `payoff_date` (`_add_months(today, m)` ISO), `payoff_year`,
     `emis_left` (`n − m`, 1 dp), `interest_saved` (`max(0, EMI·(n − m) − balance)`),
     `baseline_close_date`.
   - Return `loan_closure_at_retirement`: the list of those dicts.
2. **`ClientState`.** Add `loan_closure_at_retirement: list`.
3. **Deck `_loans`.**
   - Match the closure to the loan by `loan_index`, falling back to `loan_type`.
   - When the engine recommends no extra payment (or there is no engine plan):
     - `new_closing_year` = payoff year;
     - `prepay_amount` = "₹1,97,665 in Dec 2039";
     - `interest_saved` = the closure's;
     - `years_saved` = whole months, e.g. "1 month";
     - comment: "No prepayment is recommended now (<reason>). The ₹1.98 L still owed in Dec 2039,
       when you retire, is paid off from the loan-closure fund, so no EMI runs into retirement."
   - When the engine does prepay, keep its numbers and add the sentence "Any balance left at
     retirement is paid off from the loan-closure fund."
4. **Deck `_misc_goals`.** For a loan-closure goal, use this comment: "Pays off the <amount> still
   owed on the <loan> when you retire in <year>, so no EMI runs into retirement." The other goal
   fields are unchanged.
5. **Runner preview.** Each loan row in `loan_prepayment_preview.recommended_strategy_by_loan` gets
   `closure_at_retirement: {date, amount, interest_saved} | null`, matched by type.
6. **Panel.**
   - Extend the type.
   - In the loan table's "Prepaid" cell, add a line "₹X at retirement (date)".
   - In the "New close" cell, show the payoff date when there is a closure.
7. **PROJECT_OVERVIEW.** Update the §5.5 `add_goals` row, and note the state key in the
   prepayment-engine bullets.

## Contract / interface changes
- New state key `loan_closure_at_retirement` (list).
- The loan-closure goal amount changes from the outstanding balance today to the balance at
  retirement.
- `summary.loan_prepayment_preview.recommended_strategy_by_loan[].closure_at_retirement` added.
- No routes, env vars or nodes change.

## Env / ports touched
None.

## Acceptance criteria & how to verify
- Ginnu's numbers (₹1.40 Cr, 7.5%, EMI ₹1.4 L, 13 years to retirement): the goal is about
  ₹1.98 L, not ₹1.40 Cr.
- A loan that closes before retirement still gets no goal.
- The deck's loan slide shows the payoff in the retirement year, and the goal slide comment says
  what it pays off.
- Full pytest and vitest suites show no new failures; `tsc` has the same baseline.

## Tests
`test_loan_closure_at_retirement.py` covers:
- the balance-at-retirement maths (and `r = 0`);
- no goal when the loan ends before retirement;
- Ginnu's case, about ₹1.98 L and a payoff in the retirement year;
- the deck `_loans` row and comment for a no-prepayment engine plan;
- the runner preview field.

## Risks & rollback
- Plans for clients with loans past retirement fund much less for loan closure. That is the intent;
  the freed money flows to the other goals and retirement through `plan_goals`.
- If the engine does prepay, the goal is still sized for no prepayment, which overstates the goal
  slightly. Accepted; see "Out of scope".
- Rollback: revert the commit.

## Out of scope
- Changing the prepayment engine, or making it aware of the closure fund (option 2).
- Term-insurance loan cover, which should keep clearing today's debt.
- Re-sizing the goal after an engine prepayment.

## Docs to update
`PROJECT_OVERVIEW.md` §5.5 (`add_goals` row) and §5.3 (prepayment engine notes, state key).

## Execution notes (2026-12-18)
- The deck adapter matches the closure to the loan by its raw position in `liabilities`, falling back
  to type. The old dict-only counter is kept for the existing `per_loan` fallback.
- Verification:
  - pytest (`Financial_Planning`, `backend`, `backend-airtable`): 223 passed, including 14 new;
  - `agent/tests`: the same 1 known failure;
  - vitest: 134 passed, the same 5 failures as before;
  - tsc: the same 9 errors as before.
- Live run (Mr. Ginnu George, local backend):
  - the "Loan Closure: Home loan" goal is ₹1,97,665 (was ₹1.40 Cr), funded by SIP ₹315 a month and
    freed EMIs;
  - loan slide: "Prepayment Amount ₹1,97,665 in Dec 2039 · Closing Year 2039 · Interest Saved ₹1,497
    · Years Saved 1 month", with the payoff commentary;
  - the money freed up went to the education goals.

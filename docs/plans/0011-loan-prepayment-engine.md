# Plan 0011 — Loan Prepayment Engine (Armstrong Capital final-logic spec)

- **Status:** executed (2026-11-15, by Fable 5.2)
- **Branch / PR:** `feat/loan-prepayment-engine` (working copy is not a git repo — take a rollback copy instead, see Risks)
- **Owner:** Claude Code (planner) · **Executor:** Fable 5.2
- **Source spec:** `Armstrong_Capital_Loan_Prepayment_Engine_Final_Logic.docx` (repo root), §1–§14. Section numbers below (`spec §N`) refer to it.

---

## 0. Read this first: flags

### 0.1 Things that BREAK or CHANGE the current flow

| # | What changes | Why | Who notices |
|---|---|---|---|
| B1 | **`plan_prepayments` is rewritten.** The snowball lump-sum + avalanche monthly-top-up waterfall goes away. A deterministic engine takes its place: it compares no extra payment, immediate, deferred, recurring and hybrid schedules (spec §10–§11). | The old logic has no emergency reserve, no affordability bands, no return comparison and no economic-benefit test. It also spends the **whole** post-goal liquid pool. All of these breach spec §1, §3, §5, §7 and §11. | Deck loan slides, plan UI, choose_optimal_strategy |
| B2 | **The `plan_prepayments ↔ plan_goals` loop runs once instead of up to 8 times.** `check_for_pre_payment` no longer runs the ₹500 interest-saved convergence loop. | The engine searches the schedules itself. Re-running it on its own output would spend the same money twice and break spec §14 ("never count an asset both toward a goal and toward prepayment"). | Workflow runtime gets shorter. Graph edges are unchanged. |
| B3 | **The loan priority score changes from about 0–10 to 0–100**, with a new formula (`0.35C + 0.20E + 0.15K + 0.15T + 0.15S`, spec §4). The old `_score_loan` (0.4/0.3/0.3) is deleted. | Spec §4. | `per_loan[].loan_score`. Only `choose_optimal_strategy` reads it, and it only needs the ordering. |
| B4 | **Prepayment capacity now deducts EMIs.** The current `monthly_surplus` (from `calculate_age`) does **not** subtract EMIs (PROJECT_OVERVIEW §5 notes this). The engine uses `ending_monthly_surplus − total current EMIs`, floored by the rules in §3.4 below. | Spec §3 and §5 (household affordability). Without this, the engine would "prepay" with money that already pays the EMIs. | Recurring and deferred prepayments will be much smaller, or zero, for many clients. **This is expected and correct.** |
| B5 | **Liquid funds are no longer all spent.** Lump sums are capped at *safe capacity*: the liquid pool minus the emergency-reserve shortfall minus near-term goal reserves (spec §5). | Spec §5 and §14. | `lump_sum_applied` drops for most clients. The deck shows smaller or "Nil" prepayments. |
| B6 | **Freed EMIs no longer cascade into the next loan inside the prepayment step.** When a loan closes or its EMI drops, the freed amount goes only into `freed_timeline` → `plan_goals` (goal priorities first). | Spec §14: "redirect actual freed cash flow using goal priorities". | Later loans get less acceleration. |
| B7 | **`choose_optimal_strategy` falls back to the no-prepayment baseline when prepaying hurts goals.** Today, if every scenario is infeasible, it picks `prepay_loans[-1]`, which is a prepayment that hurts goals. | Spec §1: "A high priority score cannot override … essential-goal safeguards". Spec §11: reject schedules that breach goal safeguards. | The optimal plan can now be "no extra payment". |
| B8 | **`avg_monthly_extra_applied` becomes 0.** The engine makes discrete payments, not a monthly EMI top-up. The deck's `emi_topup` token reads "Nil". The future payments are described in a new `prepayment_schedule` token and in the loan comment. | It follows from the strategy model (spec §10). | Deck slides 8, 9 and 22–25 |
| B9 | **Penalty-period loans are no longer skipped for good.** `is_under_penalty_period` + `time_left_to_come_out_of_penalty_period(months)` becomes the *earliest permitted payment month*. Deferred, recurring and hybrid payments can start after it. | The spec excludes penalties as a *cost* (§1 Excluded), but lender rules still apply (§2, §14). | Those loans may now show deferred payments. |
| B10 | **The baseline interest figure becomes exact.** It comes from a month-by-month amortisation with a final partial instalment, instead of `EMI × n − P` with fractional `n` (spec §9). | Spec §9. | Interest figures move by a few hundred rupees. |

### 0.2 NEW logic (nothing in the codebase does this today)

1. Household EMI ratio and its bands: Normal / Caution / High stress / Distressed (spec §3).
2. Emergency reserve of 6 × essential expenses, projected forward with inflation (spec §5). The emergency-fund node `check_and_allocate_emergency_fund` is **commented out** in the workflow, so nothing protects this reserve today.
3. Safe capacity, near-term goal reserves, and the maximum potential prepayment (spec §5).
4. Comparison of the loan rate with the investment return, with D-bands (spec §7).
5. Candidate amounts at 25/50/75/100% of safe capacity, deduplicated and filtered by the lender minimum (spec §8).
6. A target-EMI prepayment for EMI ratios above 50%, using the present-value formula (spec §8).
7. Simulation of both the "reduce tenure" and "reduce EMI" treatments (spec §9).
8. A monthly cash-accumulation projection, with immediate, deferred, recurring and hybrid schedule search over a rolling 120-month window, simulated to loan closure (spec §10).
9. Economic benefit = PV(interest avoided) − PV(investment growth forgone), plus the tie-break rules (spec §11).
10. A structured output covering spec §13: priority, affordability, strategy, schedule with reasons, outcome, liquidity at each date, goals before and after, comparison, and audit trail.
11. **Thresholds the spec leaves open, chosen in this plan.** Each is a named constant in `config.py` so it can be tuned:
   - Bands for the financial-stress component (S).
   - What counts as "similar" benefit in tie-breaks.
   - Rounding of candidate amounts.
   - The recurring-cadence search set.
   - The default return assumption.

### 0.3 Data gaps: inputs the spec needs that Airtable does not provide

The engine **must not invent these** (spec §2 "Data quality"). It uses the stated default and lists the item in `audit.missing_inputs` / `audit.assumptions`.

| Spec input | Today | Engine behaviour |
|---|---|---|
| Remaining tenure | Not captured | Derived from P, r and EMI (`remaining_tenure`). Recorded as `derived`, not missing. |
| Lender prepayment treatment (reduce EMI / tenure) | Not captured | Optional liability key `prepayment_treatment` ∈ `reduce_tenure`/`reduce_emi`/`either`. If absent, simulate both, label the result `treatment_unverified`, and ask for verification. |
| Lender minimum prepayment | Not captured | Optional key `min_prepayment_amount`. Default ₹0, flagged. |
| Frequency restriction | Not captured | Optional key `max_prepayments_per_year`. Default unlimited, flagged. |
| Essential vs total expenses | Only `monthly_expenses_excl_emis` | Essential = `monthly_expenses_excl_emis` + `miscellaneous_kids_education_expenses_monthly`. Vacation is excluded. Flagged as an assumption. |
| Spouse income (joint household) | Not captured | Income = `monthly_salary` + `other_income`. Flagged ("spouse income not captured"). |
| Overdue / missed repayments | Not captured | Assumed none. Flagged. |
| Per-asset availability / pledged status | Not captured | All `liquid_pool` assets treated as available. FDs are treated as breakable. Flagged. |
| Approved return assumption | Partial: FD `interest_rate`, MF `expected_annual_return` | Value-weighted over liquid assets that have a rate. Otherwise default 8% (the planning rate `plan_goals` already uses). Marked `assumed`. |
| Lender's actual amortisation schedule | Not captured | Standard reducing-balance formula. Flagged "use lender schedule when available". |

Adding these as Airtable fields is **out of scope**. The engine reads the optional keys when present, so they can be wired later without touching it.

### 0.4 Existing behaviour this plan keeps on purpose (flag for a later plan)

- **K1. Loan-closure goals.** `add_goals` turns loans that outlive retirement into `loan_closure` goals with `corpus = full outstanding P`. That overstates the need, because the balance at retirement is lower than P. Combined with the engine, this could reserve money for a loan the engine is also prepaying. **This plan does not change `add_goals`.** The engine leaves `loan_closure` goals out of its goal reserves and its goal-impact comparison. Recommended follow-up: set corpus = projected balance at retirement under the chosen schedule.
- **K2. The post-retirement-unfunded-goal guard** in `plan_prepayments` stays as a goal safeguard. It becomes a recorded reason (`strategy = no_extra_payment`, reason `post_retirement_goal_unfunded`).
- **K3. `calculate_age` keeps its EMI-free `monthly_surplus`.** The engine deducts EMIs locally (B4). Fixing the surplus globally would change every goal SIP in the plan, so it needs its own plan. **Decision for the user. See §Open questions Q1.**

---

## Goal
Replace the current loan-prepayment heuristic with a deterministic engine that implements the Armstrong Capital spec. The engine decides which loan to assess, whether, when and how much to prepay, and when to stop. It protects the emergency reserve, affordability and goals, and it returns a full audit trail (spec §13). The LangGraph topology stays the same.

## Context & rationale
- The current pipeline (PROJECT_OVERVIEW §5.3): `goal_prioritization → freed_emi_by_year → plan_goals → [check_for_pre_payment] → plan_prepayments → plan_goals → … → choose_optimal_strategy → invest_monthly_surplus`.
- **Where the engine runs.** It runs **after** the first `plan_goals`. That run's `ending_liquid_pool` and `ending_monthly_surplus` already exclude money assigned to goals, which satisfies spec §5 ("goal-linked assets") and §14 ("never count an asset twice"). The second `plan_goals` run then recalculates goal funding after the prepayments (spec §1, "after every prepayment recalculate … goal funding"). `choose_optimal_strategy` rejects the schedule if goals got worse (spec §11).
- **Pure module, thin node.** All maths lives in a new package, `Financial_Planning/Loan_Prepayment/`, as pure functions with no LangGraph, LLM or I/O. That makes the spec testable line by line. `plan_prepayments` becomes a thin adapter that builds inputs from state, calls the engine, and maps the result to the **existing** `liability_allocation` shape (legacy keys kept), plus a new `engine` sub-dict.
- **No LLM.** Spec §1: "deterministic calculations for amounts and schedules; AI explains results". The deck commentary (the `loans` skill) does the explaining.

## Affected files
| Path | Action |
|---|---|
| `Financial_Planning/Loan_Prepayment/__init__.py` | create |
| `Financial_Planning/Loan_Prepayment/config.py` | create: every threshold as a named constant |
| `Financial_Planning/Loan_Prepayment/engine.py` | create: pure engine |
| `Financial_Planning/Nodes/allocations_nodes.py` | edit: rewrite `plan_prepayments`, delete `_score_loan`, edit `choose_optimal_strategy` |
| `Financial_Planning/Nodes/basic_calculations_nodes.py` | edit: `check_for_pre_payment` runs a single iteration |
| `Financial_Planning/Models/client_data_state.py` | edit: add `loan_prepayment_engine: dict` |
| `Financial_Planning/Workflow/workflow.py` | edit: docstring lines for `plan_prepayments` / `choose_optimal_strategy` only |
| `backend/financial_plan_runner.py` | edit: add `loan_prepayment_preview` to `summarize_plan_state` |
| `components/FinancialPlanPanel.tsx` | edit: `PlanSummary` type + a "Loan prepayment" section |
| `Financial_Planning/PPTX_Migration/adapter.py` | edit: `_loans()` |
| `Financial_Planning/PPTX_Migration/schema.py` | edit: `LoanRow.prepayment_schedule` |
| `Financial_Planning/PPTX_Migration/commentary/skills/loans/SKILL.md` | edit |
| `Financial_Planning/tests/test_loan_prepayment_engine.py` | create |
| `Financial_Planning/tests/test_prepayment_workflow_integration.py` | create |
| `PROJECT_OVERVIEW.md`, `AGENTS.md` | edit (docs) |

---

## Implementation steps

### Step 1 — `Financial_Planning/Loan_Prepayment/config.py`
Constants only. Rates are decimals.
```python
EMI_RATIO_CAUTION = 0.30          # ratio < 0.30 → normal; 0.30 ≤ ratio ≤ 0.50 → caution
EMI_RATIO_HIGH    = 0.50          # ratio > 0.50 → high stress
EMERGENCY_MONTHS  = 6
NEAR_TERM_GOAL_YEARS = 2          # goals due within 2 years are reserved
INFLATION_RATE    = 0.06          # same as retirement_nodes default
DEFAULT_RETURN    = 0.08          # same planning rate plan_goals uses
D_FAVOURED  = 0.01                # D >  +1pp → favoured
D_UNFAVOURED = -0.01              # D < −1pp → retain investment
CANDIDATE_PCTS = (0.25, 0.50, 0.75, 1.00)
CAUTION_PCTS   = (0.25, 0.50)
DETAIL_WINDOW_MONTHS = 120        # candidate payment dates searched; amortisation runs to closure
RECURRING_CADENCES = (1, 3, 6, 12)   # search parameters, not a fixed interval (spec §10)
DEFERRED_PCTS = (0.50, 1.00)
ROUND_TO = 1000                   # round candidate amounts DOWN to ₹1,000, except an exact closing payment
MIN_PRACTICAL_PAYMENT = 10000     # floor when lender minimum unknown, so recurring doesn't generate ₹37 payments
SIMILAR_ABS = 5000; SIMILAR_REL = 0.02   # "similar benefit" = within max(₹5,000, 2% of best)
GOAL_GAP_TOLERANCE = 1000         # ₹ increase in total goal gap that counts as "goals harmed"
MAX_MONTHS = 600
# Stress component S, on post-EMI surplus ratio = (income − essential − EMIs) / income
S_BANDS = [(0.20, 0), (0.10, 25), (0.05, 50), (0.0, 75)]   # ratio ≥ threshold → score; < 0 → 100
```
Comment at the top of the file: *"Operational starting thresholds (spec §4). Validate against real cases before production."*

### Step 2 — `Financial_Planning/Loan_Prepayment/engine.py`: building blocks
Every function is pure and type-hinted. Money is a float in ₹. Months are ints, with month 0 = today.

1. **`normalise_rate(x) -> float | None`.** None or empty → None. `x > 1` → `x / 100`. Otherwise `x`.
2. **`validate_loan(loan) -> (clean: dict, missing: list[str], provisional: bool)`.**
   - Reads `outstanding_balance`, `interest_rate`, `emi_amount` and `type`, plus the optional `prepayment_treatment`, `min_prepayment_amount`, `max_prepayments_per_year`, `is_under_penalty_period` and `time_left_to_come_out_of_penalty_period(months)`.
   - Missing or ≤0 principal or EMI → missing.
   - Rate None → missing. Rate == 0 → keep, but add `"interest_rate is 0 — verify"` and set provisional.
   - EMI ≤ P·r (non-amortising) → provisional, `"EMI does not cover interest — verify inputs"`.
   - `earliest_month` = penalty months if under penalty, else 0.
   - Loans with missing core fields are **not** prepayment candidates. They get baseline-only output with status `provisional`.
3. **`emi_for(P, r_m, n) -> float`.** Spec §9 formula. If `r_m == 0`, return `P / n`.
4. **`principal_supported_by_emi(emi, r_m, n) -> float`.** PV formula `emi·(1−(1+r_m)^−n)/r_m`, or `emi·n` when `r_m = 0`.
5. **`amortise(P, annual_rate, emi, start_month=0, payments: dict[int,float] = {}, treatment='reduce_tenure', max_months=600) -> Schedule`.**
   - Monthly loop:
     - interest = P·r_m
     - principal = min(emi − interest, P)
     - The last instalment is partial.
     - After the scheduled EMI in month m, apply `payments.get(m, 0)`, capped at the remaining P.
     - If `treatment == 'reduce_emi'` and a payment happened, set `emi = emi_for(P_new, r_m, n_remaining_original)`, where `n_remaining_original` = months left in the **pre-payment** tenure at that point.
   - `Schedule` (dataclass) holds:
     - Per-month lists: `balance`, `interest`, `outflow` (EMI + prepayment), `emi_paid`.
     - `close_month`, `total_interest`, `final_emi`.
   - Stops at P ≤ 0.01 or `max_months`.
   - **Spec §9 check:** for the zero-rate case use `P/n`.
6. **`household_affordability(income, essential, total_emis) -> dict`.**
   - Returns `{emi_ratio, status, e_score, notes}`.
   - Income ≤ 0 → `status='distressed'`, `emi_ratio=None`, `e_score=100`, note "income zero/negative — affordability unresolved".
   - essential + total_emis > income → `status='high_stress'`, regardless of the ratio (spec §3).
   - Otherwise:
     - ratio < 0.30 → `normal` / 20
     - 0.30 ≤ ratio ≤ 0.50 → `caution` / 60
     - ratio > 0.50 → `high_stress` / 100
7. **`stress_score(income, essential, total_emis) -> int`.** Uses `S_BANDS` on `(income − essential − total_emis)/income`. Income ≤ 0 or ratio < 0 → 100.
8. **`priority_score(loan, schedule, e_score, s_score) -> dict`.** Spec §4. Returns `{score, components:{C,E,K,T,S}, explanation}`.
   - **C** (rate, decimal): `<0.06`→20; `0.06–0.08` inclusive→40; `>0.08–0.10`→60; `>0.10–0.12`→80; `>0.12`→100.
   - **E** = e_score.
   - **K** = `baseline.total_interest / P × 100`: `<5`→20; `5–10`→40; `>10–20`→60; `>20–40`→80; `>40`→100.
   - **T** = `close_month/12` years: `≤1`→20; `>1–3`→40; `>3–5`→60; `>5–10`→80; `>10`→100.
   - **S** = s_score.
   - `score = round(0.35C + 0.20E + 0.15K + 0.15T + 0.15S, 1)`.
   - `explanation` is a one-line string naming the two largest contributors.
   - The score **only ranks** loans (spec §4).
9. **`comparable_return(liquid_assets) -> (rate, source)`.**
   - Value-weighted mean over `state['liquid_assets']` items: `fixed_deposits.interest_rate`, `mutual_funds.expected_annual_return` (normalised).
   - Items without a rate are left out of the weighting.
   - Nothing usable → `(DEFAULT_RETURN, 'default_planning_rate')`. Otherwise `(r, 'weighted_liquid_assets')`.
10. **`rate_vs_return(loan_rate, inv_return, source) -> dict`.**
    - `D = loan_rate − inv_return`.
    - `band` ∈ `favoured` (D > 0.01) / `inconclusive` (−0.01 ≤ D ≤ 0.01) / `retain_investment` (D < −0.01).
    - `status = 'assumed'` if source is the default, else `'complete'`.
11. **`reserve_at(m, essential_now, existing_emergency, near_term_goals, today) -> dict`.**
    - `required = 6 × essential_now × (1+INFLATION)^(m/12)`
    - `additional = max(0, required − existing_emergency)`
    - `near_term = Σ corpus_gap` over goals with `goal_type != 'loan_closure'`, `corpus_gap > 0`, and `year(m) ≤ target_year ≤ year(m) + NEAR_TERM_GOAL_YEARS`.
    - Returns `{required, additional, near_term, committed: 0.0}`.
    - **Accounting convention, stated in `audit.assumptions`:** the existing emergency fund (`financial_summary.emergency_fund_maintained`) is *not* in `liquid_pool`, so only the shortfall is deducted (spec §5).
12. **`CashProjection` (class).** Spec §10, "build future cash month by month".
    - Init: `opening = ending_liquid_pool`, `monthly_net = ending_monthly_surplus − total_current_emis` (may be negative, which is conservative; see B4), `freed_sip_schedule = ending_freed_sip_schedule` (`{year: monthly amount}`, added cumulatively from Jan of that year), `growth = comparable_return/12`.
    - `cash[m]`: `cash[0] = opening`; `cash[m] = cash[m−1]·(1+growth) + monthly_net + freed_sip_active(m)`, floored at 0.
    - Two buckets are tracked: `from_pool` (opening + its growth) and `from_savings`. Withdrawals draw `from_pool` first.
    - `withdraw(m, amount)` reduces `cash[k]` for all k ≥ m, including lost growth, by recomputing from m. It returns the split `{pool, savings}`.
    - `safe_capacity(m)` = `max(0, cash[m] − reserve.additional − reserve.near_term − reserve.committed)` (spec §5).
    - `copy()` for trial simulations.

### Step 3 — `engine.py`: per-loan schedule search
**`evaluate_loan(loan_clean, baseline, cash: CashProjection, afford, rvr, other_emis, income, today) -> dict`.**

1. **Treatments.**
   - `prepayment_treatment` set → that one (`either` → both).
   - Absent → both, with `treatment_unverified=True`.
2. **Gating (affordability × D-band).** This produces `allowed_strategies` and `allowed_pcts`.
   - `distressed` → only `no_extra_payment`, reason `affordability_unresolved`.
   - `high_stress` → only a *limited* single payment (immediate or deferred) under `reduce_emi`:
     - `target_emi = max(0, 0.5 × income − other_emis)`
     - `supported = principal_supported_by_emi(target_emi, r_m, n_remaining)`
     - `target_prepay = max(0, P − supported)`
     - Candidate = `min(target_prepay, safe_capacity(m))`. Allowed only if > 0 and it lowers the household EMI ratio.
     - Recurring and hybrid are off. Reason when blocked: `high_stress_lump_sum_blocked`.
     - Note in output: "Shortening tenure does not reduce the EMI ratio" (spec §8).
   - `caution` → pcts = `CAUTION_PCTS`.
   - `normal` → pcts = `CANDIDATE_PCTS`.
   - D-band `inconclusive` → pcts also limited to `CAUTION_PCTS`.
   - D-band `retain_investment` → `no_extra_payment` unless the high-stress cash-flow rationale applies. Reason `investment_return_exceeds_loan_rate`.
3. **Candidate amounts** at month m (spec §8):
   - `{min(p × safe_capacity(m), balance_at(m))}` for p in pcts.
   - Round **down** to `ROUND_TO`, unless the amount equals the balance.
   - Drop amounts below `max(min_prepayment_amount, MIN_PRACTICAL_PAYMENT if lender min unknown else 0)`.
   - Deduplicate.
   - Skip any month m < `earliest_month`.
4. **Strategies** (spec §10). Every trial uses `cash.copy()`, and each payment is withdrawn from that copy so later payments see the reduced capacity (spec §1: "future payments must be funded by projected funds … not by reusing today's surplus").
   - `no_extra_payment`: the baseline.
   - `immediate`: one payment at m = 0, for each candidate.
   - `deferred`: one payment at each m in `1..min(DETAIL_WINDOW_MONTHS, baseline.close_month − 1)`, at p in `DEFERRED_PCTS` ∩ allowed.
   - `recurring`: for c in `RECURRING_CADENCES`, p in pcts. Review months are `first, first+c, first+2c, …` within the window, with `first = max(1, earliest_month)`. At each review month, pay the candidate for p if it passes the step-3 floors. Respect `max_prepayments_per_year`. Stop when the loan closes.
   - `hybrid`: an immediate candidate at m = 0, then the recurring rule (c, p).
   - Each strategy runs under each permitted treatment.
5. **Per trial**:
   - `sched = amortise(..., payments, treatment)`.
   - **Economic benefit** (spec §11), with discount `d = rvr.inv_return/12` monthly, over months `0..baseline.close_month`:
     - `pv_interest_avoided = Σ (base.interest[m] − sched.interest[m]) / (1+d)^m`
     - `economic_benefit = Σ (base.outflow[m] − sched.outflow[m]) / (1+d)^m`
     - `pv_growth_forgone = pv_interest_avoided − economic_benefit`
     - Document this identity in the docstring: the cost of paying principal early at the opportunity rate.
   - `interest_saved = base.total_interest − sched.total_interest`.
   - Liquidity trail: for each payment month, `{eligible_assets: cash[m] before payment, emergency_reserve: reserve.required, additional_reserve, near_term_reserve, safe_capacity, payment, residual_liquidity: cash[m] after}`.
   - `min_residual_liquidity` = min over payment months.
   - Revised EMI and tenure come from `sched`.
6. **Selection** (spec §11):
   - Feasible = every trial (gating already removed unsafe ones).
   - `best` = max `economic_benefit`.
   - Every trial whose benefit is ≥ `best − max(SIMILAR_ABS, SIMILAR_REL × |best|)` counts as similar. Among these, prefer:
     1. higher `min_residual_liquidity`
     2. then fewer payments
     3. then smaller total paid.
   - If `best ≤ 0` → `no_extra_payment`, reason `no_positive_economic_benefit`. **Exception:** the high-stress `reduce_emi` trial is kept with reason `cash_flow_improvement` (spec §11, "a quantified cash-flow improvement may still justify"). The output then carries `emi_ratio_before/after`.
   - If the loan is provisional → `no_extra_payment`, reason `insufficient_inputs` (spec §11 last bullet).
7. **Schedule entries** (spec §13 "Schedule"). Each payment is `{date (ISO, first of month m from today), month, amount, treatment, reason}`. Reason is one of:
   - `"Immediate: safe capacity ₹X available today"`
   - `"Deferred: capacity builds from projected savings by <month>"`
   - `"Recurring review: capacity ₹X after reserves"`
   - Reduced amounts: `"Reduced to ₹X (capped at p% of safe capacity — caution band)"`.

   **Skipped review months** (recurring/hybrid only, first 12 shown) get `{date, month, amount: 0, reason: 'skipped — safe capacity below minimum'}`.
8. Return the per-loan dict (shape in §Contract below), including the top 5 alternatives, each as `{strategy, treatment, n_payments, total_paid, interest_saved, economic_benefit}`, plus the baseline row.

### Step 4 — `engine.py`: orchestration `run_prepayment_engine(inputs) -> dict`
`inputs` is a plain dict built by the node (Step 5):
- `liabilities`, `income`, `essential_expenses`, `existing_emergency_fund`
- `ending_liquid_pool`, `ending_monthly_surplus`, `ending_freed_sip_schedule`
- `goals` (the last `goal_funding[-1]['goals']`), `liquid_assets`, `today`
- `guard_reason` (str | None; from K2)

1. Validate loans. Run the baseline `amortise` for each.
2. `total_emis` = Σ EMI over **all** loans. Compute `afford = household_affordability(...)` and `s = stress_score(...)`.
3. Compute `priority_score` per valid loan. Rank descending; tie-break by higher rate, then larger balance.
4. Build `cash = CashProjection(...)` and `rvr` per loan.
5. If `guard_reason` is set, every loan is `no_extra_payment` with that reason.
6. **Shared cash.** For each loan in rank order: call `evaluate_loan(...)`. Then apply the **chosen** schedule's withdrawals to the shared `cash`, so lower-ranked loans see what is left.
7. Freed timeline (spec §14):
   - Tenure-reduced or closed loans add `{close_year: EMI}`.
   - Loans with `reduce_emi` add `{year_of_payment: EMI_old − EMI_new}` per reduction, and the remaining EMI at closure.
   - The baseline/no-payment loans add `{natural_close_year: EMI}`.
   - Sum by year.
8. Totals:
   - `allocated_lump_sum` = Σ payments drawn `from_pool`.
   - `allocated_monthly_surplus` = the monthly savings earmarked = `max(0, monthly_net)` if any payment drew `from_savings`, else 0.
9. Return `{per_loan, ranking, affordability, freed_timeline, totals, audit, review}`, where:
   - `review = {frequency:'monthly', next_review_date: first of next month, triggers:[…spec §6 list…], stop_rule:'stop additional payments once the loan closes'}`
   - `audit = {assumptions:[…], data_sources:{…}, missing_inputs:[…], limitations:[…], advisor_approval_status:'pending_advisor_review'}`

   Required limitation strings:
   - "goal shortfalls are evaluated for the whole schedule, not per payment"
   - "standard reducing-balance amortisation, not lender schedule"
   - "projected income and returns are assumptions, not guarantees"

### Step 5 — `Financial_Planning/Nodes/allocations_nodes.py`
1. **Delete `_score_loan`** (lines ~1073–1137). `goal_consolidation_nodes._score_loan_for_goal` stays (K1, out of scope).
2. **Rewrite `plan_prepayments(state)`** as a thin adapter:
   - **Keep:** the early return when there are no liabilities, unchanged.
   - **Keep:** the computation of the post-retirement-unfunded-goal guard (K2). Do not early-return: pass `guard_reason='post_retirement_goal_unfunded'` into the engine so the output is still complete.
   - Build `inputs`:
     - `fs = client_data['investment_details']['financial_summary'][0]`
     - `income = monthly_salary + other_income(rental/interest/other)`
     - `essential = monthly_expenses_excl_emis + miscellaneous_kids_education_expenses_monthly`
     - `existing_emergency_fund = emergency_fund_maintained or 0`
     - The `ending_*` values come from `state['goal_funding'][-1]`.
     - `liquid_assets = state.get('liquid_assets', [])`
     - `today = date.today()`
   - **Important:** use `state['goal_funding'][-1]` exactly as today. The router (Step 6) guarantees this node runs only once, right after the first `plan_goals`.
   - Call `run_prepayment_engine(inputs)`. Wrap it in `try/except Exception`. On error, log, return the baseline result (as the guard exit does today) with `engine={'error': str(e), 'recommended_strategy':'no_extra_payment'}`, and do not crash the plan.
   - **Map to legacy `per_loan` keys** (keeps `adapter.py`, `choose_optimal_strategy` and `test_deck_commentary_rewrite.py` working). For each loan:
     - `type`
     - `loan_score` (0–100)
     - `baseline_months`, `baseline_close_date`, `accelerated_months`, `accelerated_close_date`
     - `interest_saved`
     - `avg_monthly_extra_applied = 0.0`
     - `lump_sum_applied` (the month-0 payment)
     - `freed_by_year`
     - `freed_sip_utilized = 0.0`
     - `allocation_method_monthly = allocation_method_lump = <strategy>`
     - `penalty_expires_in_months`

     Then add the new keys `strategy`, `treatment`, `revised_emi`, `prepayment_schedule`, `future_prepayments_total`, `status`, `reason`.
   - Return the same top-level keys as today:
     - `liability_allocation: [result]`, where `result` = legacy keys + `"engine": engine_out`
     - `freed_timeline: [engine_out.freed_timeline]`
     - `used_monthly_surplus: [allocated_monthly_surplus]`
     - `used_liquid_surplus: [allocated_lump_sum]`
     - `EMI_allocated: True`
     - `loan_prepayed_times: +1`
     - `unused_monthly_surplus: [...]`
     - **New:** `loan_prepayment_engine: engine_out`
   - Remove the old inner helpers (`amortize_without_extra`, `simulate_prepayment_waterfall`, and so on) and the large debug prints. Keep one summary print block.
3. **Edit `choose_optimal_strategy(state)`** (B7):
   - `baseline_goals = state['goal_funding'][0]`, `baseline_loans = state['liability_allocation'][0]` if present.
   - `scenario_goals = state['goal_funding'][-1]`, `scenario_loans = state['liability_allocation'][-1]`. Both exist only if `len(...) > 1`; otherwise return the baseline as today.
   - **Goals harmed check.** Ignore `goal_type == 'loan_closure'` goals. The scenario harms goals if:
     - (a) any goal has a `filter` allocation with `type` in `['postponed','unfunded']` in the scenario but not in the baseline (match on `goal_name` + `target_year`), **or**
     - (b) Σ `corpus_gap` grows by more than `GOAL_GAP_TOLERANCE`.
   - **Harmed** → return the baseline goals, and `optimal_loan_allocation = {**baseline_loans, 'engine': {**engine, 'recommended_strategy': 'no_extra_payment', 'goal_safeguard_rejection': {'rejected_strategy_by_loan': {...}, 'goals_newly_short': [...], 'gap_increase': x}}}`. Set every baseline `per_loan` entry's `strategy='no_extra_payment'`, `reason='rejected: reduced goal funding'`. Also return the updated `loan_prepayment_engine`.
   - **Not harmed** → return the scenario.
   - Write `goals.before` (baseline shortfalls) and `goals.after` (scenario shortfalls), each a list of `{goal_name, target_year, corpus_gap}`, into `engine['goals']` (spec §13 "Goals").
   - Keep the return keys `optimal_goal_allocation`, `optimal_loan_allocation`, `final_unused_monthly_surplus`, `at_optimal`. Also set `optimization_score = <total economic benefit>` and `selected_scenario_index = 0 | -1` (−1 = baseline).
   - Remove the 3-signal scenario scoring. There is now only one scenario.

### Step 6 — `basic_calculations_nodes.py::check_for_pre_payment`
Replace the body with:
```python
return bool(state.get('EMI_allocation')) and state.get('loan_prepayed_times', 0) == 0
```
Update the docstring: single pass, because the engine searches schedules internally (B2). `workflow.py` edges stay the same (`True → plan_prepayments`, `False → choose_optimal_strategy`; the `'END'` key stays unused).

### Step 7 — State & workflow
- `client_data_state.py`: add `loan_prepayment_engine : dict` (plain, not `Annotated`).
- `workflow.py`: update the docstring bullets for `plan_prepayments` ("deterministic prepayment engine — see Financial_Planning/Loan_Prepayment") and `choose_optimal_strategy`. **No edge or node changes.** `run_financial_plan_workflow`'s initial_state stays the same.

### Step 8 — `backend/financial_plan_runner.py::summarize_plan_state`
Add `"loan_prepayment_preview"`, built from `state['optimal_loan_allocation'].get('engine')` (fall back to `state.get('loan_prepayment_engine')`). Use `None` if there are no loans.
```python
{
  "affordability": {"emi_ratio", "status", "notes"},
  "recommended_strategy_by_loan": [{"type","priority_score","strategy","treatment","total_prepaid",
                                    "interest_saved","economic_benefit","new_close_date","revised_emi","reason",
                                    "payments": [first 6 {date, amount, reason}]}],
  "liquidity_today": {"eligible_assets","emergency_reserve_required","additional_reserve","near_term_reserve","safe_capacity"},
  "missing_inputs": [...], "advisor_approval_status": "pending_advisor_review",
  "goal_safeguard_rejection": <dict | None>
}
```
Pass the values through `json_safe` as the other previews do. Add the key to the returned dict next to `"loans_exist"`.

### Step 9 — `components/FinancialPlanPanel.tsx`
- Add `loan_prepayment_preview?: {...}` to `PlanSummary`, matching Step 8. Every field is optional.
- Render a **"Loan prepayment"** section only when `s.loan_prepayment_preview` exists. Place it after the term-insurance section and copy that section's markup pattern (`ReviewSectionTitle`, `KvGrid`, table classes, `fmtInr`). It contains:
  1. An affordability line: EMI ratio % plus a status badge (normal = green, caution = amber, high_stress/distressed = red).
  2. A `KvGrid` for today's liquidity.
  3. A table with one row per loan: type, score, strategy, prepaid, interest saved, new close, revised EMI, reason.
  4. A muted footnote listing `missing_inputs` and "Pending advisor approval".
  5. If `goal_safeguard_rejection` is set, an amber note: "Prepayment was not recommended because it would reduce goal funding."
- Add no new npm packages.

### Step 10 — Deck: `adapter.py::_loans`, `schema.py`, `loans/SKILL.md`
- `schema.py` `LoanRow`: add `prepayment_schedule: str | None = None`.
- `adapter.py::_loans` (keep every existing key):
  - `prepay_amount` = `lump_sum_applied` (unchanged).
  - `emi_topup` = "Nil" (B8).
  - `prepayment_schedule` = up to 3 payments as `"₹2.0 L now; ₹1.5 L in Mar 2027; ₹1.0 L in Sep 2027"`, then `" + N more"` if there are more. Use the existing `_money` / `_rupees` formatters and month-year from the ISO date. "Nil" if none.
  - `comment`:
    - Prepayment, tenure-reduced: `f"At {rate}, {schedule phrase} closes the loan in {new} instead of {old}, saving {saved} of interest."`
    - Prepayment, `reduce_emi`: `f"At {rate}, {schedule phrase} cuts the EMI from {emi} to {revised} and saves {saved} of interest."`
    - None: `f"No prepayment is recommended now ({reason_text}); the loan runs to {close} on the current EMI and is reviewed monthly."`
    - `reason_text` mapping: `no_positive_economic_benefit` → "investments are expected to earn more than the loan costs"; `affordability_unresolved` / `high_stress_lump_sum_blocked` → "household EMIs are already high"; `rejected: reduced goal funding` / `post_retirement_goal_unfunded` → "goal funding comes first"; `insufficient_inputs` → "loan details need verifying"; default → "no safe surplus after reserves".
  - Keep the legacy fallback when `per_loan` entries have no `strategy` key (old saved states): the current behaviour.
- `loans/SKILL.md`:
  - Add the facts `prepayment_schedule`, `strategy`, `reason`.
  - Update the rules to mirror the three comment branches above.
  - State that `emi_topup` is always "Nil" now.
  - Never claim a guaranteed return.

### Step 11 — Docs (bible sync, required by CLAUDE.md)
- `PROJECT_OVERVIEW.md` §5.3:
  - Replace the "Prepayment loop" paragraph: single pass, and why.
  - Update the `plan_prepayments` and `choose_optimal_strategy` node rows.
  - Add a short "Loan prepayment engine" subsection: module path, spec reference, inputs, output keys, the `loan_prepayment_engine` state key.
- §summary shape: add `loan_prepayment_preview`.
- §9 file inventory: add `Financial_Planning/Loan_Prepayment/`.
- Known-issues list: K1 and K3.
- `AGENTS.md` Known doc drift: no new item needed if the overview is updated. Otherwise add one line.

---

## Contract / interface changes
- **Workflow nodes/edges:** none. Router behaviour changes (single pass).
- **State:** new `loan_prepayment_engine: dict`.
  - `liability_allocation[i]` gets an extra `engine` key.
  - `per_loan[]` gets `strategy`, `treatment`, `revised_emi`, `prepayment_schedule`, `future_prepayments_total`, `status`, `reason`.
  - `loan_score` scale is now 0–100.
- **Engine output (`engine` / `loan_prepayment_engine`):**
```
{
 ranking: [type…],
 affordability: {emi_ratio, status, e_score, s_score, notes},
 per_loan: [{
   type, status: 'ok'|'provisional', missing_inputs: [...],
   priority: {score, components:{C,E,K,T,S}, explanation},
   rate_vs_return: {loan_rate, comparable_return, return_source, D, band, status},
   strategy: 'no_extra_payment'|'immediate'|'deferred'|'recurring'|'hybrid',
   treatment: 'reduce_tenure'|'reduce_emi'|None, treatment_unverified: bool,
   reason: str,
   schedule: [{date, month, amount, treatment, reason}],
   outcome: {principal_before, principal_after_payments, emi_before, revised_emi,
             baseline_close_date, new_close_date, baseline_months, new_months,
             baseline_interest, scenario_interest, interest_saved},
   liquidity: [{date, eligible_assets, emergency_reserve, additional_reserve,
                near_term_reserve, safe_capacity, payment, residual_liquidity}],
   comparison: {economic_benefit, pv_interest_avoided, pv_growth_forgone,
                alternatives: [top 5 + baseline]},
   high_stress: {target_emi, target_prepayment, emi_ratio_before, emi_ratio_after} | None
 }],
 freed_timeline: {year: monthly_amount},
 totals: {allocated_lump_sum, allocated_monthly_surplus, total_interest_saved, total_economic_benefit},
 goals: {before: [...], after: [...]}  # filled by choose_optimal_strategy
 goal_safeguard_rejection: {...} | None,
 review: {frequency, next_review_date, triggers, stop_rule},
 audit: {assumptions, data_sources, missing_inputs, limitations, advisor_approval_status}
}
```
- **API:** `POST /financial-plan/run` response `summary` gets `loan_prepayment_preview`. `workflow_state` carries the new keys. Nothing is removed.
- **Deck:** `LoanRow.prepayment_schedule` (optional).
- **Env vars:** none.

## Env / ports touched
None. No LLM calls in the engine. The code runs in the :8001 process; :8001 must be restarted to pick it up.

## Acceptance criteria & how to verify
1. `pytest Financial_Planning/tests -q` is all green: the existing 77 plus the new ones.
2. **Spec §12 worked example** (unit test):
   - P = ₹20,00,000, 10%, 120 months → EMI = 26,430 ± 1.
   - Eligible ₹8,00,000, essential ₹80,000/month, existing emergency fund 0 → required reserve ₹4,80,000.
   - Near-term goal gap ₹1,20,000 → safe capacity = ₹2,00,000.
   - Immediate candidates = `[50,000, 1,00,000, 1,50,000, 2,00,000]`.
3. **Deferred example (§12).** Liquid pool covers only the reserves; monthly_net = ₹50,000 → the earliest feasible deferred payment is in month 4 or later, never month 0, and reserves are never breached at any payment date.
4. **Safeguards** (unit tests):
   - Income 0 → `distressed`, no payment.
   - EMI ratio 0.55 → no hybrid/recurring. The only payment allowed is `reduce_emi` with `emi_ratio_after ≤ 0.50` (or less than before when capacity is short).
   - Loan rate 7% vs return 10% → `no_extra_payment` with `no_positive_economic_benefit` or `investment_return_exceeds_loan_rate`.
   - Missing rate → `provisional`, no payment, listed in `missing_inputs`.
   - Penalty 6 months → no payment before month 6.
5. **Invariants** (property-style test over ~50 random loans/households, seeded):
   - `residual_liquidity ≥ additional_reserve + near_term_reserve` at every payment.
   - Σ payments ≤ Σ safe capacity used.
   - The chosen strategy's `economic_benefit` ≥ every alternative's, except within the similar-band tie-break or the high-stress exception.
   - `interest_saved ≥ 0`.
   - `new_close_date ≤ baseline_close_date`.
   - No payment after closure.
6. **Integration** (`test_prepayment_workflow_integration.py`):
   - Use the fixture-style payload from existing tests, with 2 loans.
   - Monkeypatch `risk_appetite_assessment` / `goal_prioritization` LLM nodes to deterministic stubs. Copy the pattern from existing tests where one exists; otherwise patch `Financial_Planning.Nodes.agentic_nodes` functions to return the sorted goals unchanged.
   - Assert: `plan_prepayments` runs exactly once (`loan_prepayed_times == 1`), `optimal_loan_allocation['engine']` exists, and `summarize_plan_state(...)['loan_prepayment_preview']` is not None.
7. **Manual check:**
   - Restart :8001 (`python backend-airtable/main.py`). Then `curl :8001/health`.
   - In the UI, press **Make plan** for a client with loans. Network shows `POST /api/financial-plan/run 200`, and the "Loan prepayment" section renders.
   - Then `POST /api/financial-plan/ppt` returns 200. Loan slides show `prepayment_schedule` and a sensible comment.
8. **Runtime:** the engine takes < 3 s for 3 loans. Time `run_prepayment_engine` in a test with a generous bound (10 s) and print the duration.

## Tests
- **Create** `Financial_Planning/tests/test_loan_prepayment_engine.py` with the cases in acceptance criteria 2–5:
  - EMI and balance formulas, including the zero-rate case (spec §9)
  - every priority-band edge: exactly 6%, 8%, 10%, 12%; EMI ratio exactly 30% and 50%
  - D at exactly ±1pp
  - candidate dedup and lender-minimum filter
  - both treatments
- **Create** `Financial_Planning/tests/test_prepayment_workflow_integration.py` (criterion 6).
- **Run** `npm test` (the TS type change must compile; if `vitest` covers FinancialPlanPanel, it must stay green) and `pytest Financial_Planning/tests backend-airtable/tests -q`.

## Risks & rollback
- **Rollback copy first.** Before editing, copy the edited Python/TS files to `.pre_0011_backup/` (same convention as plan 0010). To roll back, restore those files and delete `Financial_Planning/Loan_Prepayment/`.
- **Risk: clients' deck loan figures change** (B4, B5, B10). This is intended. Mention it in the execution notes with before/after numbers for 2 real clients.
- **Risk: performance** from the deferred search. Mitigation: `DETAIL_WINDOW_MONTHS`, and `amortise` must be an O(n) loop with no pandas.
- **Risk: the second `plan_goals` run** uses `used_monthly_surplus` / `used_liquid_surplus`. If the engine earmarks the monthly savings it lowers goal SIP capacity, and the B7 check catches any harm. Verify with the integration test.
- **Risk: KeyError on old saved states** in the deck adapter. Mitigation: the legacy fallback in Step 10.

## Out of scope
- Changing `calculate_age`'s surplus formula (K3 / Q1).
- `add_goals` loan-closure goal sizing (K1).
- New Airtable fields or `backend-airtable/main.py` mapping changes.
- Tax, fixed/floating rates, client preference, and prepayment penalties as costs (spec "Excluded").
- Re-enabling `check_and_allocate_emergency_fund`.
- Chat agent wiring.
- Any LLM in the engine.

## Docs to update
`PROJECT_OVERVIEW.md` §5.3 (prepayment loop text, node rows, new engine subsection), the summary-shape paragraph, §9 file inventory, and known issues (K1, K3). See Step 11.

## Open questions (defaults chosen; executor proceeds with defaults unless the user overrides)
- **Q1 (important):** Should `monthly_surplus` subtract EMIs globally, across all goals? **Default: no.** Only the engine deducts EMIs (B4). A global fix is a separate plan, because it changes every goal SIP.
- **Q2:** Emergency reserve = 6 × essential expenses only, as the spec says, **or** 6 × (essential + EMIs)? **Default: spec (expenses only).**
- **Q3:** Should freed EMIs go to goals first (spec §14), or keep cascading into the next loan as today? **Default: spec (goals first, B6).**
- **Q4:** Default comparable return when no asset rate exists: 8%? **Default: 8%.**

## Execution notes

Executed 2026-11-15 by Fable 5.2 with the defaults for Q1–Q4 (EMIs deducted only inside the engine; reserve = 6 × essential expenses; freed EMIs go to goals first; default return 8%). Steps 1–11 are done. Rollback copy: `.pre_0011_backup/` (same relative paths; to roll back, restore those files and delete `Financial_Planning/Loan_Prepayment/`, the two new pytest files and `components/__tests__/FinancialPlanPanel.loanPrepayment.test.tsx`).

### What was implemented
- **Created** `Financial_Planning/Loan_Prepayment/{__init__,config,engine}.py`, `Financial_Planning/tests/test_loan_prepayment_engine.py` (73 tests), `Financial_Planning/tests/test_prepayment_workflow_integration.py` (17 tests), `components/__tests__/FinancialPlanPanel.loanPrepayment.test.tsx` (3 tests, not in the plan — added to cover the new UI section because criterion 7 is manual).
- **Edited** `Nodes/allocations_nodes.py` (`_score_loan` and the old waterfall deleted; `plan_prepayments` is the thin adapter; `choose_optimal_strategy` rewritten), `Nodes/basic_calculations_nodes.py` (`check_for_pre_payment` single pass), `Models/client_data_state.py`, `Workflow/workflow.py` (docstring only), `backend/financial_plan_runner.py` (`loan_prepayment_preview`), `components/FinancialPlanPanel.tsx`, `PPTX_Migration/adapter.py`, `PPTX_Migration/schema.py`, `commentary/skills/loans/SKILL.md`, `PROJECT_OVERVIEW.md`. `AGENTS.md` was not changed (the overview is updated, so no new drift item).

### Deviations from the plan (reality differed, or a rule needed tightening)
1. **Loan-closure goals are recognised by name as well as `goal_type`.** `goal_type` is set by `add_goals` but is dropped by the `PrioritizedGoals` schema and by `plan_goals`, so it never reaches `goal_funding[*].goals`. `engine.is_loan_closure_goal` checks `goal_type == 'loan_closure'` **or** a goal name starting with "Loan Closure". Used for reserves, the K2 guard and the B7 goals-harmed check.
2. **`allocated_lump_sum` is in today's rupees.** Step 4.8 says "Σ payments drawn from the pool". A pool-funded payment in month 60 is larger than the slice of today's pool it uses (the pool grows meanwhile), and `plan_goals` subtracts `used_liquid_surplus` from today's `liquid_pool`. The engine therefore discounts each pool draw back at the pool's growth rate (capped at the opening pool). The nominal sum is kept as `totals.allocated_lump_sum_nominal`.
3. **Safe capacity also protects later committed payments.** Loans share one cash projection. Without an extra rule, a lower-ranked loan paying in month 5 could drain the money a higher-ranked loan's chosen month-30 payment relies on. `CashProjection.safe_capacity(m)` is the plan's formula, further capped so no already-committed later payment falls below its reserves.
4. **`optimization_score` and `selected_scenario_index` were added to `ClientState`.** LangGraph drops keys that are not in the state schema, so these two (returned by the old code too) never reached the final state. They do now.
5. **Guard / error exits now always increment `loan_prepayed_times`.** The single-pass router needs it; the old guard exit left it at 0. With the guard active the node returns the full engine output (`EMI_allocated: True`, nothing used) as Step 5 asks.
6. **Extra reasons.** `no_safe_capacity` (no trial passed the floors), `no_material_economic_benefit` (best benefit is within the "similar" tolerance of zero, so the no-payment baseline wins the liquidity tie-break), `lender_rules_block_prepayment` (`max_prepayments_per_year == 0`). The deck `reason_text` map got `no_material_economic_benefit` → "the saving is too small to justify using liquid funds" and `investment_return_exceeds_loan_rate` → same text as `no_positive_economic_benefit`.
7. **High-stress rule made precise.** The targeted prepayment is rounded **up** to ₹1,000 when capacity allows (rounding down would leave the ratio just above 50%). Among high-stress trials the engine picks the **earliest** payment that reaches 50%, else the lowest reachable ratio (a first version picked a pointless tiny payment near the end of the loan). Reason is always `cash_flow_improvement`.
8. **Month convention.** Month 0 = today with no EMI; the first EMI is month 1; a month-0 payment is dated today (not the first of the month). A recurring trial that ends up with one payment is labelled `deferred`; a hybrid trial needs a month-0 payment and at least one later one.
9. **`json_safe` does not exist** in `financial_plan_runner.py`; the preview is passed through `json.loads(json.dumps(..., default=str))` like `json_safe_workflow_state`. When the schedule was rejected by the goal safeguard, the preview rows show `no_extra_payment` (with `rejected_strategy`) so the UI does not present a rejected schedule as the recommendation.
10. **Engine output has a few extra keys:** `liquidity_today`, `recommended_strategy`, per-loan `freed_by_year`, `earliest_permitted_month`, `outcome.total_prepaid`, schedule `principal_before/after`, and two extra limitation strings.
11. **Deck template.** `prepayment_schedule` is on `LoanRow` and inside every loan comment, but the PPTX template has no `{{loan_N_prepayment_schedule}}` token (template files were not in scope), so the slides show it only through the comment.
12. **Before/after on real clients was not possible** (no servers / Airtable in this run); two synthetic clients are used below.

### Things found on the way (not changed)
- **K2 guard is stricter than its name.** It tests `corpus_gap or corpus_needed`, so a post-retirement goal that is fully funded (`corpus_gap == 0`, `corpus_needed > 0`) still blocks all prepayment. Kept verbatim as the plan says; worth a follow-up.
- **Mutual funds carry a hard-coded 12% expected return** in the Airtable mapper. For MF-heavy clients the comparable return is ~12%, so loans below ~11% get `investment_return_exceeds_loan_rate`. This is the spec's rule working as written, but it makes "no prepayment" the common answer for such clients. Decide whether 12% is the approved risk-adjusted assumption (spec §7).
- **`invest_monthly_surplus` returns the whole state**, which re-appends the reducer lists; the final state shows `liability_allocation` / `goal_funding` doubled. Pre-existing; index `[0]` is still the baseline. Added to the overview's known issues.
- **Tie-break effect.** "Similar benefit → prefer liquidity" often turns an immediate payment into one a month or two later, or a 75% payment instead of 100%, when the benefit differs by less than max(₹5,000, 2%). Tune `SIMILAR_ABS` / `SIMILAR_REL` in `config.py` if this is too cautious.
- Per-loan `liquidity[]` rows are recorded when that loan is evaluated; a lower-ranked loan's payment in the same month is not reflected in a higher-ranked loan's `residual_liquidity` (reserves are still protected by deviation 3).

### Verification
- **pytest (repo `.venv`, Python 3.13.3):** `Financial_Planning/tests backend-airtable/tests` → **178 passed** (88 before + 90 new). With `backend/tests` as well: 195 passed.
- **pytest (the Python 3.13 on PATH):** that interpreter has a broken LangGraph install (`cannot import name 'InjectedState' from 'langgraph.prebuilt'`). Before this plan it gave 1 collection error (`test_date_tools.py`) and, with that file ignored, 85 passed / 1 failed (`test_deck_commentary_rewrite.py::test_unavailable_agent_falls_back`). After: the same collection error and the same single failure, 158 passed, 1 skipped (the workflow integration module skips itself when LangGraph cannot be imported). No new failures.
- **`npm test`:** 127 passed, 5 failed. All 5 failures are in `lib/__tests__/educationTargetYear.test.ts` (education target-year parity). That test imports only `lib/` code, which this plan did not touch, so the failures are independent of it. All `FinancialPlanPanel` tests pass, including the 3 new ones.
- **`npx tsc --noEmit`:** 9 errors, all in existing test files (`FinancialPlanPanel.goalAllocation/makePlan/ssyFunding.test.tsx`, `lib/__tests__/educationTargetYear.test.ts`, `lib/__tests__/planInputValidation.test.ts`). None in `FinancialPlanPanel.tsx` or the new test.
- **Acceptance criteria:** 1 ✔ (venv), 2 ✔ `test_spec_section_12_worked_example`, 3 ✔ `test_deferred_payment_waits_for_projected_savings`, 4 ✔ (safeguard tests), 5 ✔ `test_invariants_over_random_households` (50 seeded households), 6 ✔ `test_workflow_runs_engine_once_and_exposes_preview`, 8 ✔ — **7 (restart :8001, Make plan in the UI, PPT download) was not run and is left for the user.**
- **Runtime:** `run_prepayment_engine` takes about 0.16–0.21 s for 3 loans (bound 3 s); the `plan_prepayments` node took 0.14 s in the 2-loan workflow run.

### Before / after (synthetic 2-loan clients, same post-`plan_goals` state fed to the old node from `.pre_0011_backup` and to the new one)
Both clients: income ₹3,00,000, essential expenses ₹80,000, Home loan ₹30 L @ 9% (EMI ₹38,000) and Personal loan ₹4 L @ 14% (EMI ₹14,000), one ₹8 L car goal in 2030. EMI ratio 17.3% (normal). Post-goal monthly surplus ₹1,86,961 (EMIs not deducted).

**Client A — FD ₹25 L @ 7%, emergency fund ₹4.8 L in place** (post-goal liquid pool ₹23,55,368; safe capacity today ₹23,55,368)

| | Old logic | New engine |
|---|---|---|
| Liquid pool used | ₹23,55,368 | ₹23,55,368 (today's rupees) |
| Monthly surplus earmarked | ₹1,75,651 (includes money that pays the EMIs) | ₹1,34,961 (= surplus − ₹52,000 EMIs) |
| Home loan | score 4.4; lump ₹19,55,368 + ~₹45,614/month; 120 → 13 months; interest saved ₹15,23,636 | score 55; hybrid, reduce tenure: ₹16,81,000 now + 9 later payments (₹10,24,815); 121 → 9 months; interest saved ₹15,12,718 |
| Personal loan | score 4.55; lump ₹4,00,000 (closed today); interest saved ₹89,391 | score 57; one deferred payment of ₹3,81,224; 35 → 2 months; interest saved ₹80,170 |
| Goals after prepayment | — | not harmed (`selected_scenario_index = 0`) |

**Client B — mutual funds ₹15 L @ 12% expected, no emergency fund** (post-goal liquid pool ₹13,55,368; reserve shortfall ₹4,80,000; safe capacity today ₹8,75,368)

| | Old logic | New engine |
|---|---|---|
| Liquid pool used | ₹13,55,368 (all of it, no reserve) | ₹2,97,558 |
| Monthly surplus earmarked | ₹1,86,961 | ₹0 |
| Home loan | lump ₹9,55,368 + ~₹82,279/month; 120 → 18 months; interest saved ₹14,68,780 | no extra payment (`investment_return_exceeds_loan_rate`: 9% loan vs 12% comparable return) |
| Personal loan | lump ₹4,00,000 (closed today); interest saved ₹89,391 | one deferred payment of ₹3,22,212; 35 → 8 months; interest saved ₹55,182 |

Baseline tenure differs by a month (120 → 121, 34 → 35) because the baseline is now an exact month-by-month amortisation with a partial final instalment (B10).

### Left for the user
1. Restart the :8001 process so it loads the new code, then run acceptance criterion 7 (Make plan for a client with loans; check the "Loan prepayment" section; download the PPT and read the loan slides).
2. Compare 2 real clients' deck loan figures before/after (Risks section) — figures will change by design (B4, B5, B10).
3. Decide on the follow-ups above: K2 guard strictness, the 12% MF return assumption, a `{{loan_N_prepayment_schedule}}` template token, and the tie-break tolerances.
4. The PATH Python's LangGraph install is broken independently of this plan; run pytest from `.venv`.

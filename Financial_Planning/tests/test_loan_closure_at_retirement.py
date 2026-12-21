"""Plan 0013: a loan still running at retirement is a goal for the balance LEFT then
(not today's outstanding amount), paid off from that goal at retirement.

The reference case is a made-up household: home loan ₹1.40 Cr at 7.5%,
EMI ₹1.4 L, age 42, retiring at 55. The loan has about 157 months left, so after the
156 EMIs paid from salary until retirement only about ₹1.98 L is owed.
"""

import sys
from datetime import date
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "backend"))

from Financial_Planning.Nodes.goal_consolidation_nodes import _balance_after, add_goals  # noqa: E402
from Financial_Planning.PPTX_Migration import adapter  # noqa: E402
from Financial_Planning.PPTX_Migration.schema import LoanRow  # noqa: E402

HOME_LOAN = {"type": "Home loan", "outstanding_balance": 14_000_000, "interest_rate": 0.075,
             "emi_amount": 140_000}


def state_with(liabilities, age=42, retire=55):
    return {
        "financial_goals": [], "children_education_planning": [], "retirement_goal": [],
        "client_data": {
            "client_data": {"client_age": age, "retirement_age": retire, "monthly_salary": 450_000},
            "liabilities": liabilities,
        },
    }


def closure_goals(out):
    return [g for g in out["goals"] if g.get("goal_type") == "loan_closure"]


# ------------------------------------------------------------- the maths

def simulate(P, r, emi, months):
    for _ in range(months):
        P = P * (1 + r) - emi
    return max(0.0, P)


@pytest.mark.parametrize("months", [0, 1, 60, 156])
def test_balance_after_matches_month_by_month(months):
    r = 0.075 / 12
    assert _balance_after(14_000_000, r, 140_000, months) == pytest.approx(
        simulate(14_000_000, r, 140_000, months), rel=1e-9, abs=1e-6)


def test_balance_after_zero_rate_and_never_negative():
    assert _balance_after(1_000_000, 0.0, 10_000, 30) == 700_000
    assert _balance_after(1_000_000, 0.0, 10_000, 200) == 0.0
    assert _balance_after(100_000, 0.01, 50_000, 10) == 0.0


# ----------------------------------------------------------- add_goals

def test_goal_is_the_balance_left_at_retirement_not_todays_outstanding():
    out = add_goals(state_with([HOME_LOAN]))
    [goal] = closure_goals(out)
    expected = simulate(14_000_000, 0.075 / 12, 140_000, 156)
    assert expected == pytest.approx(197_665, abs=5)
    for key in ("corpus_needed", "corpus_gap", "target_corpus", "capital_required_at_target_year"):
        assert goal[key] == pytest.approx(expected, abs=0.01)
    assert goal["goal_name"] == "Loan Closure: Home loan"
    assert goal["target_year"] == date.today().year + 13

    [closure] = out["loan_closure_at_retirement"]
    assert closure["loan_index"] == 0 and closure["loan_type"] == "Home loan"
    assert closure["outstanding_today"] == 14_000_000
    assert closure["balance_at_retirement"] == goal["corpus_needed"]
    assert closure["payoff_year"] == goal["target_year"]
    assert 1.0 < closure["emis_left"] < 2.0                          # about 1.4 EMIs were left
    assert 0 < closure["interest_saved"] < 140_000 * 2 - closure["balance_at_retirement"]
    assert closure is goal["loan_closure"]


def test_loan_paid_off_before_retirement_is_not_a_goal():
    short = dict(HOME_LOAN, outstanding_balance=1_000_000)          # closes in about 7 months
    out = add_goals(state_with([short]))
    assert closure_goals(out) == [] and out["loan_closure_at_retirement"] == []


def test_loan_ending_later_in_the_retirement_year_is_caught():
    """The old check compared calendar years, so a loan ending a few months after the
    retirement date, but in the same year, slipped through when the review month was early."""
    r = 0.075 / 12
    months = 13 * 12 + 5                                             # ends 5 months after retiring
    emi = 50_000
    principal = emi * (1 - (1 + r) ** -months) / r
    out = add_goals(state_with([{"type": "Car loan", "outstanding_balance": principal,
                                 "interest_rate": 0.075, "emi_amount": emi}]))
    [goal] = closure_goals(out)
    assert goal["corpus_needed"] == pytest.approx(simulate(principal, r, emi, 156), abs=0.01)
    assert 4 * emi < goal["corpus_needed"] < 5 * emi


def test_loans_that_never_close_or_have_no_emi_are_skipped():
    out = add_goals(state_with([
        {"type": "Gold loan", "outstanding_balance": 500_000, "interest_rate": 0.1, "emi_amount": 0},
        {"type": "Bad loan", "outstanding_balance": 10_000_000, "interest_rate": 0.12, "emi_amount": 50_000},
    ]))
    assert closure_goals(out) == [] and out["loan_closure_at_retirement"] == []


# ---------------------------------------------------------------- deck

def deck_state(strategy="no_extra_payment", schedule=None, reason="no_positive_economic_benefit"):
    out = add_goals(state_with([HOME_LOAN]))
    return {
        "liabilities": [HOME_LOAN],
        "optimal_goal_allocation": {"goals": [
            {**goal, "corpus_gap": 0} for goal in closure_goals(out)
        ]},
        "loan_closure_at_retirement": out["loan_closure_at_retirement"],
        "optimal_loan_allocation": {"per_loan": [{
            "type": "Home loan", "strategy": strategy, "reason": reason, "treatment": "reduce_tenure",
            "baseline_months": 158, "accelerated_months": 158,
            "baseline_close_date": "2040-01-17", "accelerated_close_date": "2040-01-17",
            "lump_sum_applied": sum(p["amount"] for p in schedule or []), "interest_saved": 0,
            "prepayment_schedule": schedule or [],
        }]},
    }, out


def test_loan_slide_shows_the_payoff_at_retirement():
    fs, out = deck_state()
    [row] = adapter._loans(fs, date.today())
    LoanRow(**row)                                                   # still a valid slide row
    closure = out["loan_closure_at_retirement"][0]
    retire = str(closure["payoff_year"])
    assert row["closing_year"] == "2040"                             # on the current EMI
    assert row["new_closing_year"] == retire
    assert row["prepay_amount"].startswith("₹1,97,6") and row["prepay_amount"].endswith(retire)
    assert row["interest_saved"] != "Nil"
    assert row["years_saved"] == "1 month"
    assert row["comment"].startswith("No prepayment is recommended now (investments are expected to earn more")
    assert "₹2.0 L still owed in" in row["comment"]
    assert "paid off from the loan-closure fund, so no EMI runs into retirement" in row["comment"]


def test_engine_prepayment_keeps_its_numbers_and_mentions_the_fund():
    schedule = [{"month": 0, "date": "2026-12-17", "amount": 500_000}]
    fs, _ = deck_state(strategy="immediate_lump_sum", schedule=schedule, reason=None)
    [row] = adapter._loans(fs, date.today())
    assert row["prepay_amount"] == "₹5,00,000"
    assert row["comment"].endswith("Any balance left at retirement is paid off from the loan-closure fund.")


def test_loan_without_closure_is_unchanged():
    fs, _ = deck_state()
    fs["loan_closure_at_retirement"] = []
    [row] = adapter._loans(fs, date.today())
    assert row["prepay_amount"] == "Nil" and row["new_closing_year"] == "2040"
    assert "loan-closure fund" not in row["comment"]


def test_goal_slide_says_what_the_goal_pays_off():
    fs = {"client_data": {"client_data": {}, "financial_goals": []},
          "optimal_goal_allocation": {"goals": [{
              "goal_name": "Loan Closure: Home loan", "target_year": 2039, "target_corpus": 197_665,
              "corpus_gap": 0, "funded_from": []}]}}
    [goal] = adapter._misc_goals(fs, date(2026, 12, 17))["goals"]
    assert goal["comment"] == ("Pays off the ₹2.0 L still owed on the home loan when you retire in 2039, "
                               "so no EMI runs into retirement.")


# ------------------------------------------------------------ UI summary

def test_summary_loan_row_carries_the_retirement_payoff():
    from financial_plan_runner import _build_loan_prepayment_preview

    fs, out = deck_state()
    fs["loan_prepayment_engine"] = {"per_loan": [{"type": "Home loan", "strategy": "no_extra_payment",
                                                  "schedule": [], "outcome": {}}]}
    [row] = _build_loan_prepayment_preview(fs)["recommended_strategy_by_loan"]
    closure = out["loan_closure_at_retirement"][0]
    assert row["closure_at_retirement"] == {"date": closure["payoff_date"],
                                            "amount": closure["balance_at_retirement"],
                                            "interest_saved": closure["interest_saved"]}

    fs["loan_closure_at_retirement"] = []
    [row] = _build_loan_prepayment_preview(fs)["recommended_strategy_by_loan"]
    assert row["closure_at_retirement"] is None


@pytest.mark.parametrize("gap", [1, 197665])
def test_unfunded_payoff_cannot_shorten_loan_or_claim_savings(gap):
    from financial_plan_runner import _build_loan_prepayment_preview

    fs, _ = deck_state()
    fs["optimal_goal_allocation"]["goals"][0]["corpus_gap"] = gap
    fs["loan_prepayment_engine"] = {"per_loan": [{"type": "Home loan", "outcome": {}}]}
    [slide] = adapter._loans(fs, date.today())
    assert slide["new_closing_year"] == slide["closing_year"]
    assert slide["interest_saved"] == slide["prepay_amount"] == "Nil"
    assert "continued EMIs" in slide["comment"]
    [goal] = adapter._misc_goals(fs, date.today())["goals"]
    assert goal["redirect_to"] == "Funding shortfall"
    assert "EMIs may continue" in goal["comment"]
    [row] = _build_loan_prepayment_preview(fs)["recommended_strategy_by_loan"]
    assert row["closure_at_retirement"] is None


def test_early_payoff_releases_budget_only_in_prepayment_scenario():
    from Financial_Planning.Nodes.allocations_nodes import plan_goals
    from financial_plan_runner import summarize_plan_state

    state = state_with([HOME_LOAN])
    goals = closure_goals(add_goals(state))
    state.update(sorted_goals=goals, EMI_allocated=False, loans_exist=True,
                 monthly_surplus=5000, liquid_pool=0, freed_timeline=[])
    baseline = plan_goals(state)["goal_funding"][0]
    assert baseline["goals"][0]["funded_from"]
    plan = {"prepayment_schedule": [{"month": 1, "amount": 500000}]}
    state.update(EMI_allocated=True, used_monthly_surplus=[0], used_liquid_surplus=[0],
                 liability_allocation=[{"per_loan": [plan]}])
    scenario = plan_goals(state)["goal_funding"][0]
    assert not scenario["goals"]
    assert scenario["ending_monthly_surplus"] == 5000
    assert goals[0]["target_corpus"] == baseline["goals"][0]["target_corpus"]
    state.update(loan_closure_at_retirement=[], optimal_goal_allocation=scenario)
    assert summarize_plan_state(state)["sorted_goals_preview"] == []


def test_partial_prepayment_reprices_remaining_goal():
    from Financial_Planning.Nodes.allocations_nodes import _reconcile_closures

    goals = closure_goals(add_goals(state_with([HOME_LOAN])))
    [goal] = _reconcile_closures(goals, [{"prepayment_schedule": [
        {"month": 156, "amount": 50000}]}], 156)
    expected = simulate(14000000, .075 / 12, 140000, 156) - 50000
    assert goal["target_corpus"] == pytest.approx(expected, abs=.01)
    assert goal["corpus_needed"] == goal["loan_closure"]["balance_at_retirement"]

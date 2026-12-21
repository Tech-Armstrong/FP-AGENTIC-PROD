"""Regression tests for the read-only monthly cash-flow warning."""

from copy import deepcopy
from datetime import date
from pathlib import Path
import sys

BACKEND = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(BACKEND), str(BACKEND.parent)]

from financial_plan_runner import summarize_plan_state


def plan(surplus=0, cash=0):
    return {
        "client_data": {
            "client_data": {"client_age": 58, "retirement_age": 60},
            "liabilities": [],
        },
        "monthly_surplus": surplus,
        "liquid_pool": cash,
        "optimal_goal_allocation": {"goals": []},
    }


def warning(state):
    before = deepcopy(state)
    result = summarize_plan_state(state)["cashflow_warning"]
    assert state == before
    return result


def test_emi_release_stops_deficit_after_six_months():
    state = plan(-2000, 15000)
    state["client_data"]["liabilities"] = [
        dict(outstanding_balance=30000, emi_amount=5000, interest_rate=0)
    ]
    assert warning(state) == {
        "deficit_months": 6, "first_deficit_month": 1, "peak_monthly_deficit": 2000,
        "first_cash_shortfall_month": None, "peak_cash_shortfall": 0,
    }
    state["liquid_pool"] = 2000
    assert warning(state)["first_cash_shortfall_month"] == 2
    assert warning(state)["peak_cash_shortfall"] == 10000


def test_cash_stress_counts_prepayment_once_without_recurring_deficit():
    state = plan(1000, 10000)
    state["client_data"]["liabilities"] = [
        dict(outstanding_balance=50000, emi_amount=2000, interest_rate=0)
    ]
    state["optimal_loan_allocation"] = dict(
        allocated_lump_sum=10000,
        per_loan=[dict(prepayment_schedule=[dict(month=2, amount=13000)])],
    )
    result = warning(state)
    assert result["deficit_months"] == 0
    assert result["first_cash_shortfall_month"] == 2
    assert result["peak_cash_shortfall"] == 1000


def test_lump_sum_and_future_sip_use_correct_dates():
    state = plan(1000, 4000)
    year = date.today().year
    state["optimal_goal_allocation"]["goals"] = [
        dict(goal_name="Car", funded_from=[
            dict(type="lumpsum_from_liquid", principal_used_today=4000),
            dict(type="freed_sip", monthly=3000, from_year=year+1, to_year=year+2),
        ])
    ]
    result = warning(state)
    assert result["first_deficit_month"] == 13
    assert result["deficit_months"] == 12
    assert result["first_cash_shortfall_month"] == 19
    assert result["peak_cash_shortfall"] == 12000


def test_balanced_positive_and_missing_snapshots_are_quiet():
    for state in [plan(), plan(1000), {}]:
        assert warning(state) is None

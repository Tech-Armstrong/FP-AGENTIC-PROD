"""Plan 0014: SIPs already running build the retirement corpus, and savings that pay a
monthly deficit are kept out of goals and prepayments."""

import copy
from datetime import date

import pytest

from Financial_Planning.Nodes.allocations_nodes import _available_releases, _deficit_reserve
from Financial_Planning.PPTX_Migration import adapter
from Financial_Planning.Utilities.utility_functions import fv_sip
from test_goal_order_hitl import wf  # noqa: F401  (runs the real goal ordering, LLM stubbed)
from test_prepayment_workflow_integration import summarize_plan_state, two_loan_client

YEAR = date.today().year


def household(salary=200000, sip=0, loans=False, fd=2500000, holdings=500000):
    c = two_loan_client()
    c["client_data"]["desired_monthly_annuity"] = 50000
    inv = c["investment_details"]
    inv["financial_summary"][0]["monthly_salary"] = salary
    inv["mutual_funds"] = [dict(current_value=holdings, expected_annual_return=0.12, sip_amount=sip)]
    inv["fixed_deposits"][0]["principal_amount"] = fd
    if not loans:
        c["liabilities"] = []
    return c


def run(module, client):
    state = module.run_financial_plan_workflow(copy.deepcopy(client))
    return state, summarize_plan_state(state)


def retirement(state):
    return next(g for g in state["optimal_goal_allocation"]["goals"] if g["goal_name"] == "Retirement")


def lumpsums(state):
    return sum(s.get("principal_used_today", 0) for g in state["optimal_goal_allocation"]["goals"]
               for s in g["funded_from"])


def test_existing_sip_counts_once_in_need_corpus_annuity_and_summary(wf):
    without, _ = run(wf, household())
    state, summary = run(wf, household(sip=20000))
    years = state["required_retirement_corpus"]["client_info"]["years_to_retirement"]
    value = fv_sip(20000, 0.12, years * 12)

    assert state["monthly_surplus"] == without["monthly_surplus"] - 20000
    assert retirement(state)["corpus_needed"] == pytest.approx(max(0, retirement(without)["corpus_needed"] - value), abs=1)
    wealth = state["wealth_at_retirement"]
    assert wealth["breakdown"]["existing_sips"]["future_value"] == pytest.approx(value, abs=1)
    assert wealth["total_corpus"] == pytest.approx(
        sum(b["future_value"] for b in wealth["breakdown"].values()), abs=1)
    assert state["retirement_annuity"]["corpus_base"] == pytest.approx(wealth["total_corpus"], abs=1)

    preview = next(g for g in summary["goal_allocation_preview"] if g["goal_name"] == "Retirement")
    rows = [r for r in preview["funded_from_preview"] if r["type"] == "Existing SIPs"]
    assert [r["fv"] for r in rows] == [pytest.approx(value, abs=1)]
    deck = adapter._retirement(state, date.today())
    assert "Existing mutual funds and SIPs" in [r["label"] for r in deck["corpus_now"]]


def test_large_existing_sip_becomes_surplus_not_negative_need(wf):
    state, _ = run(wf, household(salary=300000, sip=100000))
    goal = state["retirement_goal"][0]
    assert goal["corpus_needed"] == goal["corpus_gap"] == 0
    assert goal["surplus"] > 0


def test_reserve_shrinks_when_an_emi_ends():
    _, absorbed = _available_releases({YEAR + 2: 2000, YEAR + 4: 5000}, -3000, YEAR, YEAR + 10)
    assert _deficit_reserve(-3000, absorbed, YEAR, YEAR + 10) == 12 * (2 * 3000 + 2 * 1000)
    assert _deficit_reserve(5000, {}, YEAR, YEAR + 10) == 0
    assert _deficit_reserve(-3000, {}, YEAR, YEAR) == 0


@pytest.mark.parametrize("loans", [False, True])
def test_savings_short_of_the_deficit_fund_no_goal_or_prepayment(wf, loans):
    state, summary = run(wf, household(salary=80000, loans=loans, holdings=0))
    allocation = state["optimal_goal_allocation"]
    if loans:
        assert state["optimal_loan_allocation"]["allocated_lump_sum"] == 0
        assert allocation["deficit_reserve"] == 2500000 < allocation["deficit_reserve_needed"]
        assert summary["cashflow_warning"]["first_cash_shortfall_month"] > 12
    assert allocation["deficit_reserve"] == min(2500000, allocation["deficit_reserve_needed"])
    assert allocation["ending_liquid_pool"] == 2500000 - allocation["deficit_reserve"] - lumpsums(state)
    assert summary["deficit_reserve"] == {"reserved": allocation["deficit_reserve"],
                                          "needed": allocation["deficit_reserve_needed"]}


def test_only_savings_beyond_the_reserve_are_used_and_cash_never_runs_out(wf):
    state, summary = run(wf, household(salary=100000, loans=True, fd=20000000, holdings=0))
    allocation = state["optimal_goal_allocation"]
    assert allocation["deficit_reserve"] == allocation["deficit_reserve_needed"] > 0
    prepaid = state["optimal_loan_allocation"]["allocated_lump_sum"]
    assert lumpsums(state) + prepaid + allocation["deficit_reserve"] <= 20000000 + 5
    assert lumpsums(state) > 0
    warning = summary["cashflow_warning"]
    assert warning["deficit_months"] > 0
    assert warning["first_cash_shortfall_month"] is None
    # money spent on the bills is not also counted as retirement wealth
    assert state["wealth_at_retirement"]["remaining_liquid_share"] * 20000000 <= allocation["ending_liquid_pool"] + 5
    comment = adapter._cashflow(state, date.today())["cashflow_comment"]
    assert "kept aside" in comment


def test_no_deficit_keeps_nothing_aside(wf):
    state, summary = run(wf, household())
    assert state["optimal_goal_allocation"]["deficit_reserve"] == 0
    assert summary["deficit_reserve"] is None

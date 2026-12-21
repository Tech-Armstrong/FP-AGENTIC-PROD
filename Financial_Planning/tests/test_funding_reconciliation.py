"""Funding constraints shared by the planner, retirement projection and deck."""

from datetime import date

import pytest

from Financial_Planning.Nodes.allocations_nodes import plan_goals
from Financial_Planning.Nodes.goal_consolidation_nodes import goals_future_value
from Financial_Planning.Nodes.retirement_nodes import (
    calculate_all_retirement_investments,
    calculate_retirement_annuity,
    wealth_at_retirement,
)

YEAR = date.today().year


def state():
    return {
        "client_data": {
            "client_data": dict(client_age=50, retirement_age=60, desired_monthly_annuity=50000),
            "investment_details": {},
        },
        "required_retirement_corpus": {"client_info": {"years_to_retirement": 10}},
    }


@pytest.mark.parametrize("kind,key,deposit", [
    ("epf", "employee_employer_contribution_monthly", 1000),
    ("ppf", "annual_contribution", 12000),
    ("nps", "monthly_contribution", 1000),
])
@pytest.mark.parametrize("balance,save", [(100000, False), (0, True), (100000, True), (0, False)])
def test_independent_scheme_inputs(kind, key, deposit, balance, save):
    s = state()
    row = dict(current_value=balance, interest_rate=0, expected_corpus_growth_rate=0)
    if save:
        row[key] = deposit
    s["client_data"]["investment_details"]["retirement_investments"] = {kind: [row]}
    result = calculate_all_retirement_investments(s)["retirement_schemes_fv"]
    assert result["grand_total"] == balance + (120000 if save else 0)


def test_locked_nps_stops_deposits_and_cannot_pay_annuity():
    s = state()
    s["client_data"]["investment_details"]["retirement_investments"] = {
        "nps": [dict(monthly_contribution=1000, maturity_year=f"{YEAR+12}-04-01",
                     expected_corpus_growth_rate=0)]
    }
    s.update(calculate_all_retirement_investments(s))
    result = s["retirement_schemes_fv"]
    assert result["deferred_nps"][0]["at_maturity"] == 120000
    assert result["grand_total"] == 0
    s.update(wealth_at_retirement(s))
    assert calculate_retirement_annuity(s)["retirement_annuity"]["max_monthly_annuity"] == 0


@pytest.mark.parametrize("spent,share", [(150000, 0), (50000, .5)])
def test_loan_and_goal_principal_removed_once_from_corpus_and_annuity(spent, share):
    s = state()
    s["client_data"]["investment_details"].update(
        mutual_funds=[dict(current_value=100000, expected_annual_return=.1)],
        fixed_deposits=[dict(principal_amount=50000, interest_rate=r) for r in (.05, .08)],
    )
    s.update(liquid_pool=200000, optimal_loan_allocation=dict(allocated_lump_sum=50000),
             optimal_goal_allocation=dict(ending_liquid_pool=150000-spent, goals=[
                 dict(goal_name="Car", funded_from=[dict(principal_used_today=spent)])]))
    s.update(wealth_at_retirement(s))
    mf = share * 100000 * 1.1**10
    fd1, fd2 = [share * 50000 * (1+r)**10 for r in (.05, .08)]
    assert s["wealth_at_retirement"]["total_corpus"] == pytest.approx(mf + fd1 + fd2, abs=.02)
    annuity = calculate_retirement_annuity(s)["retirement_annuity"]
    expected = (mf*.10 + fd1*.05 + fd2*.08)/12
    assert annuity["max_monthly_annuity"] == pytest.approx(expected, abs=.02)


def test_rsu_uses_residual_vested_tranches_only():
    s = state()
    s["client_data"]["investment_details"]["rsu_growth_rate"] = .10
    s["optimal_goal_allocation"] = dict(rsu_portfolio=[dict(
        rsu_total_consumed=600, rsu_remaining=1200,
        tranches=[dict(year=YEAR+y, tranche_value_inr=1000) for y in (0, 8, 11)])])
    result = wealth_at_retirement(s)["wealth_at_retirement"]
    assert result["breakdown"]["rsu"]["future_value"] == pytest.approx(600*1.1**2)


def allocate(gap, budget=10000, release=None, name="Retirement"):
    s = state()
    s["client_data"]["education_planning"] = [dict(
        name_of_kid="Asha", graduation_destination="International",
        graduation_stream="MBBS", user_target_corpus_graduation=100000)]
    s.update(EMI_allocated=False, loans_exist=False, liquid_pool=0,
             monthly_surplus=budget, freed_timeline=[release or {}],
             sorted_goals=[dict(goal_name=name, target_year=YEAR+10,
                                target_corpus=100000, corpus_needed=gap, funded_from=[])])
    return plan_goals(s)["goal_funding"][0]["goals"][0]


@pytest.mark.parametrize("gap", [0, 9999, 10000, 10001])
def test_threshold_only_controls_further_spending(gap):
    goal = allocate(gap)
    if gap <= 10000:
        assert goal["corpus_gap"] == gap
        assert goal["filter"][0]["type"] == ("mostly_funded" if gap else "funded")
        assert not goal["funded_from"]
    else:
        assert goal["funded_from"]
        assert goal["corpus_gap"] < gap


def test_deficit_consumes_releases_before_sips_and_stops_at_retirement():
    goal = allocate(100000, -3000, {YEAR+2: 2000, YEAR+4: 1100, YEAR+10: 5000})
    assert goal["target_year"] == YEAR+10
    assert [(f["from_year"], f["to_year"], f["monthly"]) for f in goal["funded_from"]] == [
        (YEAR+4, YEAR+10, 100)]
    assert goal["corpus_gap"] > 0
    assert not allocate(100000, -3000, {YEAR+2: 2000})["funded_from"]


def test_explicit_international_target_survives_shortfall():
    goal = allocate(100000, 0, name="Asha UG")
    assert not goal["depriorized"]
    assert goal["target_corpus"] == goal["corpus_gap"] == 100000


def test_old_postponed_retirement_snapshot_is_repriced_at_retirement():
    s = state()
    s["optimal_goal_allocation"] = dict(goals=[dict(goal_name="Retirement", funded_from=[
        dict(type="freed_sip", monthly=1000, from_year=YEAR+8, to_year=YEAR+12,
             rate="0%", fv_contribution=48000),
        dict(type="sip_from_surplus", monthly=1000, from_year=YEAR+11, to_year=YEAR+12,
             rate="0%", fv_contribution=12000),
        dict(type="lumpsum_from_liquid", principal_used_today=10000, from_year=YEAR,
             to_year=YEAR+12, rate="10%", fv_contribution=10000*1.1**12),
    ])])
    result = wealth_at_retirement(s)["wealth_at_retirement"]
    assert result["total_corpus"] == pytest.approx(24000 + 10000*1.1**10, abs=.01)


def test_surplus_from_an_earlier_goal_is_consumed_once():
    s = state()
    s["client_data"]["financial_goals"] = [
        dict(goal_name=name, target_year=YEAR, capital_required_today=1000,
             amount_saved_for_goal=saved)
        for name, saved in [("Car", 2500), ("Home", 0), ("Travel", 0)]
    ]
    result = goals_future_value(s)
    assert [g["corpus_gap"] for g in result["financial_goals"]] == [0, 0, 500]
    assert result["surplus_from_goals"] == 0


def test_whole_rupee_sip_never_exceeds_fractional_surplus():
    # Use a large enough target to exhaust the entire budget.
    goal = allocate(3000000, 4166.67)
    assert sum(f["monthly"] for f in goal["funded_from"]) == 4166


def test_retirement_display_totals_precede_rounding_and_exclude_conditional_assets():
    from Financial_Planning.PPTX_Migration import adapter

    s = state()
    s["required_retirement_corpus"]["recommendation"] = {"recommended_corpus": 74268000}
    s["wealth_at_retirement"] = {"retirement_year": YEAR + 10, "breakdown": {
        "sip": {"future_value": 44938790.25}, "freed_sip": {"future_value": 20609173.09},
        "lumpsum": {"future_value": 8720417.53}, "real_estate": {"future_value": 30000000},
    }}
    s["fixed_assets"] = [{"real_estate_investment": {"current_market_value": 20000000}}]
    s["retirement_schemes_fv"] = {"deferred_nps": [
        {"at_maturity": 5000000, "maturity_year": YEAR + 15}]}
    s["retirement_annuity"] = dict(desired_monthly_annuity=50000, achievable_monthly_annuity=50000,
                                   max_monthly_annuity=80000, surplus_income_monthly=30000)
    deck = adapter._retirement(s, date.today())
    assert deck["corpus_projected"] == deck["corpus_liquid_total"] == adapter._money(74268380.87)
    assert len(deck["corpus_later"]) == 2
    assert all("Property" not in row["label"] for row in deck["corpus_breakup"])
    assert adapter._rupees(381) in deck["retirement_summary_1"]
    assert "50,000" not in deck["retirement_summary_1"]
    assert "50,000" in deck["retirement_summary_2"]
    assert "30,000" in deck["annuity_comment"]


def test_allocation_keeps_paise_until_final_gap():
    goal = allocate(100000.49, 100)
    supplied = sum(row["fv_contribution"] for row in goal["funded_from"])
    assert goal["corpus_needed"] == 100000.49
    assert goal["corpus_gap"] == round(100000.49 - supplied)


@pytest.mark.parametrize("need,draw", [(50000, 50000), (150000, 100000)])
def test_ssy_retains_undrawn_allowance(monkeypatch, need, draw):
    from Financial_Planning.Nodes import allocations_nodes as nodes

    s = state()
    s["client_data"]["client_data"]["children"] = [dict(
        child_name="Asha", child_dob=f"{YEAR-13}-01-01", investments=[dict(
            type="SUKANYA SAMRIDDHI YOJANA", commencement_date=f"{YEAR-11}-01-01",
            current_value=100000, annual_contribution=1000)])]
    s["client_data"]["education_planning"] = [dict(
        name_of_kid="Asha", graduation_destination="Domestic",
        graduation_stream="B.Tech", user_target_corpus_graduation=need)]
    s.update(EMI_allocated=False, loans_exist=False, liquid_pool=0,
             monthly_surplus=0, freed_timeline=[{}],
             sorted_goals=[dict(goal_name="Asha UG", target_year=YEAR+5,
                                target_corpus=need, corpus_needed=need, funded_from=[])])
    monkeypatch.setattr(nodes, "calculate_ssy_future_value", lambda **kw: dict(
        available_amount=100000, total_fv_at_goal=200000, remaining_balance=100000,
        withdrawal_type="partial", maturity_date=f"{YEAR+10}-01-01"))
    result = plan_goals(s)["goal_funding"][0]
    assert result["ssy_tracker"]["Asha"]["remaining_balance"] == 200000 - draw
    assert result["ssy_projection"][0]["balance_at_maturity"] == round((200000 - draw) * 1.082**5)


def test_fixed_deposits_are_liquid_in_overview_and_deck():
    from Financial_Planning.Nodes.basic_calculations_nodes import calculate_asset_percentages_and_ratios
    from Financial_Planning.PPTX_Migration.adapter import _assets

    s = state()
    s["client_data"]["investment_details"]["financial_summary"] = [{}]
    s.update(retirement_assets=[], liquid_assets=[{"fixed_deposits": {"principal_amount": 23000}}],
             fixed_assets=[{"real_estate_investment": {"current_market_value": 77000}}])
    assert calculate_asset_percentages_and_ratios(s)["financial_overview"]["liquidity_ratio"] == .23
    assert "23%" in _assets(s)["allocation_comment"]

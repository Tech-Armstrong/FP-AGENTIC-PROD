"""The deck still builds for clients with no income, no assets or no goals (plan 0010).

Each case used to leave tokens unset on slides that always ship, which strict
rendering rejects ("N token(s) have no value").
"""

from datetime import date

from Financial_Planning.PPTX_Migration import adapter

REVIEW = date(2026, 11, 15)

CASHFLOW_TOKENS = {
    "cashflow_comment", "emergency_reserve", "emi_note", "emis_pct", "expenses_pct",
    "gross_monthly_income", "gross_monthly_income_short", "health_score", "health_summary",
    "monthly_expenses", "monthly_surplus", "savings_pct",
}


def state(salary=0, expenses=40000, loans=(), liquid=480000, liquidity=0.3):
    return {
        "client_data": {"client_data": {},
                        "investment_details": {"financial_summary": [
                            {"monthly_salary": salary, "monthly_expenses_excl_emis": expenses}],
                            "mutual_funds": []}},
        "liabilities": [{"type": t, "emi_amount": e} for t, e in loans],
        "liquid_pool": liquid,
        "financial_overview": {"liquidity_ratio": liquidity},
    }


def test_no_income_fills_every_cashflow_token():
    v = adapter._cashflow(state(), REVIEW)
    assert CASHFLOW_TOKENS <= set(v)
    assert all(isinstance(v[k], str) and v[k] for k in CASHFLOW_TOKENS)
    assert v["gross_monthly_income"] == v["monthly_surplus"] == "Nil"
    assert v["savings_pct"] == v["emis_pct"] == v["expenses_pct"] == adapter.DASH
    assert v["cashflow_comment"] == "No monthly income is recorded. Monthly outgoings are ₹40,000 of household expenses."
    assert "%" not in v["cashflow_comment"]


def test_no_income_score_leaves_out_savings():
    # no EMIs (1.0), 12 months reserve (1.0), liquidity 0.3 (1.0) -> 100
    assert adapter._cashflow(state(), REVIEW)["health_score"] == "100%"
    # an EMI with no income scores 0 on that part: (0 + 1 + 1) / 3 -> 67
    v = adapter._cashflow(state(loans=[("Home Loan", 20000)], liquid=720000), REVIEW)
    assert v["health_score"] == "67%"
    assert "against ₹20,000 a month in EMIs" in v["health_summary"]
    assert v["emi_note"] == "home loan"


def test_no_income_and_no_outgoings():
    v = adapter._cashflow(state(expenses=0), REVIEW)
    assert v["cashflow_comment"] == "No monthly income or outgoings are recorded."
    assert v["emergency_reserve"] == "Under a month"


def test_income_path_unchanged():
    v = adapter._cashflow(state(salary=100000), REVIEW)
    assert v["gross_monthly_income"] == "₹1,00,000"
    assert v["cashflow_comment"].startswith("Of ₹1.0 L coming in each month")
    assert v["expenses_pct"] == "40%"


def test_no_assets_has_allocation_comment():
    v = adapter._assets({"client_data": {"client_data": {}}})
    assert v["assets"] == {}
    assert v["allocation_comment"] == "No assets are recorded yet, so there is no allocation to show."


def test_no_goals_fills_section_intros_and_years():
    v = adapter._goals_section({"client_data": {"client_data": {}, "investment_details": {}},
                                "optimal_goal_allocation": {"goals": []}}, REVIEW)
    assert v["goals_section_intro"] == "No goals are recorded in this plan yet."
    assert v["goals_funding_intro"] == "With no goals recorded, there is nothing to fund yet."
    assert v["first_goal_year"] == v["last_goal_year"] == adapter.DASH

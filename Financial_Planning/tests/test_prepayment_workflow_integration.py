"""Plan 0011: the prepayment engine inside the LangGraph workflow, the strategy chooser,
the API summary and the deck adapter. The two LLM nodes are replaced by deterministic stubs;
no network, no Azure."""

import copy
import importlib
import os
import sys
from datetime import date
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "backend"))

for _key, _value in {"AZURE_API_KEY": "test-key", "AZURE_API_BASE": "https://example.invalid/",
                     "AZURE_API_VERSION": "2024-02-01", "AZURE_DEPLOYMENT_NAME": "test"}.items():
    os.environ.setdefault(_key, _value)

from financial_plan_runner import summarize_plan_state  # noqa: E402

try:  # the workflow needs a working LangGraph / LangChain install (backend/requirements.txt)
    from Financial_Planning.Nodes import agentic_nodes, allocations_nodes  # noqa: E402
    from Financial_Planning.Nodes.basic_calculations_nodes import check_for_pre_payment  # noqa: E402
    import Financial_Planning.Workflow.workflow  # noqa: E402,F401
except ImportError as exc:  # pragma: no cover - environment problem, not a code problem
    pytest.skip(f"LangGraph stack not importable in this interpreter: {exc}", allow_module_level=True)
from Financial_Planning.PPTX_Migration import adapter  # noqa: E402
from Financial_Planning.PPTX_Migration.schema import LoanRow  # noqa: E402


def two_loan_client() -> dict:
    """Same shape as backend-airtable `airtable_record_to_client_data`; two loans, no kids."""
    return {
        "client_data": {
            "name": "Test Client", "pan": "", "organization_name": "",
            "date_of_birth": "1986-05-10", "spouse_name": "", "spouse_dob": "",
            "if_any_kids": False, "children": [], "retirement_age": 60,
        },
        "investment_details": {
            "financial_summary": [{
                "monthly_salary": 300000,
                "monthly_expenses_excl_emis": 80000,
                "other_income(rental/interest/other)": 0,
                "lump_sum_available": 0,
                "miscellaneous_kids_education_expenses_monthly": 0,
                "annual_vacation_expenses": 120000,
                "emergency_fund_maintained": 480000,
            }],
            "real_estate_investment": [],
            "retirement_investments": {
                "epf": [{"current_value": 2500000, "employee_employer_contribution_monthly": 30000,
                         "interest_rate": 0.085}],
                "ppf": [], "nps": [], "ulip": [],
            },
            "bonds": [],
            "mutual_funds": [],
            "direct_equity": [{"portfolio_value": 0}],
            "reits": [{"current_value": 0}],
            "pms_aif": [{"current_value": 0}],
            "esops": [{"vested_esops_value": 0, "unvested_esops_value": 0}],
            "rsu": [],
            "fixed_deposits": [{"name_of_bank": "Test Bank", "principal_amount": 2500000,
                                "interest_rate": 0.07, "maturity_date": "2028-06-30"}],
            "ulips": [],
            "lic_policies": [],
            "other_investments": [],
        },
        "financial_goals": [{"goal_name": "Car", "capital_required_today": 800000, "target_year": 2030}],
        "liabilities": [
            {"type": "Home loan", "outstanding_balance": 3000000, "interest_rate": 0.09, "emi_amount": 38000,
             "is_under_penalty_period": False, "time_left_to_come_out_of_penalty_period(months)": 0},
            {"type": "Personal loan", "outstanding_balance": 400000, "interest_rate": 0.14, "emi_amount": 14000,
             "is_under_penalty_period": False, "time_left_to_come_out_of_penalty_period(months)": 0},
        ],
        "education_planning": [],
        "life_insurance": [],
        "medical_insurance": [],
    }


def _stub_risk(state):
    return {"risk_appetite": {"risk_appetite": "Medium", "reason": "stubbed for tests"}}


def _stub_prioritise(state):
    """Return the goals unchanged, in the shape the PrioritizedGoals schema would give."""
    goals = []
    for g in state["goals"]:
        goals.append({
            "goal_name": agentic_nodes._normalise_goal(g)["goal_name"],
            "target_corpus": float(g.get("target_corpus") or g.get("capital_required_at_target_year") or 0),
            "target_year": int(g["target_year"]),
            "corpus_needed": float(g.get("corpus_needed") or 0),
            "corpus_gap": float(g.get("corpus_gap") or g.get("corpus_needed") or 0),
            "funded_from": [f for f in (g.get("funded_from") or [])
                            if isinstance(f, dict) and "source" in f and "amount" in f],
            "priority_score": float(g.get("weight") or 0),
        })
    return {"sorted_goals": goals, "sip_for_goal": []}


@pytest.fixture
def workflow_module(monkeypatch):
    """The workflow graph binds node functions at import, so reload it around the stubs."""
    import Financial_Planning.Workflow.workflow as wf
    monkeypatch.setattr(agentic_nodes, "risk_appetite_assessment", _stub_risk)
    monkeypatch.setattr(agentic_nodes, "suggest_goal_order", lambda state: {})  # plan 0012: no LLM
    monkeypatch.setattr(agentic_nodes, "goal_prioritization", _stub_prioritise)
    calls = {"plan_prepayments": 0}
    real = allocations_nodes.plan_prepayments

    def counting(state):
        calls["plan_prepayments"] += 1
        return real(state)

    monkeypatch.setattr(allocations_nodes, "plan_prepayments", counting)
    wf = importlib.reload(wf)
    wf.calls = calls
    yield wf
    monkeypatch.undo()
    importlib.reload(wf)


def test_workflow_runs_engine_once_and_exposes_preview(workflow_module):
    state = workflow_module.run_financial_plan_workflow(two_loan_client())

    # single pass (B2)
    assert workflow_module.calls["plan_prepayments"] == 1
    assert state["loan_prepayed_times"] == 1
    # baseline first, engine run after it. (The list lengths are not asserted: a later node,
    # invest_monthly_surplus, returns the whole state, which re-appends the reducer lists.)
    assert "engine" not in state["liability_allocation"][0]
    assert "engine" in state["liability_allocation"][1]

    engine = state["optimal_loan_allocation"]["engine"]
    assert engine and "error" not in engine
    assert state["loan_prepayment_engine"]["audit"]["advisor_approval_status"] == "pending_advisor_review"
    assert {p["type"] for p in engine["per_loan"]} == {"Home loan", "Personal loan"}
    assert set(engine["goals"]) >= {"before", "after"}
    for p in engine["per_loan"]:
        assert 0 <= p["priority"]["score"] <= 100
        assert p["strategy"] in {"no_extra_payment", "immediate", "deferred", "recurring", "hybrid"}

    # legacy keys the deck adapter reads are still there
    for row in state["optimal_loan_allocation"]["per_loan"]:
        for key in ("type", "baseline_months", "baseline_close_date", "lump_sum_applied",
                    "avg_monthly_extra_applied", "interest_saved", "strategy", "reason"):
            assert key in row
        assert row["avg_monthly_extra_applied"] == 0.0

    # the second plan_goals run did not lose goal funding to the prepayment (B7)
    if state["selected_scenario_index"] == 0:
        gap = lambda gf: sum(g.get("corpus_gap", 0) for g in gf["goals"]
                             if not str(g.get("goal_name", "")).startswith("Loan Closure"))
        assert gap(state["goal_funding"][-1]) <= gap(state["goal_funding"][0]) + 1000

    preview = summarize_plan_state(state)["loan_prepayment_preview"]
    assert preview is not None
    assert preview["affordability"]["status"] in {"normal", "caution", "high_stress", "distressed"}
    assert len(preview["recommended_strategy_by_loan"]) == 2
    assert preview["advisor_approval_status"] == "pending_advisor_review"
    assert preview["liquidity_today"]["emergency_reserve_required"] == pytest.approx(480000)

    rows = adapter._loans(state, date.today())
    for row in rows:
        LoanRow(**row)                                    # schema accepts the new field
        assert row["emi_topup"] == "Nil"
        assert row["prepayment_schedule"]
        assert row["comment"]


def test_constrained_borrower_reserves_emis_and_existing_sips(workflow_module):
    client = two_loan_client()
    inv = client["investment_details"]
    inv["financial_summary"][0]["monthly_salary"] = 145000
    inv["mutual_funds"] = [{"current_value": 0, "expected_annual_return": 0.12, "sip_amount": 500}]
    inv["fixed_deposits"] = []
    inv["retirement_investments"]["epf"] = []
    client["client_data"]["desired_monthly_annuity"] = 50000
    client["financial_goals"][0]["target_year"] = date.today().year + 4
    state = workflow_module.run_financial_plan_workflow(client)
    summary = summarize_plan_state(state)
    assert summary["monthly_surplus"] == 2500
    assert summary["risk_appetite"]["risk_appetite"] == "Medium"
    goals = state["optimal_goal_allocation"]["goals"]
    assert sum(s["monthly"] for g in goals for s in g["funded_from"]
               if "surplus" in s["type"]) <= 2500
    car = next(g for g in goals if g["goal_name"] == "Car")
    year = car["note"]["to_year"]
    assert year > car["target_year"]
    assert car["target_corpus"] == pytest.approx(800000 * 1.06 ** (year - date.today().year))
    assert next(g for g in summary["goal_allocation_preview"] if g["goal_name"] == "Car")["target_year"] == year
    assert next(g for g in goals if g["goal_name"] == "Retirement")["corpus_gap"] > 0


def test_router_is_single_pass():
    assert check_for_pre_payment({"EMI_allocation": True, "loan_prepayed_times": 0}) is True
    assert check_for_pre_payment({"EMI_allocation": True, "loan_prepayed_times": 1}) is False
    assert check_for_pre_payment({"EMI_allocation": False, "loan_prepayed_times": 0}) is False
    assert check_for_pre_payment({}) is False


# ------------------------------------------------- choose_optimal_strategy (B7)

def _goal(name, year, gap, kind="funded"):
    return {"goal_name": name, "target_year": year, "corpus_gap": gap, "filter": [{"type": kind}]}


def _strategy_state(scenario_goals):
    baseline_goals = {"goals": [_goal("Car", 2030, 0), _goal("Loan Closure: Home loan", 2046, 3000000, "unfunded")],
                      "ending_monthly_surplus": 50000}
    baseline_loans = {"per_loan": [{"type": "Home loan", "baseline_months": 120,
                                    "baseline_close_date": "2036-11-01", "interest_saved": 0.0}],
                      "freed_timeline": {2036: 38000}, "allocated_lump_sum": 0.0}
    engine = {"per_loan": [{"type": "Home loan", "strategy": "immediate", "outcome": {}, "comparison": {}}],
              "totals": {"total_economic_benefit": 42000.0}, "goal_safeguard_rejection": None,
              "recommended_strategy": "prepay"}
    scenario_loans = {"per_loan": [{"type": "Home loan", "strategy": "immediate", "lump_sum_applied": 200000,
                                    "interest_saved": 90000.0}],
                      "freed_timeline": {2034: 38000}, "allocated_lump_sum": 200000.0, "engine": engine}
    return {"goal_funding": [baseline_goals, {"goals": scenario_goals, "ending_monthly_surplus": 40000}],
            "liability_allocation": [baseline_loans, scenario_loans], "monthly_surplus": 100000}


def test_strategy_keeps_prepayment_when_goals_are_unharmed():
    out = allocations_nodes.choose_optimal_strategy(_strategy_state(
        [_goal("Car", 2030, 0), _goal("Loan Closure: Home loan", 2046, 3000000, "unfunded")]))
    assert out["selected_scenario_index"] == 0
    assert out["optimization_score"] == pytest.approx(42000.0)
    assert out["optimal_loan_allocation"]["per_loan"][0]["strategy"] == "immediate"
    assert out["optimal_loan_allocation"]["engine"]["goal_safeguard_rejection"] is None
    assert out["final_unused_monthly_surplus"] == 40000
    assert out["at_optimal"] is True


@pytest.mark.parametrize("scenario_goals", [
    [_goal("Car", 2030, 250000, "unfunded")],          # goal newly unfunded
    [_goal("Car", 2030, 5000, "partial_funded")],      # total gap grows by more than the tolerance
])
def test_strategy_falls_back_to_baseline_when_goals_are_harmed(scenario_goals):
    state = _strategy_state(scenario_goals)
    before = copy.deepcopy(state)
    out = allocations_nodes.choose_optimal_strategy(state)
    assert state == before                                  # inputs not mutated
    assert out["selected_scenario_index"] == -1
    assert out["optimal_goal_allocation"] is state["goal_funding"][0]
    loans = out["optimal_loan_allocation"]
    assert loans["allocated_lump_sum"] == 0.0
    assert loans["per_loan"][0]["strategy"] == "no_extra_payment"
    assert loans["per_loan"][0]["reason"] == "rejected: reduced goal funding"
    rejection = loans["engine"]["goal_safeguard_rejection"]
    assert rejection["rejected_strategy_by_loan"] == {"Home loan": "immediate"}
    assert rejection["gap_increase"] > 1000
    assert loans["engine"]["recommended_strategy"] == "no_extra_payment"
    assert out["loan_prepayment_engine"]["goal_safeguard_rejection"] == rejection

    preview = summarize_plan_state({"optimal_loan_allocation": loans})["loan_prepayment_preview"]
    assert preview["goal_safeguard_rejection"]
    assert preview["recommended_strategy_by_loan"][0]["strategy"] == "no_extra_payment"

    row = adapter._loans({"liabilities": [{"type": "Home loan", "outstanding_balance": 3000000,
                                           "interest_rate": 0.09, "emi_amount": 38000}],
                          "optimal_loan_allocation": loans}, date(2026, 11, 15))[0]
    assert row["prepayment_schedule"] == "Nil"
    assert "goal funding comes first" in row["comment"]


def test_loan_closure_goal_gap_does_not_count_as_harm():
    out = allocations_nodes.choose_optimal_strategy(_strategy_state(
        [_goal("Car", 2030, 0), _goal("Loan Closure: Home loan", 2046, 9000000, "unfunded")]))
    assert out["selected_scenario_index"] == 0


def test_no_loans_returns_baseline():
    goals = {"goals": [_goal("Car", 2030, 0)], "ending_monthly_surplus": 70000}
    out = allocations_nodes.choose_optimal_strategy({"goal_funding": [goals], "liability_allocation": [],
                                                     "monthly_surplus": 70000})
    assert out["optimal_goal_allocation"] is goals
    assert out["optimal_loan_allocation"]["per_loan"] == []
    assert summarize_plan_state({"optimal_loan_allocation": out["optimal_loan_allocation"]})[
        "loan_prepayment_preview"] is None


# ------------------------------------------------------------ deck adapter

def _deck_state(plan):
    return {"liabilities": [{"type": "Home loan", "outstanding_balance": 3000000, "interest_rate": 0.09,
                             "emi_amount": 38000}],
            "optimal_loan_allocation": {"per_loan": [plan]}}


BASE_PLAN = {"type": "Home loan", "baseline_months": 120, "accelerated_months": 96,
             "baseline_close_date": "2036-11-01", "accelerated_close_date": "2034-11-01",
             "lump_sum_applied": 200000.0, "avg_monthly_extra_applied": 0.0, "interest_saved": 310000.0,
             "revised_emi": 38000.0}
PAYMENTS = [{"date": "2026-11-15", "month": 0, "amount": 200000.0, "reason": "Immediate"},
            {"date": "2027-03-01", "month": 4, "amount": 150000.0, "reason": "Recurring"},
            {"date": "2027-09-01", "month": 10, "amount": 100000.0, "reason": "Recurring"},
            {"date": "2028-03-01", "month": 16, "amount": 100000.0, "reason": "Recurring"}]


def test_deck_row_for_tenure_reducing_schedule():
    row = adapter._loans(_deck_state({**BASE_PLAN, "strategy": "hybrid", "treatment": "reduce_tenure",
                                      "prepayment_schedule": PAYMENTS, "reason": "highest_economic_benefit"}),
                         date(2026, 11, 15))[0]
    assert row["prepayment_schedule"] == "₹2.0 L now; ₹1.5 L in Mar 2027; ₹1.0 L in Sep 2027 + 1 more"
    assert row["emi_topup"] == "Nil"
    assert row["prepay_amount"] == "₹5,50,000"  # full schedule, including future payments
    assert row["comment"] == ("At 9%, prepaying ₹2.0 L now; ₹1.5 L in Mar 2027; ₹1.0 L in Sep 2027 + 1 more "
                              "closes the loan in 2034 instead of 2036, saving ₹3.1 L of interest.")
    LoanRow(**row)


def test_deck_row_for_emi_reducing_schedule():
    row = adapter._loans(_deck_state({**BASE_PLAN, "accelerated_months": 120,
                                      "accelerated_close_date": "2036-11-01", "strategy": "immediate",
                                      "treatment": "reduce_emi", "revised_emi": 35400.0,
                                      "prepayment_schedule": PAYMENTS[:1], "reason": "cash_flow_improvement"}),
                         date(2026, 11, 15))[0]
    assert row["comment"] == ("At 9%, prepaying ₹2.0 L now cuts the EMI from ₹38,000 to ₹35,400 "
                              "and saves ₹3.1 L of interest.")


@pytest.mark.parametrize("reason, text", [
    ("no_positive_economic_benefit", "investments are expected to earn more than the loan costs"),
    ("investment_return_exceeds_loan_rate", "investments are expected to earn more than the loan costs"),
    ("high_stress_lump_sum_blocked", "household EMIs are already high"),
    ("affordability_unresolved", "household EMIs are already high"),
    ("post_retirement_goal_unfunded", "goal funding comes first"),
    ("insufficient_inputs", "loan details need verifying"),
    ("no_safe_capacity", "no safe surplus after reserves"),
])
def test_deck_row_when_no_prepayment_is_recommended(reason, text):
    row = adapter._loans(_deck_state({**BASE_PLAN, "accelerated_months": 120, "lump_sum_applied": 0.0,
                                      "accelerated_close_date": "2036-11-01", "interest_saved": 0.0,
                                      "strategy": "no_extra_payment", "treatment": None,
                                      "prepayment_schedule": [], "reason": reason}), date(2026, 11, 15))[0]
    assert row["prepayment_schedule"] == "Nil"
    assert row["comment"] == (f"No prepayment is recommended now ({text}); the loan runs to 2036 on the "
                              "current EMI and is reviewed monthly.")


def test_deck_row_legacy_state_without_strategy_key():
    """Old saved states (pre plan 0011) keep the previous wording and have no schedule token."""
    row = adapter._loans(_deck_state({**BASE_PLAN, "avg_monthly_extra_applied": 12000.0}), date(2026, 11, 15))[0]
    assert "prepayment_schedule" not in row
    assert row["emi_topup"] == "₹12,000 a month"
    assert row["comment"].startswith("At 9%, prepaying ₹2.0 L now and adding about ₹12,000 a month closes")


def test_bank_cash_through_retirement_and_ppt(workflow_module):
    from io import BytesIO
    from zipfile import ZipFile
    from xml.etree import ElementTree
    from Financial_Planning.PPTX_Migration.deck import build_deck

    client = two_loan_client()
    client["financial_goals"] = []
    client["liabilities"] = []
    client["client_data"].update(retirement_age=55, desired_monthly_annuity=60000)
    inv = client["investment_details"]
    inv["fixed_deposits"] = []
    inv["retirement_investments"]["epf"] = []
    inv["financial_summary"][0].update(
        monthly_expenses_excl_emis=232000, annual_vacation_expenses=0,
        cash_at_bank=7000000, lump_sum_available=5600000, emergency_fund_maintained=1392000)
    state = workflow_module.run_financial_plan_workflow(client)
    assert state["monthly_surplus"] == 68000
    assert state["liquid_pool"] == 5600000
    assert state["term_insurance_summary"]["liquidable_assets"] == 5600000
    assert adapter._assets(state)["assets"] == {"cash_at_bank": {"amount": 7000000}}
    assert adapter._cashflow(state, date.today())["emergency_reserve"] == "6 months"
    goals = state["optimal_goal_allocation"]["goals"]
    invested = [f for g in goals if g["goal_name"] == "Retirement"
                for f in g["funded_from"] if f.get("principal_used_today")]
    assert sum(f["principal_used_today"] for f in invested) == pytest.approx(5600000)
    assert sum(f["fv_contribution"] for f in invested) > 5600000
    deck = build_deck(state, pdf=False, commentary="template")
    with ZipFile(BytesIO(deck.pptx)) as archive:
        slides = [" ".join(t.text or "" for t in ElementTree.fromstring(archive.read(k)).iter()
                           if t.tag.endswith("}t"))
                  for k in archive.namelist() if k.startswith("ppt/slides/slide") and k.endswith(".xml")]
    assert any("Cash at Bank" in s and "70.0 L" in s for s in slides)

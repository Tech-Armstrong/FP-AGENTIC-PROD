"""Plan 0012: the advisor sets the goal order (LangGraph interrupt at goal_prioritization).

The LLM calls are stubbed: risk_appetite_assessment is replaced in the graph, and the AI
scoring behind suggest_goal_order (_llm_rank_goals) returns a fixed ranking.
"""

import importlib
import os
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "backend"))

for _key, _value in {"AZURE_API_KEY": "test-key", "AZURE_API_BASE": "https://example.invalid/",
                     "AZURE_API_VERSION": "2024-02-01", "AZURE_DEPLOYMENT_NAME": "test"}.items():
    os.environ.setdefault(_key, _value)

try:  # the workflow needs a working LangGraph / LangChain install (backend/requirements.txt)
    from Financial_Planning.Nodes import agentic_nodes  # noqa: E402
    import Financial_Planning.Workflow.workflow  # noqa: E402,F401
    import financial_plan_runner as runner  # noqa: E402
except ImportError as exc:  # pragma: no cover - environment problem, not a code problem
    pytest.skip(f"LangGraph stack not importable in this interpreter: {exc}", allow_module_level=True)


def client(goals=(("Car", 800000, 2030), ("Vaccation", 300000, 2027), ("Marriage", 700000, 2028))) -> dict:
    """Same shape as backend-airtable `airtable_record_to_client_data`; no loans, no kids."""
    return {
        "client_data": {
            "name": "Test Client", "pan": "", "organization_name": "",
            "date_of_birth": "1990-03-01", "spouse_name": "", "spouse_dob": "",
            "if_any_kids": False, "children": [], "retirement_age": 58,
        },
        "investment_details": {
            "financial_summary": [{
                "monthly_salary": 200000,
                "monthly_expenses_excl_emis": 90000,
                "other_income(rental/interest/other)": 0,
                "lump_sum_available": 0,
                "miscellaneous_kids_education_expenses_monthly": 0,
                "annual_vacation_expenses": 0,
                "emergency_fund_maintained": 300000,
            }],
            "real_estate_investment": [],
            "retirement_investments": {
                "epf": [{"current_value": 900000, "employee_employer_contribution_monthly": 20000,
                         "interest_rate": 0.085}],
                "ppf": [], "nps": [], "ulip": [],
            },
            "bonds": [],
            "mutual_funds": [{"current_value": 400000, "expected_annual_return": 0.12, "sip_amount": 0}],
            "direct_equity": [{"portfolio_value": 0}],
            "reits": [{"current_value": 0}],
            "pms_aif": [{"current_value": 0}],
            "esops": [{"vested_esops_value": 0, "unvested_esops_value": 0}],
            "rsu": [],
            "fixed_deposits": [],
            "ulips": [],
            "lic_policies": [],
            "other_investments": [],
        },
        "financial_goals": [{"goal_name": n, "capital_required_today": c, "target_year": y}
                            for n, c, y in goals],
        "liabilities": [],
        "education_planning": [],
        "life_insurance": [],
        "medical_insurance": [],
    }


# What the LLM ranking typically returns: names rewritten ("retirement" -> "Retirement",
# "Vaccation" -> "Vacation"), retirement first.
LLM_RANKING = [
    {"goal_name": "Retirement", "priority_score": 5.4},
    {"goal_name": "Vacation", "priority_score": 2.8},
    {"goal_name": "Marriage", "priority_score": 2.6},
    {"goal_name": "Car", "priority_score": 1.3},
]


@pytest.fixture
def wf(monkeypatch):
    """The graph binds node functions at import, so reload it around the stubs."""
    import Financial_Planning.Workflow.workflow as workflow_module
    monkeypatch.setattr(agentic_nodes, "risk_appetite_assessment",
                        lambda state: {"risk_appetite": {"risk_appetite": "Medium", "reason": "stub"}})
    monkeypatch.setattr(agentic_nodes, "_llm_rank_goals", lambda goals, overview, age: list(LLM_RANKING))
    module = importlib.reload(workflow_module)
    yield module
    monkeypatch.undo()
    importlib.reload(workflow_module)


# ------------------------------------------------------------------ unit: helpers

def test_normalise_goal_keeps_names_fixes_retirement_and_funding_shape():
    g = agentic_nodes._normalise_goal({
        "goal_name": "retirement", "target_corpus": 100, "corpus_needed": 80, "corpus_gap": 80,
        "target_year": "2055", "funded_from": [{"future_values_retirement_investments": 20.0}],
        "surplus": 0,
    })
    assert g["goal_name"] == "Retirement"
    assert g["target_year"] == 2055
    assert g["funded_from"] == [{"source": "future_values_retirement_investments", "amount": 20.0}]
    assert "surplus" not in g

    edu = agentic_nodes._normalise_goal({
        "goal_name": "Vaccation", "stream": "B.Tech", "destination": "Domestic", "target_corpus": 1,
        "corpus_needed": 1, "corpus_gap": 1, "target_year": 2027,
        "funded_from": [{"source": "fv_of_allocated_funds", "amount": 5}],
    })
    assert edu["goal_name"] == "Vaccation"          # not "cleaned" by an LLM
    assert edu["stream"] == "B.Tech" and edu["destination"] == "Domestic"
    assert edu["funded_from"] == [{"source": "fv_of_allocated_funds", "amount": 5.0}]


def test_match_suggestion_maps_renamed_goals_and_appends_missing_by_year():
    goals = [
        {"goal_name": "Vaccation", "target_year": 2027, "corpus_needed": 3},
        {"goal_name": "Car", "target_year": 2030, "corpus_needed": 8},
        {"goal_name": "retirement", "target_year": 2055, "corpus_needed": 90},
        {"goal_name": "Marriage", "target_year": 2028, "corpus_needed": 7},
    ]
    ranked = [{"goal_name": "Retirement", "priority_score": 5.4},
              {"goal_name": "Holiday trip", "priority_score": 2.8, "target_year": 2027, "corpus_needed": 3},
              {"goal_name": "Car", "priority_score": 1.3}]
    order = agentic_nodes._match_suggestion(goals, ranked)
    assert order == [(2, 5.4), (0, 2.8), (1, 1.3), (3, None)]   # Marriage left out -> last


def test_suggest_goal_order_falls_back_to_target_year_when_llm_fails(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("azure down")
    monkeypatch.setattr(agentic_nodes, "_llm_rank_goals", boom)
    state = {"goals": [{"goal_name": "Car", "target_year": 2030}, {"goal_name": "Trip", "target_year": 2027}],
             "client_data": {"client_data": {"client_age": 36}}, "financial_overview": {}}
    out = agentic_nodes.suggest_goal_order(state)
    assert [s["goal_name"] for s in out["suggested_goal_order"]] == ["Trip", "Car"]
    assert "AI scoring unavailable" in out["goal_order_note"]


def test_resolve_order_rejects_missing_duplicate_and_unknown_goals():
    goals = [{"goal_name": "A"}, {"goal_name": "B"}]
    assert agentic_nodes._resolve_order(["g1", "A"], goals) == [1, 0]
    for bad in (["A"], ["A", "A"], ["A", "C"], "A,B"):
        with pytest.raises(ValueError):
            agentic_nodes._resolve_order(bad, goals)


# ------------------------------------------------------------------ workflow: pause and resume

def test_interactive_run_pauses_with_ai_suggestion_then_funds_in_advisor_order(wf):
    paused = wf.start_interactive_workflow(client(), "t-advisor")
    assert paused["status"] == "awaiting_goal_order"
    shown = paused["goals"]
    # the dialog opens in the AI's order, with the goals' own names
    assert [g["goal_name"] for g in shown] == ["Retirement", "Vaccation", "Marriage", "Car"]
    assert [g["suggested_rank"] for g in shown] == [1, 2, 3, 4]
    assert shown[0]["priority_score"] == 5.4
    assert all(g["goal_key"] and g["target_year"] and g["corpus_needed"] > 0 for g in shown)

    keys = {g["goal_name"]: g["goal_key"] for g in shown}
    advisor = ["Vaccation", "Marriage", "Car", "Retirement"]
    done = wf.resume_interactive_workflow("t-advisor", [keys[n] for n in advisor])
    assert done["status"] == "complete"
    state = done["state"]

    assert [g["goal_name"] for g in state["sorted_goals"]] == advisor
    assert [g["priority_rank"] for g in state["sorted_goals"]] == [1, 2, 3, 4]
    assert state["goal_order_source"] == "advisor"
    retirement = state["sorted_goals"][-1]
    # the EPF projection the LLM step sometimes dropped is kept, in plan_goals' shape
    assert retirement["funded_from"] and retirement["funded_from"][0]["source"] == "future_values_retirement_investments"
    # plan_goals funded in the advisor's order
    funded = [g["goal_name"] for g in state["optimal_goal_allocation"]["goals"]]
    assert funded == advisor
    # finished: nothing left to resume
    assert wf.pending_goal_order("t-advisor") is None


def test_resume_accepts_goal_names_and_rejects_bad_orders_without_losing_the_pause(wf):
    paused = wf.start_interactive_workflow(client(), "t-names")
    names = [g["goal_name"] for g in paused["goals"]]
    with pytest.raises(ValueError):
        wf.resume_interactive_workflow("t-names", names[:-1])
    assert wf.pending_goal_order("t-names") is not None   # still paused, can retry
    done = wf.resume_interactive_workflow("t-names", list(reversed(names)))
    assert [g["goal_name"] for g in done["state"]["sorted_goals"]] == list(reversed(names))


def test_resume_unknown_or_cancelled_thread(wf):
    with pytest.raises(KeyError):
        wf.resume_interactive_workflow("never-started", ["g0"])
    paused = wf.start_interactive_workflow(client(), "t-cancel")
    assert paused["status"] == "awaiting_goal_order"
    wf.cancel_interactive_workflow("t-cancel")
    with pytest.raises(KeyError):
        wf.resume_interactive_workflow("t-cancel", [g["goal_key"] for g in paused["goals"]])


def test_explicit_zero_cashflow_and_assets_render_without_unfilled_tokens(wf):
    from Financial_Planning.PPTX_Migration.deck import build_deck
    c = client(goals=())
    c["client_data"]["desired_monthly_annuity"] = 50000
    inv = c["investment_details"]
    inv["financial_summary"][0].update(monthly_salary=0, monthly_expenses_excl_emis=0,
                                       emergency_fund_maintained=0)
    inv["mutual_funds"] = []
    inv["retirement_investments"]["epf"] = []
    state = wf.run_financial_plan_workflow(c)
    assert state["monthly_surplus"] == 0
    assert build_deck(state, pdf=False, commentary="template").pptx.startswith(b"PK")


def test_single_goal_needs_no_order_and_does_not_pause(wf, monkeypatch):
    # retirement only: the client's EPF/MF don't cover it, so it is the one goal
    monkeypatch.setattr(agentic_nodes, "_llm_rank_goals",
                        lambda *a: pytest.fail("no AI scoring for a single goal"))
    done = wf.start_interactive_workflow(client(goals=()), "t-single")
    assert done["status"] == "complete"
    assert [g["goal_name"] for g in done["state"]["sorted_goals"]] == ["Retirement"]


def test_auto_run_never_pauses_and_uses_suggestion_or_preset(wf):
    state = wf.run_financial_plan_workflow(client())
    assert state["goal_order_source"] == "suggested"
    assert [g["goal_name"] for g in state["sorted_goals"]] == ["Retirement", "Vaccation", "Marriage", "Car"]

    preset = ["Car", "Marriage", "Vaccation", "Retirement"]
    state = wf.run_financial_plan_workflow(client(), goal_order=preset)
    assert state["goal_order_source"] == "preset"
    assert [g["goal_name"] for g in state["sorted_goals"]] == preset


# ------------------------------------------------------------------ runner (API layer)

def test_runner_start_resume_and_summary(wf, monkeypatch):
    monkeypatch.setattr(runner, "_load_interactive_workflow", lambda: wf)
    paused = runner.start_financial_plan_for_client(client())
    assert paused["status"] == "awaiting_goal_order" and paused["thread_id"] and len(paused["goals"]) == 4

    order = [g["goal_key"] for g in reversed(paused["goals"])]
    with pytest.raises(ValueError):
        runner.resume_financial_plan(paused["thread_id"], order[:2])
    done = runner.resume_financial_plan(paused["thread_id"], order)
    assert done["status"] == "complete" and done["ok"]
    preview = done["summary"]["sorted_goals_preview"]
    assert [r["priority_rank"] for r in preview] == [1, 2, 3, 4]
    assert preview[0]["goal_name"] == "Car"
    assert done["summary"]["goal_order_source"] == "advisor"
    assert "workflow_state" in done

    with pytest.raises(runner.PlanSessionNotFound):     # finished: the session is gone
        runner.resume_financial_plan(paused["thread_id"], order)


def test_runner_expires_abandoned_sessions(wf, monkeypatch):
    monkeypatch.setattr(runner, "_load_interactive_workflow", lambda: wf)
    paused = runner.start_financial_plan_for_client(client())
    runner._plan_sessions[paused["thread_id"]] -= runner.PLAN_SESSION_TTL_SECONDS + 1
    with pytest.raises(runner.PlanSessionNotFound):
        runner.resume_financial_plan(paused["thread_id"], [g["goal_key"] for g in paused["goals"]])
    assert wf.pending_goal_order(paused["thread_id"]) is None


def test_airtable_goals_reach_priority_prompt_and_individual_slides(wf, monkeypatch):
    from datetime import date
    from io import BytesIO
    from xml.etree import ElementTree
    from zipfile import ZipFile
    from Financial_Planning.PPTX_Migration.deck import build_deck

    monkeypatch.syspath_prepend(str(REPO_ROOT / "backend-airtable"))
    from main import airtable_record_to_client_data

    year = date.today().year
    data = airtable_record_to_client_data(dict(
        Name="Test", dob="1990-01-01", desired_retirement_age=48,
        current_salary=120000, current_monthly_expsenses=85000,
        current_annual_vaction_expenses=370000, mutual_fund_current_value=2500000,
        capital_required_car=1500000, target_year_car=year + 4,
        other_goal_name="Brother/Sister's Marriage", capital_required_other_goal=1500000,
        target_year_other_goal=year, other_goal_name_2="Second Wedding",
        capital_required_other_goal_2=100000, target_year_other_goal_2=year + 6,
        other_goal_name_3="Post-Retirement Travels", capital_required_other_goal_3=200000,
        target_year_other_goal_3=year + 13, target_year_real_estate=year + 3))
    data["client_data"]["desired_monthly_annuity"] = 50000
    paused = wf.start_interactive_workflow(data, "misc-goals")
    keys = {g["goal_name"]: g["goal_key"] for g in paused["goals"]}
    order = ["Brother/Sister's Marriage", "Car", "Second Wedding", "Post-Retirement Travels", "Retirement"]
    assert set(keys) == set(order)
    state = wf.resume_interactive_workflow("misc-goals", [keys[n] for n in order])["state"]
    assert "Real Estate" in runner.summarize_plan_state(state)["goal_warnings"][0]
    deck = build_deck(state, pdf=False, commentary="template")
    with ZipFile(BytesIO(deck.pptx)) as archive:
        slides = [" ".join(t.text or "" for t in ElementTree.fromstring(archive.read(k)).iter()
                           if t.tag.endswith("}t"))
                  for k in archive.namelist() if k.startswith("ppt/slides/slide") and k.endswith(".xml")]
    for name in order[:-1]:
        assert sum(name + " THE TARGET" in s for s in slides) == 1
    assert any(f"{year} Brother/Sister's Marriage THE TARGET" in s for s in slides)
    assert not any("Kid's Marriage" in s or "Combined cost today" in s for s in slides)

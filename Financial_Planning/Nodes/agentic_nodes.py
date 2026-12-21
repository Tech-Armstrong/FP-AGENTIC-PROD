"""
AI-Powered Analysis - Risk & Prioritization

What this file does:
This script leverages LLM agents with custom tools to perform intelligent financial analysis.
It assesses risk tolerance and prioritizes goals using structured reasoning and tool execution.

What this file contains and processes:
- risk_appetite_assessment: LLM agent analyzes equity exposure and years to retirement to classify risk appetite (Low/Medium/Medium to High/Medium to Low) with reasoning
- suggest_goal_order: LLM agent with tools scores each goal (weight and urgency) and suggests an order
- goal_prioritization: the advisor confirms or changes that order (the graph pauses here in
  interactive runs, plan 0012); builds sorted_goals from the calculated goals in that order
"""

# agentic nodes: risk_appetite_assessment, suggest_goal_order, goal_prioritization
from Financial_Planning.Models.client_data_state import ClientState
from langchain.tools import tool
from Financial_Planning.Agent.agent import (Agent)
from langchain_openai import AzureChatOpenAI
from langchain_core.messages import HumanMessage
from langgraph.types import interrupt
from dotenv import load_dotenv
from Financial_Planning.Toools.custom_tools import (
    get_current_date,
    risk_analysis,
    calculate_priority_score,
    sort_goals_by_priority,
)
from Financial_Planning.Utilities.prompts import (risk_appetite_prompt, goal_prioritization_system_prompt)
from Financial_Planning.Models.llm_schemas import (RiskSchema, PrioritizedGoals)
from Financial_Planning.Utilities.utility_functions import (sip_required)
import os
import copy
from datetime import date
from difflib import SequenceMatcher

load_dotenv()

def _today_context() -> str:
    today = date.today()
    return f"Today's date is {today.isoformat()} (calendar year {today.year})."


AZURE_API_KEY=os.getenv('AZURE_API_KEY')
AZURE_API_BASE=os.getenv('AZURE_API_BASE')
AZURE_API_VERSION=os.getenv('AZURE_API_VERSION')
AZURE_DEPLOYMENT_NAME=os.getenv('AZURE_DEPLOYMENT_NAME')

llm_azure = AzureChatOpenAI(
    api_key=AZURE_API_KEY,  # AZURE_API_KEY
    azure_endpoint=AZURE_API_BASE,  # AZURE_API_BASE
    api_version=AZURE_API_VERSION,  # AZURE_API_VERSION
    deployment_name=AZURE_DEPLOYMENT_NAME,  # AZURE_DEPLOYMENT_NAME
    max_retries=4,
    temperature=0
)

def risk_appetite_assessment(state: ClientState): 
    """
    Assess the client’s risk appetite based on equity exposure and years to retirement.
    Purpose:
        Provides a structured risk appetite classification that downstream LLMs or planning
        modules can use in financial recommendations.
    """
    print("--------------------------"*6)
    print("\n")
    print("Node: risk_appetite_assessment \n")
    print("Assessing the risk appetite based on exposure to equity and years left to retirment... \n")
    client_assets=state['client_data']["investment_details"]
    year_to_retire={state['client_data']['client_data']['retirement_age']-state['client_data']['client_data']['client_age']}
    client_name=state['client_data']['client_data']['name']

    agent=Agent(
        model=llm_azure,
        tools=[get_current_date, risk_analysis],
        system=risk_appetite_prompt,
        force_first_tool="get_current_date",
    )
    risk_llm=llm_azure.with_structured_output(RiskSchema)
    
    response=agent.graph.invoke({'messages': [HumanMessage(content=f"{_today_context()} The customer's name is {client_name}, current assets include {client_assets} and will be retired in {year_to_retire} years.")]})
    response=risk_llm.invoke(response['messages'][-1].content)
    risk_appetite_analysis={'risk_appetite': response.risk_assessment, 'reason': response.reason_of_risk_assessment}

    print(f"risk_appetite_analysis: {risk_appetite_analysis}\n")
    print("--------------------------"*6)
    return {'risk_appetite': risk_appetite_analysis} 

# ---------------------------------------------------------------- goal order (plan 0012)
#
# The advisor sets the order goals are funded in. suggest_goal_order runs the AI scoring
# once and stores its order as a suggestion; goal_prioritization then pauses the graph
# (LangGraph interrupt) so the advisor can accept or change it, and builds sorted_goals
# from the goals exactly as calculated -- the LLM's reply is used for the order only.
# The two are separate nodes because LangGraph re-runs an interrupted node from the top
# on resume; keeping the LLM call out of the pausing node means it runs once.


def _goal_key(index: int) -> str:
    return f"g{index}"


def _name_key(name) -> str:
    return "".join(ch for ch in str(name or "").lower() if ch.isalnum())


def _normalise_funding(funded_from) -> list:
    """Funding entries in the {'source', 'amount'} shape plan_goals reads (sourced_from)."""
    out = []
    for f in funded_from or []:
        if not isinstance(f, dict):
            continue
        if "source" in f and "amount" in f:
            out.append({"source": str(f["source"]), "amount": float(f["amount"] or 0)})
            continue
        for source, amount in f.items():
            if isinstance(amount, (int, float)) and not isinstance(amount, bool):
                out.append({"source": str(source), "amount": float(amount)})
    return out


def _normalise_goal(goal: dict) -> dict:
    """The goal as calculated, with only the changes downstream nodes rely on.

    plan_goals tells retirement apart by the exact name 'Retirement'; retirement_goal
    names it 'retirement'. Every other name is kept as entered so it still matches
    financial_goals and the deck. Extra fields (stream, destination, ...) are kept.
    """
    g = copy.deepcopy(goal)
    if str(g.get("goal_name", "")).strip().lower() == "retirement":
        g["goal_name"] = "Retirement"
    g["target_year"] = int(g.get("target_year") or 0)
    for key in ("target_corpus", "corpus_needed", "corpus_gap"):
        g[key] = float(g.get(key) or 0)
    g["funded_from"] = _normalise_funding(g.get("funded_from"))
    g.pop("surplus", None)
    return g


def _llm_rank_goals(goals: list, financial_overview, client_age) -> list:
    """Today's AI scoring (weight 60% / urgency 40%), best first:
    [{goal_name, priority_score, target_year, corpus_needed}]."""
    agent = Agent(
        model=llm_azure,
        tools=[get_current_date, calculate_priority_score, sort_goals_by_priority],
        system=goal_prioritization_system_prompt,
        force_first_tool="get_current_date",
    )
    structured_goal_llm = llm_azure.with_structured_output(PrioritizedGoals)
    result = agent.graph.invoke({'messages': [HumanMessage(content=(
        f'{_today_context()} Prioritize the goals, goals: {goals}, '
        f'Financial Info: {financial_overview}, client age: {client_age}'))]})
    response = structured_goal_llm.invoke(
        'Format the goals such that they align with the schema expected. '
        f"The sorted goal are: {result['messages'][-1].content}").goals
    return [{"goal_name": g.goal_name, "priority_score": g.priority_score,
             "target_year": g.target_year, "corpus_needed": g.corpus_needed} for g in response]


def _by_target_year(goals: list) -> list:
    return sorted(range(len(goals)), key=lambda i: (int(goals[i].get("target_year") or 0), i))


def _match_suggestion(goals: list, ranked: list) -> list:
    """Map the LLM's ranked names back to goal indices.

    The LLM sometimes rewrites names ("retirement" -> "Retirement", "Vaccation" ->
    "Vacation"), so match on the exact name, then on the name ignoring case and
    punctuation, then on a near spelling, then on the same target year and nearest
    amount. Goals it left out go last, by target year. Returns [(index, priority_score)],
    best first.
    """
    left = list(range(len(goals)))
    order = []

    def take(pred):
        for i in left:
            if pred(i):
                left.remove(i)
                return i
        return None

    for r in ranked or []:
        name, score = r.get("goal_name"), r.get("priority_score")
        i = take(lambda i: goals[i].get("goal_name") == name)
        if i is None:
            i = take(lambda i: _name_key(goals[i].get("goal_name")) == _name_key(name))
        if i is None and left:  # a near spelling: "Vaccation" / "Vacation"
            best = max(left, key=lambda i: SequenceMatcher(
                None, _name_key(goals[i].get("goal_name")), _name_key(name)).ratio())
            if SequenceMatcher(None, _name_key(goals[best].get("goal_name")), _name_key(name)).ratio() >= 0.85:
                left.remove(best)
                i = best
        if i is None and r.get("target_year") is not None:
            year = int(r["target_year"])
            same_year = [i for i in left if int(goals[i].get("target_year") or 0) == year]
            if same_year:
                want = float(r.get("corpus_needed") or 0)
                i = min(same_year, key=lambda i: abs(float(goals[i].get("corpus_needed") or 0) - want))
                left.remove(i)
        if i is not None:
            order.append((i, score))
    for i in sorted(left, key=lambda i: (int(goals[i].get("target_year") or 0), i)):
        order.append((i, None))
    return order


def suggest_goal_order(state: ClientState):
    """Suggest a goal order with the AI scoring, for the advisor to accept or change.

    Fewer than two goals need no ranking, and an LLM failure must not stop the plan:
    both fall back to target-year order with no score.
    """
    print("--------------------------"*6)
    print("\n")
    print("Node: suggest_goal_order")
    print("Scoring goals to suggest an order (the advisor confirms it next)... \n")
    goals = state.get('goals') or []
    note = ""
    if len(goals) < 2:
        order = [(i, None) for i in _by_target_year(goals)]
    else:
        try:
            ranked = _llm_rank_goals(
                goals, state.get('financial_overview'),
                state['client_data']['client_data'].get('client_age'))
            order = _match_suggestion(goals, ranked)
        except Exception as exc:  # the advisor still sets the order; suggest by year instead
            note = f"AI scoring unavailable ({type(exc).__name__}); suggested by target year."
            print(f"[suggest_goal_order] {note} {exc}")
            order = [(i, None) for i in _by_target_year(goals)]
    suggestion = [
        {"goal_name": goals[i].get("goal_name"), "goal_index": i,
         "priority_score": None if score is None else float(score)}
        for i, score in order
    ]
    print(f"Suggested order: {[s['goal_name'] for s in suggestion]}\n")
    print("--------------------------"*6)
    return {'suggested_goal_order': suggestion, 'goal_order_note': note}


def _resolve_order(requested, goals: list) -> list:
    """Goal indices for an order given as goal keys ('g0', ...) or names; must name every goal once."""
    if not isinstance(requested, (list, tuple)):
        raise ValueError("goal_order must be a list of goal keys or names")
    by_key = {_goal_key(i): i for i in range(len(goals))}
    names = {}
    for i, g in enumerate(goals):
        names.setdefault(str(g.get("goal_name")), []).append(i)
    out = []
    for item in requested:
        item = str(item)
        if item in by_key:
            out.append(by_key[item])
        elif len(names.get(item, [])) == 1:
            out.append(names[item][0])
        else:
            raise ValueError(f"unknown or ambiguous goal in goal_order: {item!r}")
    if sorted(out) != list(range(len(goals))):
        raise ValueError("goal_order must list every goal exactly once")
    return out


def goal_order_prompt(goals: list, suggestion: list, note: str = "") -> dict:
    """What the advisor is shown: the goals in the suggested order."""
    rows = []
    for rank, s in enumerate(suggestion, 1):
        g = goals[s["goal_index"]]
        target, needed = float(g.get("target_corpus") or 0), float(g.get("corpus_needed") or 0)
        rows.append({
            "goal_key": _goal_key(s["goal_index"]),
            "goal_name": g.get("goal_name"),
            "target_year": int(g.get("target_year") or 0),
            "target_corpus": round(target, 2),
            "corpus_needed": round(needed, 2),
            "priority_score": s.get("priority_score"),
            "suggested_rank": rank,
            # plan_goals treats a goal within 10% of its target as met and skips it
            "mostly_funded": 0 < needed <= 0.1 * target,
        })
    return {"type": "goal_order", "goals": rows, "note": note or ""}


def goal_prioritization(state: ClientState):
    """Fix the order goals are funded in.

    Order, in precedence: a preset state['goal_order']; in "human" mode with two or
    more goals, the advisor's answer (the graph pauses here via interrupt and resumes
    with the order); otherwise the AI suggestion. sorted_goals is built from the
    calculated goals, normalised (_normalise_goal), with priority_rank 1 = funded first.
    """
    print("--------------------------"*6)
    print("\n")
    print("Node: goal_prioritization")
    goals = [_normalise_goal(g) for g in (state.get('goals') or [])]
    suggestion = state.get('suggested_goal_order') or [
        {"goal_name": goals[i]["goal_name"], "goal_index": i, "priority_score": None}
        for i in _by_target_year(goals)]
    suggested = [s["goal_index"] for s in suggestion]
    scores = {s["goal_index"]: s.get("priority_score") for s in suggestion}

    if state.get('goal_order'):
        order, source = _resolve_order(state['goal_order'], goals), "preset"
    elif state.get('goal_order_mode') == "human" and len(goals) >= 2:
        print("Waiting for the advisor to confirm the goal order... \n")
        answer = interrupt(goal_order_prompt(goals, suggestion, state.get('goal_order_note') or ""))
        order, source = _resolve_order(answer, goals), "advisor"
    else:
        order, source = suggested, "suggested"

    sorted_goals = []
    for rank, i in enumerate(order, 1):
        g = goals[i]
        g["priority_score"] = scores.get(i)
        g["priority_rank"] = rank
        sorted_goals.append(g)

    sip_goals = []
    current_year = date.today().year
    for goal in sorted_goals:
        if state.get('monthly_surplus', 0) > 0 and goal['corpus_needed'] > 0.1 * goal['target_corpus']:
            months = (goal['target_year'] - current_year) * 12
            amt = sip_required(goal['corpus_needed'], 0.09, months) if months > 0 else None
            sip_goals.append({'goal_name': goal['goal_name'], 'target_year': goal['target_year'],
                              'corpus_gap': goal['corpus_needed'],
                              'sip_needed': round(amt) if amt is not None else None,
                              'interest_rate': 0.09})
    print(f"Goal order ({source}): {[g['goal_name'] for g in sorted_goals]}\n")
    print(f"Sorted Goals: {sorted_goals}\n")
    print("--------------------------"*6)
    return {'sorted_goals': sorted_goals, 'sip_for_goal': sip_goals, 'goal_order_source': source}

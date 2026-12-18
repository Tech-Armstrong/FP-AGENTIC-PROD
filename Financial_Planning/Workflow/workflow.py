"""
Financial Planning Workflow - Main Orchestrator

What this file does:
This script defines and executes the complete financial planning workflow using LangGraph.
It orchestrates the entire analysis pipeline from client data input to final resource allocation.

What this file contains and processes:
- graph: StateGraph instance configured with ClientState
- calculate_age: Computes ages of all family members from birth dates
- goals_future_value: Calculates future values and gaps for financial goals
- calculate_education_funding: Analyzes education costs and funding requirements
- calculate_retirement_corpus: Computes required retirement corpus using multiple methods
- calculate_all_retirement_investments: Projects future values of retirement schemes
- retirement_goal: Evaluates retirement corpus gap and creates retirement goal
- asset_basket_classification: Categorizes investments into liquid/fixed/retirement baskets
- calculate_total_asset_value: Sums up total liquid asset pool
- calculate_fixed_assets_value: Calculates total fixed asset pool
- check_and_allocate_emergency_fund: Ensures client has adequate emergency fund (6x monthly expenses), allocates from liquid assets if needed
- plan_goals: Allocates resources to fund goals using greedy allocation strategy
- calculate_asset_percentages_and_ratios: Computes asset allocation ratios and financial health metrics
- risk_appetite_assessment: LLM-powered analysis of client's risk tolerance
- suggest_goal_order: LLM-assisted goal scoring by importance and urgency, kept as a suggestion
- goal_prioritization: the advisor confirms or changes the suggested order (pauses in interactive runs; plan 0012)
- education_fees_calculation: Estimates education costs based on stream and destination
- plan_prepayments: Deterministic prepayment engine — see Financial_Planning/Loan_Prepayment (runs once; plan 0011)
- freed_emi_by_year: Tracks EMI amounts freed when loans close naturally
- invest_monthly_surplus: Allocates leftover surplus into debt/hybrid/equity funds
- choose_optimal_strategy: Keeps the prepayment scenario unless it reduces goal funding; otherwise falls back to the no-prepayment baseline
- add_goals: Consolidates all goals (retirement, education, financial) into unified list
- workflow: Compiled graph ready for execution (never pauses; uses the suggested or a preset goal order)
- interactive_workflow: Same graph with an in-memory checkpointer; pauses at goal_prioritization for the advisor
- final_state: Executed workflow result with complete financial plan
"""

from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command
from Financial_Planning.Models.client_data_state import ClientState
from Financial_Planning.Nodes.basic_calculations_nodes import (calculate_age,asset_basket_classification, calculate_liquid_asset_value, calculate_fixed_assets_value, 
                                                              calculate_asset_percentages_and_ratios, invest_monthly_surplus, freed_emi_by_year, check_for_kid, check_for_pre_payment,
                                                              update_ulip_current_values, calculate_term_insurance_requirement)
from Financial_Planning.Nodes.goal_consolidation_nodes import (goals_future_value, add_goals)
from Financial_Planning.Nodes.child_education_nodes import (calculate_education_funding, education_fees_calculation)
from Financial_Planning.Nodes.retirement_nodes import (calculate_retirement_corpus, calculate_all_retirement_investments, retirement_goal, wealth_at_retirement, calculate_retirement_annuity)
from Financial_Planning.Nodes.allocations_nodes import (plan_goals, plan_prepayments, choose_optimal_strategy)
from Financial_Planning.Nodes.agentic_nodes import (risk_appetite_assessment, suggest_goal_order, goal_prioritization)

# define graph (no side effects at import — invoke via run_financial_plan_workflow)
graph = StateGraph(ClientState)

# add nodes to graph
graph.add_node('calculate_age', calculate_age)    
graph.add_node('goals_future_value', goals_future_value)
graph.add_node('calculate_education_funding', calculate_education_funding)
graph.add_node('calculate_retirement_corpus', calculate_retirement_corpus)
graph.add_node('calculate_all_retirement_investments', calculate_all_retirement_investments)
graph.add_node('retirement_goal', retirement_goal)
graph.add_node('asset_basket_classification', asset_basket_classification)
graph.add_node('calculate_liquid_asset_value', calculate_liquid_asset_value)
graph.add_node('calculate_term_insurance_requirement', calculate_term_insurance_requirement)
graph.add_node('calculate_fixed_assets_value', calculate_fixed_assets_value)
#graph.add_node('check_and_allocate_emergency_fund', check_and_allocate_emergency_fund)
graph.add_node('plan_goals', plan_goals)
graph.add_node('calculate_asset_percentages_and_ratios', calculate_asset_percentages_and_ratios)
graph.add_node('risk_appetite_assessment', risk_appetite_assessment)
graph.add_node('suggest_goal_order', suggest_goal_order)
graph.add_node('goal_prioritization', goal_prioritization)
graph.add_node('education_fees_calculation',education_fees_calculation)
graph.add_node('plan_prepayments', plan_prepayments)
graph.add_node('freed_emi_by_year',freed_emi_by_year)
graph.add_node('invest_monthly_surplus', invest_monthly_surplus)
graph.add_node('choose_optimal_strategy', choose_optimal_strategy)
graph.add_node('add_goals', add_goals)
graph.add_node('update_ulip_current_values', update_ulip_current_values)
graph.add_node('wealth_at_retirement', wealth_at_retirement)
graph.add_node('calculate_retirement_annuity', calculate_retirement_annuity)

# create graph edges
graph.add_edge(START, 'calculate_age') 
graph.add_edge('calculate_age','calculate_retirement_corpus')
graph.add_edge('calculate_retirement_corpus', 'calculate_all_retirement_investments')
graph.add_edge('calculate_all_retirement_investments', 'retirement_goal') 
graph.add_conditional_edges('retirement_goal', check_for_kid, {True: 'education_fees_calculation', False: 'goals_future_value' })
graph.add_edge('education_fees_calculation', 'calculate_education_funding')
graph.add_edge('calculate_education_funding', 'goals_future_value' )
graph.add_edge('goals_future_value', 'add_goals')    
graph.add_edge('add_goals', 'update_ulip_current_values')
graph.add_edge('update_ulip_current_values','asset_basket_classification')  
graph.add_edge('asset_basket_classification', 'risk_appetite_assessment') 
graph.add_edge('risk_appetite_assessment', 'calculate_liquid_asset_value')
graph.add_edge('calculate_liquid_asset_value', 'calculate_term_insurance_requirement')
graph.add_edge('calculate_term_insurance_requirement', 'calculate_fixed_assets_value')
graph.add_edge('calculate_fixed_assets_value','calculate_asset_percentages_and_ratios')
graph.add_edge('calculate_asset_percentages_and_ratios', 'suggest_goal_order')
graph.add_edge('suggest_goal_order', 'goal_prioritization')
graph.add_edge('goal_prioritization','freed_emi_by_year')
graph.add_edge('freed_emi_by_year' ,'plan_goals') 
graph.add_conditional_edges('plan_goals', check_for_pre_payment, {True: 'plan_prepayments', False : 'choose_optimal_strategy' , 'END': END}) # condition to be added here as well
graph.add_edge('choose_optimal_strategy', 'invest_monthly_surplus') 
graph.add_edge('plan_prepayments', 'plan_goals')
graph.add_edge('invest_monthly_surplus', 'wealth_at_retirement')
graph.add_edge('wealth_at_retirement', 'calculate_retirement_annuity')
graph.add_edge('calculate_retirement_annuity', END)

# Compiled graph — call from backend runner with client-specific state
workflow = graph.compile()

# The same graph, able to pause: goal_prioritization interrupts for the advisor's goal
# order (plan 0012). Paused runs live in this process's memory, keyed by thread_id.
_checkpointer = InMemorySaver()
interactive_workflow = graph.compile(checkpointer=_checkpointer)


def _initial_state(client_data: dict, **extra) -> dict:
    return {
        "client_data": client_data,
        "EMI_allocated": False,
        "loan_prepayed_times": 0,
        "used_monthly_surplus": [0],
        "optimal_selected": False,
        **extra,
    }


def run_financial_plan_workflow(client_data: dict, recursion_limit: int = 50,
                                goal_order: list | None = None) -> dict:
    """Run the LangGraph financial planning pipeline for one client payload.

    Never pauses: goals are funded in goal_order (goal names) when given, else in the
    AI-suggested order.
    """
    extra = {"goal_order": list(goal_order)} if goal_order else {}
    initial_state = _initial_state(client_data, goal_order_mode="auto", **extra)
    return workflow.invoke(initial_state, config={"recursion_limit": recursion_limit})


def _config(thread_id: str, recursion_limit: int) -> dict:
    return {"configurable": {"thread_id": thread_id}, "recursion_limit": recursion_limit}


def _outcome(result: dict, thread_id: str) -> dict:
    pending = result.get("__interrupt__") if isinstance(result, dict) else None
    if pending:
        return {"status": "awaiting_goal_order", "thread_id": thread_id, **pending[0].value}
    _checkpointer.delete_thread(thread_id)  # finished: nothing left to resume
    return {"status": "complete", "thread_id": thread_id, "state": result}


def start_interactive_workflow(client_data: dict, thread_id: str, recursion_limit: int = 50) -> dict:
    """Run until the advisor's goal order is needed.

    Returns {"status": "awaiting_goal_order", "thread_id", "goals": [...]} when paused, or
    {"status": "complete", "thread_id", "state": final_state} when there was nothing to
    order (fewer than two goals).
    """
    initial_state = _initial_state(client_data, goal_order_mode="human")
    result = interactive_workflow.invoke(initial_state, config=_config(thread_id, recursion_limit))
    return _outcome(result, thread_id)


def pending_goal_order(thread_id: str) -> dict | None:
    """The goal-order prompt a paused run is waiting on, or None."""
    snapshot = interactive_workflow.get_state({"configurable": {"thread_id": thread_id}})
    for task in (snapshot.tasks if snapshot else ()):
        for intr in getattr(task, "interrupts", ()) or ():
            if isinstance(intr.value, dict) and intr.value.get("type") == "goal_order":
                return intr.value
    return None


def _check_order(goal_order, prompt: dict) -> list:
    """Every goal shown to the advisor, once, by goal_key or (unique) name."""
    if not isinstance(goal_order, (list, tuple)) or not all(isinstance(x, str) for x in goal_order):
        raise ValueError("goal_order must be a list of goal keys or names")
    goals = prompt.get("goals") or []
    keys = {g["goal_key"] for g in goals}
    names = {}
    for g in goals:
        names.setdefault(g["goal_name"], []).append(g["goal_key"])
    resolved = []
    for item in goal_order:
        if item in keys:
            resolved.append(item)
        elif len(names.get(item, [])) == 1:
            resolved.append(names[item][0])
        else:
            raise ValueError(f"unknown or ambiguous goal in goal_order: {item!r}")
    if sorted(resolved) != sorted(keys):
        raise ValueError("goal_order must list every goal exactly once")
    return resolved


def resume_interactive_workflow(thread_id: str, goal_order: list, recursion_limit: int = 50) -> dict:
    """Continue a paused run with the advisor's order (goal keys or names, every goal once).

    KeyError: no run is paused under thread_id. ValueError: the order is not a
    permutation of the goals shown; the run stays paused so it can be retried.
    """
    prompt = pending_goal_order(thread_id)
    if prompt is None:
        raise KeyError(thread_id)
    order = _check_order(goal_order, prompt)
    result = interactive_workflow.invoke(Command(resume=order),
                                         config=_config(thread_id, recursion_limit))
    return _outcome(result, thread_id)


def cancel_interactive_workflow(thread_id: str) -> None:
    """Drop a paused run."""
    _checkpointer.delete_thread(thread_id)

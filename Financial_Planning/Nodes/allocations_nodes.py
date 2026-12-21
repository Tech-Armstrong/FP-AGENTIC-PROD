"""
Resource Allocation Strategy - Goals & Loans

What this file does:
This script implements sophisticated allocation strategies for funding goals and loan prepayments.
It optimizes resource utilization through greedy allocation, prepayment analysis, and multi-scenario optimization.

What this file contains and processes:
- plan_goals: Allocates liquid pool, monthly surplus, and freed SIPs to fund goals using greedy strategy with optional postponement up to max_postpone years
- plan_prepayments: Strategizes loan prepayment by splitting monthly surplus and lump sum evenly across eligible loans, capping allocations to avoid over-payment
- choose_optimal_strategy: Selects optimal allocation strategy across multiple scenarios by maximizing combined score of surplus ratio and interest savings
"""

# allocation nodes: plan_goals, plan_prepayments, choose_optimal_strategy
from Financial_Planning.Models.client_data_state import ClientState
from Financial_Planning.Nodes.goal_consolidation_nodes import GOAL_INFLATION
from datetime import datetime, date
from Financial_Planning.Utilities.utility_functions import (apply_lumpsum_to_goal, apply_freed_sip_to_goal, apply_surplus_sip_to_goal, remaining_tenure, _add_months, calculate_future_value,
                                                         max_extra_payment, total_interest, _freed_by_year, _safe, sip_required, stepup_sip_required, recommend_stepup_sip_for_gap, calculate_ssy_future_value)
import copy
import math
import pickle 
import os
import sys  
from Financial_Planning.RSU.webscrapper import load_rsu_market_data
from Financial_Planning.RSU.constants import get_rsu_growth_rate


def rsu_years_utilized_for_draw(
    tranche_details: list,
    goal_year: int,
    draw_start: float,
    draw_amount: float,
    usable_cap: float = 0.6,
) -> list[int]:
    """
    FIFO: vest years whose capped tranche slices overlap [draw_start, draw_start + draw_amount).
    """
    if draw_amount <= 0:
        return []
    draw_end = draw_start + draw_amount
    pos = 0.0
    years: list[int] = []
    sorted_tranches = sorted(
        (t for t in tranche_details if int(t["year"]) <= goal_year),
        key=lambda t: int(t["year"]),
    )
    for tranche in sorted_tranches:
        vest_year = int(tranche["year"])
        slice_usable = round(float(tranche["tranche_value_inr"]) * usable_cap, 2)
        slice_start = pos
        slice_end = pos + slice_usable
        if slice_end > draw_start and slice_start < draw_end:
            years.append(vest_year)
        pos = slice_end
    return years


def calculate_fv_after_one_year(funded_from: list, r_annual: float = 0.08) -> float:
    """
    Calculate the future value of current year allocations after 1 year.
    This accounts for:
    - Lumpsum invested today growing for 1 year
    - SIP installments made monthly during the year, each growing for different periods
    
    Args:
        funded_from: List of funding sources with their allocations
        r_annual: Annual rate of return (default 0.08 for 8%)
        
    Returns:
        Future value of all current year allocations after 1 year (0 if empty list)
    """
    if not funded_from:  # Handle empty list
        return 0
    
    r_monthly = r_annual / 12.0
    total_fv = 0
    
    for funding in funded_from:
        if funding.get('type') in ['lumpsum_from_liquid_partial']:
            # Lumpsum grows for 12 months
            principal = funding.get('principal_used_today', 0)
            fv = principal * ((1 + r_monthly) ** 12)
            total_fv += fv
            
        elif funding.get('type') in ['sip_from_partial_surplus', 'freed_sip']:
            # SIP: each monthly installment grows for different periods
            # Month 1 grows for 11 months, Month 2 for 10 months, ..., Month 12 for 0 months
            monthly_sip = funding.get('monthly_used', 0)
            sip_fv = 0
            for month in range(12):
                months_to_grow = 11 - month  # First SIP grows for 11 months, last for 0
                sip_fv += monthly_sip * ((1 + r_monthly) ** months_to_grow)
            total_fv += sip_fv
    
    return round(total_fv)

def project_ssy_accounts(state, ssy_tracker, goal_results, ssy_interest_rate=0.082):
    """
    Read-only projection of every Sukanya Samriddhi account to its maturity.

    plan_goals values an SSY account only in the year a goal draws on it, so
    an account no goal uses, or the balance left locked after a partial
    withdrawal, never gets a value at maturity. This records one, for display
    (the plan deck). It reads the same inputs apply_ssy_to_goal reads and
    uses the same calculate_ssy_future_value(), and changes nothing: not the
    tracker, not the goals, not any surplus or pool.

    Returns one entry per account:
        child_name, opening_date, contribution_end_year, maturity_year,
        annual_contribution, current_value, interest_rate,
        maturity_value            -- whole account at maturity, no withdrawals
        withdrawals               -- [{goal, year, amount}] the plan takes from it
        balance_at_maturity       -- what is left at maturity after those withdrawals
    """
    projections = []
    current_year = datetime.today().year
    children = state.get('client_data', {}).get('client_data', {}).get('children', []) or []
    for child in children:
        full_name = child.get('child_name', '')
        first_name = full_name.split(" ")[0]
        for inv in child.get('investments', []) or []:
            if str(inv.get('type', '')).upper() != 'SUKANYA SAMRIDDHI YOJANA':
                continue
            try:
                opening = datetime.strptime(inv.get('commencement_date'), '%Y-%m-%d').date()
                dob_text = child.get('child_dob')
                dob = datetime.strptime(dob_text, '%Y-%m-%d').date() if dob_text else opening
            except (TypeError, ValueError) as e:
                print(f"SSY projection skipped for {full_name}: {e}")
                continue
            maturity_year = opening.year + 21
            entry = {
                'child_name': full_name,
                'opening_date': opening.isoformat(),
                'contribution_end_year': opening.year + 15,
                'maturity_year': maturity_year,
                'annual_contribution': float(inv.get('annual_contribution') or 0),
                'current_value': float(inv.get('current_value') or 0),
                'interest_rate': ssy_interest_rate,
                'maturity_value': None,
                'withdrawals': [],
                'balance_at_maturity': None,
            }
            if maturity_year >= current_year:
                result = calculate_ssy_future_value(
                    current_value=inv.get('current_value') or 0,
                    annual_contribution=inv.get('annual_contribution') or 0,
                    account_opening_date=opening,
                    girl_child_dob=dob,
                    goal_target_year=maturity_year,
                    goal_type='other',
                    ssy_interest_rate=ssy_interest_rate,
                )
                entry['maturity_value'] = result.get('total_fv_at_goal')

            for goal in goal_results or []:
                note = goal.get('note')
                drawn_in = note.get('to_year') if isinstance(note, dict) and note.get('to_year') else goal.get('target_year')
                for src in goal.get('funded_from', []) or []:
                    if src.get('type') == 'ssy_funds' and src.get('source') == f'SSY account of {first_name}':
                        entry['withdrawals'].append({
                            'goal': goal.get('goal_name'),
                            'year': drawn_in,
                            'amount': src.get('amount_used'),
                        })

            tracked = (ssy_tracker or {}).get(first_name)
            if tracked:
                # Same growth step apply_ssy_to_goal uses for a locked balance.
                remaining = float(tracked.get('remaining_balance') or 0)
                years = maturity_year - int(tracked.get('last_withdrawal_year') or maturity_year)
                entry['balance_at_maturity'] = round(remaining * ((1 + ssy_interest_rate) ** max(years, 0)))
            else:
                entry['balance_at_maturity'] = entry['maturity_value']
            projections.append(entry)
    return projections


def _available_releases(schedule, monthly_balance, current_year, retirement_year):
    """An EMI ending first repairs the recurring deficit. Only the rest can fund SIPs."""
    deficit = max(0, -monthly_balance)
    available, absorbed = {}, {}
    for year, amount in sorted(dict(schedule).items(), key=lambda item: int(item[0])):
        year = max(current_year, int(year))
        if year >= retirement_year:
            continue
        amount = max(0, float(amount))
        cover = min(deficit, amount)
        deficit -= cover
        if cover:
            absorbed[year] = absorbed.get(year, 0) + cover
        if amount > cover:
            available[year] = available.get(year, 0) + math.floor(amount - cover)
    return available, absorbed


def _deficit_reserve(monthly_balance, absorbed, current_year, retirement_year):
    """Savings needed to pay the monthly deficit until retirement, with no growth.

    EMI releases shrink the deficit on whole-year boundaries, like goal SIPs, so
    this rounds up by less than a year for each loan.
    """
    deficit, total = max(0, -monthly_balance), 0
    for year in range(current_year, retirement_year):
        deficit = max(0, deficit - absorbed.get(year, 0))
        total += 12 * deficit
    return round(total)


def _report_gap(goal, budget, year):
    """Reconcile the final sources once, after SSY, ESOP and RSU allocation."""
    sources = goal['funded_from']
    supplied = sum(f.get('fv_contribution', f.get('amount_used', 0)) for f in sources)
    gap = max(0, round(goal['corpus_needed'] - supplied))
    goal['corpus_gap'] = gap
    if isinstance(goal.get('note'), dict) and goal['note'].get('type') == 'postponed':
        return
    if not gap:
        goal['filter'] = [{'type': 'funded'}]
        goal['note'] = ['100% of the goal is funded.']
        return
    target = goal['target_corpus']
    mostly = gap <= target * 0.10
    status = 'mostly_funded' if mostly else 'partial_funded' if supplied or gap < target else 'unfunded'
    goal['filter'] = [{'type': status}]
    message = f"INR {gap:,.0f} remains to be funded."
    if mostly:
        message = "Mostly funded. " + message
    elif budget <= 0:
        message += "No monthly surplus is available for an additional SIP."
    elif goal['target_year'] > year:
        sip, when = recommend_stepup_sip_for_gap(gap, goal['target_year'], year, sources)
        if sip > 0:
            message += (f"Closing the gap would require an additional INR {sip:,.0f} monthly "
                        f"at 8% with a 7% annual step-up {when}.")
    goal['note'] = [message]


def _reconcile_closures(goals, plans, months):
    """Reprice only this scenario's retirement balances before allocating cash."""
    from Financial_Planning.Loan_Prepayment.engine import amortise

    active = []
    for goal in goals:
        closure = goal.get("loan_closure")
        loan = goal.get("loan_ref")
        if not closure or not loan or closure["loan_index"] >= len(plans):
            active.append(goal)
            continue
        plan = plans[closure["loan_index"]]
        payments = {}
        for entry in plan.get("prepayment_schedule") or []:
            month = entry["month"]
            if month <= months:
                payments[month] = payments.get(month, 0) + entry["amount"]
        if payments:
            schedule = amortise(loan["outstanding_balance"], loan["interest_rate"], loan["emi_amount"],
                                payments=payments, treatment=plan.get("treatment") or "reduce_tenure")
            if schedule.closed and schedule.close_month <= months:
                continue
            if len(schedule.balance) > months:
                balance = round(schedule.balance[months], 2)
                if balance < 1:
                    continue
                closure.update(balance_at_retirement=balance,
                               emis_left=max(0, (schedule.close_month or months) - months),
                               interest_saved=round(sum(schedule.interest[months + 1:]), 2))
                for key in ("target_corpus", "corpus_needed", "corpus_gap", "capital_required_at_target_year"):
                    goal[key] = balance
        active.append(goal)
    return active


def _selected_closures(allocation):
    return [g["loan_closure"] for g in allocation.get("goals", []) if g.get("loan_closure")]


def plan_goals(state: ClientState):
    """
    Allocates available resources (liquid pool, monthly surplus, freed SIPs) 
    to fund client goals using a greedy strategy with optional postponement.
    Purpose:
        - Funds goals in order using a greedy allocation strategy:
            * Short horizon (≤ near_term_years): lumpsum → freed SIP → surplus SIP → lumpsum.
            * Long horizon: freed SIP → surplus SIP → lumpsum.
        - Allows postponement up to `max_postpone` years if gaps remain.
        - Tracks funding sources and updates global resource pools accordingly.
    """ 
    print("--------------------------"*6)
    print("\n")
    print("Node: plan_goals \n")
    print("Allocating Goals... \n") 
    updated_goals = copy.deepcopy(state['sorted_goals'])   #List[Dict[str, Any]],
    if state['EMI_allocated']: 
        monthly_surplus_init = state['monthly_surplus'] - state['used_monthly_surplus'][-1]
        liquid_pool_init = state['liquid_pool'] - state['used_liquid_surplus'][-1]
        freed_sip_init = state['freed_timeline'][-1] if state['freed_timeline']!=[] else []
    else: 
        monthly_surplus_init = state['monthly_surplus']
        liquid_pool_init = state['liquid_pool']
        freed_sip_init =  state['freed_timeline'][0] if state['freed_timeline']!=[] else []    #Dict[int, float],
    near_term_years = 2  
    retirement_age=state['client_data']['client_data']['retirement_age']
    user_age=state['client_data']['client_data']['client_age']
    years_to_retire=retirement_age-user_age 

    def apply_ssy_to_goal(goal, state, funded_from, current_year, end_year, ssy_tracker):
        """
        Apply SSY funds to girl child education goals.
        Should be called first in the allocation sequence for UG/PG goals.
        
        SSY Withdrawal Rules:
        - Partial withdrawal (up to 50%): Girl must be 18+ OR passed 10th grade - for higher education/marriage
        - Full withdrawal (100%): Only after 21 years from account opening (maturity)
        - Remaining 50% after partial withdrawal: LOCKED until maturity (21 years)
        
        Args:
            goal: Goal dictionary
            state: Client state
            funded_from: List to track funding sources
            current_year: Current year
            end_year: Goal target year
            ssy_tracker: Dictionary tracking SSY usage per child
        
        Returns:
            tuple: (remaining_gap, ssy_details_utilised)
           """
        # Check if this is a girl child's education goal
        child_name = goal['goal_name'].split(" ")[0]
        goal_type = goal['goal_name'].split(" ")[-1]
        goal_gap = round(goal["corpus_needed"], 0)
        
        # Get children from client data
        children = state.get('client_data', {}).get('client_data', {}).get('children', [])
        ssy_details_utilised = None

        for child in children:
            # Check if this child matches the goal name
            if child.get('child_name', '').split(" ")[0] != child_name:
                continue
                
            investments = child.get('investments', [])
            if not investments:
                continue
                
            for inv in investments:
                if inv.get('type', '').upper() != 'SUKANYA SAMRIDDHI YOJANA':
                    continue
                    
                # SSY found for this child
                try:
                    commencement_date = datetime.strptime(inv.get('commencement_date'), '%Y-%m-%d').date()
                    child_dob = datetime.strptime(child.get('child_dob'), '%Y-%m-%d').date()
                    
                    # Calculate key dates
                    maturity_year = commencement_date.year + 21  # SSY matures 21 years from opening
                    girl_turns_18_year = child_dob.year + 18
                    ssy_interest_rate = 0.082
                    
                    # Check if SSY was already used for a previous goal
                    if child_name in ssy_tracker:
                        # SSY was already partially withdrawn
                        prev_data = ssy_tracker[child_name]
                        remaining_from_prev = prev_data['remaining_balance']
                        last_year = prev_data['last_withdrawal_year']
                        
                        # If no remaining balance, skip
                        if remaining_from_prev <= 0:
                            print(f"SSY for {child_name} fully utilized in previous goals")
                            continue
                        
                        # Grow remaining balance from last withdrawal year to current goal year
                        years_to_grow = end_year - last_year
                        
                        if years_to_grow > 0:
                            grown_balance = remaining_from_prev * ((1 + ssy_interest_rate) ** years_to_grow)
                        else:
                            grown_balance = remaining_from_prev
                        
                        # CRITICAL: Remaining balance can ONLY be withdrawn at/after maturity (21 years)
                        if end_year >= maturity_year:
                            # Full maturity reached - remaining balance available
                            available_amount = grown_balance
                            withdrawal_type = 'full_maturity_remaining'
                            print(f"SSY maturity reached for {child_name}. Remaining balance {round(grown_balance)} available for {goal['goal_name']}")
                        else:
                            # Goal is BEFORE maturity - CANNOT withdraw remaining balance
                            available_amount = 0
                            withdrawal_type = 'not_eligible_before_maturity'
                            print(f"SSY remaining balance NOT available for {goal['goal_name']} - maturity in {maturity_year}, goal in {end_year}. Remaining {round(grown_balance)} locked until maturity.")
                        
                        total_fv_at_goal = grown_balance
                        maturity_date = f"{maturity_year}-{commencement_date.month:02d}-{commencement_date.day:02d}"
                        
                    else:
                        # First withdrawal - calculate fresh SSY future value
                        ssy_result = calculate_ssy_future_value(
                            current_value=inv.get('current_value'),
                            annual_contribution=inv.get('annual_contribution'),
                            account_opening_date=commencement_date,
                            girl_child_dob=child_dob,
                            goal_target_year=end_year,
                            goal_type=goal_type,
                            ssy_interest_rate=ssy_interest_rate
                        )
                        
                        available_amount = ssy_result.get('available_amount', 0)
                        total_fv_at_goal = ssy_result.get('total_fv_at_goal', 0)
                        withdrawal_type = ssy_result.get('withdrawal_type')
                        maturity_date = ssy_result.get('maturity_date')
                        
                        if available_amount > 0:
                            print(f"SSY first withdrawal for {child_name}: {withdrawal_type}, available: {round(available_amount)}, total_fv: {round(total_fv_at_goal)}")
                        else:
                            print(f"SSY not eligible for {goal['goal_name']}: {withdrawal_type}")
                    
                    # Apply SSY if available
                    if available_amount > 0 and goal_gap > 0:
                        amount_to_use = min(available_amount, goal_gap)
                        goal_gap = goal_gap - amount_to_use
                        
                        # Eligibility caps the draw, not the balance left in the account.
                        actual_remaining = max(0, total_fv_at_goal - amount_to_use)

                        funded_from.append({
                            'type': 'ssy_funds',
                            'source': f'SSY account of {child_name}',
                            'withdrawal_type': withdrawal_type,
                            'amount_used': round(amount_to_use),
                            'total_ssy_fv': round(total_fv_at_goal),
                            'remaining_ssy_balance': round(actual_remaining),
                            'maturity_date': maturity_date,
                            'maturity_year': maturity_year,
                            'locked_until_maturity': actual_remaining > 0 and end_year < maturity_year
                        })
                        
                        # Update SSY tracker for this child
                        prev_tracker = ssy_tracker.get(child_name, {})
                        ssy_tracker[child_name] = {
                            'remaining_balance': actual_remaining,
                            'last_withdrawal_year': end_year,
                            'total_withdrawn': prev_tracker.get('total_withdrawn', 0) + amount_to_use,
                            'maturity_year': maturity_year,
                            'total_fv': prev_tracker.get('total_fv') or round(total_fv_at_goal),
                            'locked': actual_remaining > 0 and end_year < maturity_year,
                        }
                        
                        ssy_details_utilised = {
                            'child_name': child_name,
                            'amount_used': round(amount_to_use),
                            'withdrawal_type': withdrawal_type,
                            'remaining_balance': round(actual_remaining),
                            'remaining_locked_until': maturity_year if actual_remaining > 0 else None
                        }

                        print(f"Applied SSY funds of {round(amount_to_use)} to goal {goal['goal_name']}. Remaining gap: {goal_gap}. SSY remaining: {round(actual_remaining)} (locked until {maturity_year})")

                except Exception as e:
                    print(f"Error processing SSY for child {child_name}: {e}")
                    continue
                
        return round(goal_gap), ssy_details_utilised




    if state["EMI_allocated"] and state.get("liability_allocation"):
        plans = state["liability_allocation"][-1].get("per_loan", [])
        updated_goals = _reconcile_closures(updated_goals, plans, max(0, years_to_retire * 12))
    # Keep the signed deficit exact. Invest only whole rupees of positive cash.
    monthly_surplus = math.floor(monthly_surplus_init) if monthly_surplus_init > 0 else monthly_surplus_init
    liquid_pool = max(0, float(liquid_pool_init))
    current_year = datetime.today().year
    retirement_year = current_year + years_to_retire
    freed_sip, deficit_coverage = _available_releases(
        freed_sip_init, monthly_surplus, current_year, retirement_year)
    # Savings that pay the monthly bills cannot also fund goals or prepayments.
    deficit_reserve_needed = _deficit_reserve(
        monthly_surplus, deficit_coverage, current_year, retirement_year)
    deficit_reserve = min(liquid_pool, deficit_reserve_needed)
    liquid_pool -= deficit_reserve
    EMI_allocation=False  
    results = [] 
    ssy_tracker = {}
    for g in updated_goals:

        goal = {
            "goal_name": g["goal_name"],
            "target_year": int(g["target_year"]),
            "target_corpus": g['target_corpus'],
            # Round the outstanding gap only after subtracting projected funding.
            "corpus_needed": float(g["corpus_needed"]),
            "corpus_gap": round(float(g["corpus_needed"])),
            "funded_from": [],
            "sourced_from": g['funded_from'],
            "filter": [{'type': 'funded'}], 
            'depriorized': False,
            'note': ["100 % of the goal is achieved"]
        } 
        if g.get("loan_closure"):
            goal["loan_closure"] = g["loan_closure"]
        # Within tolerance, move on without writing off the remaining gap.
        if goal["corpus_gap"] <= 0.1*goal["target_corpus"]:
            results.append(goal)
            continue

        if goal['goal_name'].split(" ")[-1]=='UG':
            max_postpone = 0
        elif goal['goal_name'].split(" ")[-1]=='PG':
            max_postpone = 0
        elif goal['goal_name'] == 'Retirement' or is_loan_closure_goal(goal):
            max_postpone = 0
        else: 
            max_postpone = 10

        achieved = False 
        original_target = goal["target_corpus"]
        original_need = goal["corpus_needed"]
        first_attempt = None
        for postpone in range(0, max_postpone + 1):
            end_year = goal["target_year"] + postpone
            if end_year < current_year:
                # Cannot fund goals in the past
                goal["funded_from"].append({
                    "type": "in_past",
                    "note": f"End year {end_year} < current_year {current_year}"
                })
                continue
            
            # Only ordinary goals use the intake inflation assumption. Keep the
            # original funding credit fixed and reprice from the original date.
            if postpone and goal["goal_name"] != "Retirement" and not is_loan_closure_goal(goal):
                revised = calculate_future_value(original_target, GOAL_INFLATION, postpone)
                goal["target_corpus"] = revised
                goal["corpus_needed"] = round(original_need + revised - original_target)
            gap = round(goal["corpus_needed"])
            funded_from = []
            # apply_ssy_to_goal updates ssy_tracker in place. Like the local_*
            # copies below, an attempt that does not fund the goal must not
            # use up SSY, so the tracker is restored if this attempt fails.
            ssy_tracker_before_attempt = copy.deepcopy(ssy_tracker)
            local_freed = dict(freed_sip)
            # No earned-income SIP can run past the retirement date.
            sip_end = min(end_year, retirement_year)
            local_surplus = monthly_surplus
            local_liquid = liquid_pool
            
            # print(f' 0type of end year - current year: {type(near_term_years)}')
            short_horizon = end_year - current_year <= near_term_years

            # Order of operations 
            if short_horizon: 

                if goal['goal_name'].split(" ")[-1]=='UG':
                    print(f"UG goal_name: {goal['goal_name']}")

                    sfunded_from=copy.deepcopy(funded_from)
                    slocal_freed=copy.deepcopy(local_freed)     # work on copies; commit only if achieved
                    slocal_surplus=copy.deepcopy(local_surplus)
                    slocal_liquid=copy.deepcopy(local_liquid)

                    rap_60=gap*0.6 
                    rap_40=gap*0.4

                    # 1) Apply Lumpsumm 
                    rap, slocal_liquid = apply_lumpsum_to_goal(rap_60, slocal_liquid, current_year, end_year, sfunded_from)
                   
                    rap=rap_40+rap 
                    
                    if rap > 0.1*round(float(goal["target_corpus"])) :  
                        # 2) Apply SIP from surplus
                        rap, slocal_surplus, slocal_freed = apply_surplus_sip_to_goal(rap, slocal_surplus, current_year, end_year, sfunded_from, slocal_freed)

                    if rap > 0.1*round(float(goal["target_corpus"])):
                        # 3) Freed SIP  
                        rap, slocal_freed = apply_freed_sip_to_goal(rap, slocal_freed, current_year, end_year, sfunded_from) 
                    
                    # if rap > 0.1*round(float(goal["target_corpus"])):
                    #     rap, slocal_liquid = apply_lumpsum_to_goal(rap, slocal_liquid, current_year, end_year, sfunded_from)
                    # import
                    if rap > 0.1*round(float(goal["target_corpus"])):
                        
                        file=os.path.join(os.path.dirname(os.path.dirname(__file__)), 'College_Fees_Scrapper', 'default_graduation_fees.pkl')
                        with open(file, 'rb') as f: 
                            graduation_details=pickle.load(f) 
                        for edu in state['client_data']['education_planning']:
                            if edu['name_of_kid'].split(" ")[0]==goal['goal_name'].split(" ")[0] and edu.get('graduation_destination')=="International" and not float(edu.get("user_target_corpus_graduation") or 0):
                                print(f"Due to gap of more than 10% in education corpus, the international graduation of {edu['name_of_kid']} is deprioritized to Domestic.")
                                
                                for grad_info in graduation_details: 
                                    if grad_info['graduation_destination']=="Domestic" and grad_info['graduation_stream']==edu['graduation_stream']:
                                    
                                        edu['current_fees_of_graduation']=grad_info['current_fees_of_graduation']
                                        edu['graduation_destination']='Domestic' 
                                        goal['corpus_needed']=grad_info['current_fees_of_graduation'] - sum([i.get('amount',0) for i in goal['sourced_from']]) 
                                        print(f"corpus_needed: {goal['corpus_needed']}")
                                        goal['target_corpus']=grad_info['current_fees_of_graduation']
                                        goal['depriorized']=True
                                        gap=goal['corpus_needed']
                                        break     

                if g['goal_name'].split(" ")[-1]=='PG':

                    sfunded_from=copy.deepcopy(funded_from)
                    slocal_freed=copy.deepcopy(local_freed)     # work on copies; commit only if achieved
                    slocal_surplus=copy.deepcopy(local_surplus)
                    slocal_liquid=copy.deepcopy(local_liquid)
                    
                    rap_60=gap*0.6
                    rap_40=gap*0.4
                    # 1) Apply Lumpsumm 
                    rap, slocal_liquid = apply_lumpsum_to_goal(rap_60, slocal_liquid, current_year, end_year, sfunded_from)
                    rap=rap_40+rap
                    
                    if rap > 0.1*round(float(goal["target_corpus"])) :  
                        # 2) Apply SIP from surplus 
                        rap, slocal_surplus, slocal_freed = apply_surplus_sip_to_goal(rap, slocal_surplus, current_year, end_year, sfunded_from, slocal_freed)

                    if rap > 0.1*round(float(goal["target_corpus"])):
                        # 3) Freed SIP  
                        rap, slocal_freed = apply_freed_sip_to_goal(rap, slocal_freed, current_year, end_year, sfunded_from) 
                    
                    # import pickle 
                    if rap > 0.1*round(float(goal["target_corpus"])): 
                        print(f"target corpus: {round(float(goal["target_corpus"]))}")
                        file=os.path.join(os.path.dirname(os.path.dirname(__file__)), 'College_Fees_Scrapper', 'default_post_graduation_fees.pkl')
                        with open(file, 'rb') as f: 
                            graduation_details=pickle.load(f) 
                        for edu in state['client_data']['education_planning']:
                            if edu['name_of_kid'].split(" ")[0]==goal['goal_name'].split(" ")[0] and edu.get('post_graduation_destination')=="International" and not float(edu.get("user_target_corpus_post_graduation") or 0):
                                
                                print(f"Due to gap of more than 10% in graduation corpus, international post graduation of {edu['name_of_kid']} is deprioritized to Domestic.")
                                
                                for grad_info in graduation_details: 
                                    if grad_info['graduation_destination']=="Domestic" and grad_info['post_graduation_stream']==edu['post_graduation_stream']:
                                        
                                        edu['current_fees_of_post_graduation']=grad_info['current_fees_of_post_graduation']
                                        edu['post_graduation_destination']='Domestic' 
                                        goal['corpus_needed']=grad_info['current_fees_of_post_graduation']-sum([i.get('amount',0) for i in goal['sourced_from']])
                                        goal['target_corpus']=grad_info['current_fees_of_post_graduation']
                                        goal['depriorized']=True
                                        gap=goal['corpus_needed']
                                        break
                
                local_freed = dict(freed_sip)     # work on copies; commit only if achieved
                local_surplus = monthly_surplus
                local_liquid = liquid_pool

                if goal['goal_name'].split()[-1] in ('UG', 'PG', 'Marriage'):
                    gap, _ = apply_ssy_to_goal(goal, state, funded_from, current_year, end_year, ssy_tracker)
                gap_60 = gap * 0.6
                gap_40 = gap - gap_60
                # 1) Apply Lumpsumm 
                gap, local_liquid = apply_lumpsum_to_goal(gap_60, local_liquid, current_year, end_year, funded_from)
                print(f"funded_from1: {funded_from} and gap1: {gap}")
                gap=gap_40+gap 

                if gap > 0.1*round(float(goal["target_corpus"])) :  
                    # 2) Apply SIP from surplus
                    gap, local_surplus, local_freed = apply_surplus_sip_to_goal(gap, local_surplus, current_year, sip_end, funded_from, local_freed)
                    print(f"funded_from2: {funded_from} and gap2: {gap}")

                if gap > 0.1*round(float(goal["target_corpus"])):
                    # 3) Freed SIP  
                    gap, local_freed = apply_freed_sip_to_goal(gap, local_freed, current_year, sip_end, funded_from)
                    print(f"funded_from3: {funded_from} and gap3: {gap}")
                    
                if gap > 0.1*round(float(goal["target_corpus"])):
                    gap, local_liquid = apply_lumpsum_to_goal(gap, local_liquid, current_year, end_year, funded_from)
                    print(f"funded_from4: {funded_from} and gap4: {gap}")

            else: 

                if goal['goal_name'].split(" ")[-1]=='UG':

                    sfunded_from=copy.deepcopy(funded_from)
                    slocal_freed=copy.deepcopy(local_freed)     # work on copies; commit only if achieved
                    slocal_surplus=copy.deepcopy(local_surplus)
                    slocal_liquid=copy.deepcopy(local_liquid)
                    rap_60=gap*0.6
                    rap_40=gap*0.4
                
                    # 1) Apply SIP from surplus
                    rap, slocal_surplus, slocal_freed = apply_surplus_sip_to_goal(rap_60, slocal_surplus, current_year, end_year, sfunded_from, slocal_freed)
                    rap=rap_40+rap
                    
                    # 2) Freed SIP 
                    if rap > 0.1*round(float(goal["target_corpus"])) :  
                        rap, slocal_freed = apply_freed_sip_to_goal(rap, slocal_freed, current_year, end_year, sfunded_from) 
                    
                    # 3) Apply Lumpsumm
                    if rap > 0.1*round(float(goal["target_corpus"])):
                        rap, slocal_liquid = apply_lumpsum_to_goal(rap, slocal_liquid, current_year, end_year, sfunded_from)
                    
                    # Apply surplus
                    # if rap > 0.1*round(float(goal["target_corpus"])):
                    #     rap, slocal_surplus, slocal_freed = apply_surplus_sip_to_goal(rap, slocal_surplus, current_year, end_year, sfunded_from, slocal_freed)
                        
                    if rap > 0.1*round(float(goal["target_corpus"])):
                        
                        file=os.path.join(os.path.dirname(os.path.dirname(__file__)), 'College_Fees_Scrapper', 'default_graduation_fees.pkl')
                        with open(file, 'rb') as f:  
                            graduation_details=pickle.load(f) 
                        for edu in state['client_data']['education_planning']:
                            if edu['name_of_kid'].split(" ")[0]==goal['goal_name'].split(" ")[0] and edu.get('graduation_destination')=="International" and not float(edu.get("user_target_corpus_graduation") or 0):
                                print(f"Due to gap of more than 10% in education corpus, the internaional graduation of {edu['name_of_kid']} is deprioritized to Domestic.")
                                
                                for grad_info in graduation_details: 
                                    if grad_info['graduation_destination']=="Domestic" and grad_info['graduation_stream']==edu['graduation_stream']:

                                        edu['current_fees_of_graduation']=grad_info['current_fees_of_graduation']
                                        edu['graduation_destination']='Domestic' 
                                        goal['corpus_needed']=grad_info['current_fees_of_graduation']-sum([i.get('amount',0) for i in goal['sourced_from']])
                                        goal['target_corpus']=grad_info['current_fees_of_graduation']
                                        goal['depriorized']=True
                                        gap=goal['corpus_needed']
                                        break

                if g['goal_name'].split(" ")[-1]=='PG':

                    sfunded_from=copy.deepcopy(funded_from)
                    slocal_freed=copy.deepcopy(local_freed)     # work on copies; commit only if achieved
                    slocal_surplus=copy.deepcopy(local_surplus)
                    slocal_liquid=copy.deepcopy(local_liquid)
                    rap_60=gap*0.6 
                    rap_40=gap*0.4

                    # 1) Apply SIP from surplus
                    rap, slocal_surplus, slocal_freed = apply_surplus_sip_to_goal(rap_60, slocal_surplus, current_year, end_year, sfunded_from, slocal_freed)
                    rap=rap_40+rap 

                    if rap > 0.1*round(float(goal["target_corpus"])) :  
                        # 2) Freed SIP  
                        rap, slocal_freed = apply_freed_sip_to_goal(rap, slocal_freed, current_year, end_year, sfunded_from)

                    if rap > 0.1*round(float(goal["target_corpus"])):
                        # 1) Apply Lumpsumm 
                        rap, slocal_liquid = apply_lumpsum_to_goal(rap, slocal_liquid, current_year, end_year, sfunded_from)
                    
                    if rap > 0.1*round(float(goal["target_corpus"])):
                        file=os.path.join(os.path.dirname(os.path.dirname(__file__)), 'College_Fees_Scrapper', 'default_post_graduation_fees.pkl')
                        with open(file, 'rb') as f: 
                            graduation_details=pickle.load(f) 
                        for edu in state['client_data']['education_planning']:
                            if edu['name_of_kid'].split(" ")[0]==goal['goal_name'].split(" ")[0] and edu.get('post_graduation_destination')=="International" and not float(edu.get("user_target_corpus_post_graduation") or 0):
                                
                                print(f"Due to gap of more than 10% in education gap, international post graduation of {edu['name_of_kid']} is deprioritized to Domestic.")
                                
                                for grad_info in graduation_details: 
                                    if grad_info['post_graduation_destination']=="Domestic" and grad_info['post_graduation_stream']==edu['post_graduation_stream']:
                                        
                                        edu['current_fees_of_post_graduation']=grad_info['current_fees_of_post_graduation']
                                        edu['post_graduation_destination']='Domestic'
                                        goal['corpus_needed']=grad_info['current_fees_of_post_graduation']-sum([i.get('amount',0) for i in goal['sourced_from']])
                                        print(f"corpus_needed: {goal['corpus_needed']}")
                                        goal['target_corpus']=grad_info['current_fees_of_post_graduation']
                                        goal['depriorized']=True
                                        gap=goal['corpus_needed']
                                        break 
                
                funded_from = [] 
                local_freed = dict(freed_sip)     # work on copies; commit only if achieved
                local_surplus = monthly_surplus
                local_liquid = liquid_pool

                child_name = goal['goal_name'].split(" ")[0]
                goal_type = goal['goal_name'].split(" ")[-1]

                should_check_ssy = (goal_type in ('UG', 'PG', 'Marriage'))

                # Apply SSY first for UG/PG goals (long horizon)
                if should_check_ssy:
                  gap, ssy_details = apply_ssy_to_goal(goal=goal, state=state, funded_from=funded_from, current_year=current_year, end_year=end_year,ssy_tracker=ssy_tracker)
                  if ssy_details:
                      print(f"SSY details utilised for goal {goal['goal_name']}: {ssy_details}")                
                 
                gap_40=0 if goal['goal_name']=='Retirement' else gap*0.4    # retirement goal is first attempted to be fully covered by monthly surplus.
                gap_60=gap if goal['goal_name']=='Retirement' else gap*0.6

                # 1)  Surplus SIP
                gap, local_surplus, local_freed = apply_surplus_sip_to_goal(gap_60, local_surplus, current_year, sip_end, funded_from, local_freed)
                gap=gap+gap_40 

                # # 2) Freed SIP
                if gap > 0.1*round(float(goal["target_corpus"])):
                    gap, local_freed = apply_freed_sip_to_goal(gap, local_freed, current_year, sip_end, funded_from)
                    
                # 3 Lumpsum
                if gap > 0.1*round(float(goal["target_corpus"])): 
                    gap, local_liquid = apply_lumpsum_to_goal(gap, local_liquid, current_year, end_year, funded_from) 
                    
                #4 Surplus 
                if gap > 0.1*round(float(goal["target_corpus"])): 
                    gap, local_surplus, local_freed = apply_surplus_sip_to_goal(gap, local_surplus, current_year, sip_end, funded_from, local_freed)
                    
            # Accept a residual within tolerance for scheduling purposes only.
            # Education, retirement and loan closures have fixed deadlines.
            if gap <= 0.1 * goal["target_corpus"] or max_postpone == 0:
                goal["corpus_gap"] = max(0, gap)
                if postpone:
                    goal["requested_target_corpus"] = original_target
                    goal["note"] = {"type": "postponed", "postponed_years": postpone,
                                    "from_year": goal["target_year"], "to_year": end_year}
                    goal["filter"] = [{"type": "postponed"}]
                elif gap > 0.1 * goal["target_corpus"]:
                    goal["filter"] = [{"type": "partial_funded"}]
                goal["funded_from"].extend(funded_from)
                monthly_surplus, liquid_pool, freed_sip = local_surplus, local_liquid, local_freed
                achieved = True
                break

            if postpone == 0:
                first_attempt = (gap, local_surplus, local_liquid, local_freed, funded_from, copy.deepcopy(ssy_tracker))
            # else: try next postponement year -- this attempt failed, so undo
            # any SSY withdrawal it recorded (its funded_from is discarded too).
            ssy_tracker.clear()
            ssy_tracker.update(ssy_tracker_before_attempt)
        
        # print(f"freed_sip: {freed_sip}")
        if not achieved: 
            # A failed extension must not spend resources at a hypothetical
            # later date while reporting a gap at the requested deadline.
            goal["target_corpus"] = original_target
            goal["corpus_needed"] = original_need
            if first_attempt is not None:
                gap, local_surplus, local_liquid, local_freed, funded_from, ssy_tracker = first_attempt
                goal["funded_from"].extend(funded_from)
            else:
                gap, funded_from = original_need, []
                local_surplus, local_liquid, local_freed = monthly_surplus, liquid_pool, freed_sip
            goal['corpus_gap'] = gap  
            goal['filter']=[{'type': 'unfunded'}]
            monthly_surplus = local_surplus 
            liquid_pool = local_liquid 
            freed_sip = local_freed  
            EMI_allocation=False

        results.append(goal) 

    ESOP_GROWTH_RATE = 0.12
    ESOP_USABLE_CAP  = 0.60    
    esops_data = state['client_data'].get('investment_details', {}).get('esops', [])
    vested_esop_value = sum(e.get('vested_esops_value', 0) for e in esops_data)

    if vested_esop_value > 0:
       # Separate UG and PG education goals that still have a gap
       ug_gap_goals = [g for g in results if g['goal_name'].split(" ")[-1] == 'UG'
                        and g.get('corpus_gap', 0) > 0
                        and any(f.get('type') in ('partial_funded', 'unfunded') for f in g.get('filter', []))]
       pg_gap_goals = [g for g in results if g['goal_name'].split(" ")[-1] == 'PG'
                        and g.get('corpus_gap', 0) > 0
                        and any(f.get('type') in ('partial_funded', 'unfunded') for f in g.get('filter', []))]
       esop_remaining_usable = vested_esop_value * ESOP_USABLE_CAP  # 60% cap applied ONCE

       for goal in ug_gap_goals + pg_gap_goals:
            if esop_remaining_usable <= 0:
                break

            years_to_goal = goal['target_year'] - current_year
            if years_to_goal <= 0:
                continue

            usable_esop_fv = round(calculate_future_value(esop_remaining_usable, ESOP_GROWTH_RATE, years_to_goal))

            amount_to_apply = min(usable_esop_fv, goal['corpus_gap'])
            if amount_to_apply <= 0:
                continue

            pv_of_used = amount_to_apply / ((1 + ESOP_GROWTH_RATE) ** years_to_goal)
            goal['corpus_gap'] = round(goal['corpus_gap'] - amount_to_apply)
            goal['funded_from'].append({
                'type': 'esop_funds',
                'source': 'Vested ESOPs',
                'from_year': current_year,
                'to_year': goal['target_year'],
                'vested_value_today': round(vested_esop_value),
                'usable_esop_today': round(vested_esop_value * ESOP_USABLE_CAP),
                'usable_esop_fv_at_goal': usable_esop_fv,
                'pv_allocated_today': round(pv_of_used),
                'fv_contribution': round(amount_to_apply),
                'amount_used': round(amount_to_apply),
                'rate': f"{ESOP_GROWTH_RATE * 100:.1f}%",
                'growth_rate': ESOP_GROWTH_RATE,
                'years_to_goal': years_to_goal
            })

            esop_remaining_usable = max(0, esop_remaining_usable - pv_of_used)

            if goal['corpus_gap'] <= 0.1 * goal['target_corpus']:
                goal['filter'] = [{'type': 'mostly_funded'}]

            print(f"ESOP applied {round(amount_to_apply)} to {goal['goal_name']}. Remaining usable ESOP (PV): {round(esop_remaining_usable)}")

    # ======================== RSU PORTFOLIO VALUATION & GOAL FUNDING ========================
    investment_details = state['client_data'].get('investment_details', {})
    RSU_GROWTH_RATE = get_rsu_growth_rate(investment_details)
    RSU_USABLE_CAP  = 0.60

    rsu_data = investment_details.get('rsu', [])
    rsu_portfolio = []

    if rsu_data:
        try:
            market_df = load_rsu_market_data()
        except FileNotFoundError:
            market_df = None
            print("RSU: market data Parquet not found — skipping RSU valuation. Run generate_rsu_parquet() first.")

        if market_df is not None:
            for rsu_entry in rsu_data:
                ticker = rsu_entry.get('ticker', '').upper()
                vesting_schedule = rsu_entry.get('vesting_schedule', [])
                if not ticker or not vesting_schedule:
                    continue

                ticker_row = market_df[market_df['ticker'] == ticker]
                if ticker_row.empty:
                    print(f"RSU: ticker {ticker} not found in market data — skipped")
                    continue

                price_usd  = float(ticker_row.iloc[0]['price_usd'])
                usd_to_inr = float(ticker_row.iloc[0]['usd_to_inr_rate'])
                sorted_sched = sorted(vesting_schedule, key=lambda x: int(x['year']))

                # --- Build per-tranche details with projected prices ---
                tranche_details = []
                prev_price_per_share_inr = None

                for i, tranche in enumerate(sorted_sched):
                    vest_year = int(tranche['year'])
                    no_shares = tranche['no_shares']

                    if i == 0:
                        price_per_share_inr = price_usd * usd_to_inr
                    else:
                        years_gap = vest_year - int(sorted_sched[i - 1]['year'])
                        price_per_share_inr = prev_price_per_share_inr * ((1 + RSU_GROWTH_RATE) ** years_gap)

                    tranche_value = round(price_per_share_inr * no_shares, 2)
                    tranche_details.append({
                        'year': vest_year,
                        'no_shares': no_shares,
                        'price_per_share_inr': round(price_per_share_inr, 2),
                        'tranche_value_inr': tranche_value
                    })
                    prev_price_per_share_inr = price_per_share_inr

                # Amount available today = first tranche only
                amount_available_today = tranche_details[0]['tranche_value_inr']
                total_rsu_value = round(sum(t['tranche_value_inr'] for t in tranche_details), 2)

                # ASCII-only log line (Windows cp1252 / uvicorn can choke on ₹ U+20B9)
                print(
                    f"RSU ({ticker}): total portfolio value = INR {total_rsu_value:,.2f} "
                    f"| available today = INR {amount_available_today:,.2f}"
                )

                # --- RSU usage tracker (tracks remaining usable across goals) ---
                # Keyed by goal target_year: cumulative vested value up to that year × usable cap
                rsu_used_tracker = {}   # goal_name -> amount used
                rsu_remaining_by_pool = {}  # vest_year_cutoff -> remaining usable

                def get_rsu_usable_by_year(cutoff_year):
                    """Sum of tranche values vesting on or before cutoff_year, capped at RSU_USABLE_CAP."""
                    cumulative = sum(t['tranche_value_inr'] for t in tranche_details if t['year'] <= cutoff_year)
                    return round(cumulative * RSU_USABLE_CAP, 2)

                # Shared tracker: how much usable RSU has been consumed so far across all goals
                rsu_consumed = 0.0

                # --- Apply to UG/PG goals with gaps ---
                ug_gap_goals_rsu = [g for g in results
                                    if g['goal_name'].split(" ")[-1] == 'UG'
                                    and g.get('corpus_gap', 0) > 0
                                    and any(f.get('type') in ('partial_funded', 'unfunded')
                                            for f in g.get('filter', []))]
                pg_gap_goals_rsu = [g for g in results
                                    if g['goal_name'].split(" ")[-1] == 'PG'
                                    and g.get('corpus_gap', 0) > 0
                                    and any(f.get('type') in ('partial_funded', 'unfunded')
                                            for f in g.get('filter', []))]

                for goal in ug_gap_goals_rsu + pg_gap_goals_rsu:
                    goal_year = goal['target_year']
                    years_to_goal = goal_year - current_year
                    if years_to_goal <= 0:
                        continue

                    # Usable pool = tranches vesting on or before goal year, minus what's already consumed
                    total_usable_by_goal_year = get_rsu_usable_by_year(goal_year)
                    rsu_available_for_goal = max(0, total_usable_by_goal_year - rsu_consumed)

                    if rsu_available_for_goal <= 0:
                        continue

                    amount_to_apply = min(rsu_available_for_goal, goal['corpus_gap'])
                    if amount_to_apply <= 0:
                        continue

                    draw_start = rsu_consumed
                    years_used = rsu_years_utilized_for_draw(
                        tranche_details,
                        goal_year,
                        draw_start,
                        amount_to_apply,
                        RSU_USABLE_CAP,
                    )
                    years_label = ", ".join(str(y) for y in years_used) if years_used else None

                    goal['corpus_gap'] = round(goal['corpus_gap'] - amount_to_apply)
                    rsu_consumed = round(rsu_consumed + amount_to_apply, 2)
                    rsu_used_tracker[goal['goal_name']] = round(amount_to_apply, 2)

                    goal['funded_from'].append({
                        'type': 'rsu_funds',
                        'source': f"RSU ({rsu_entry.get('company_name', ticker)})",
                        'ticker': ticker,
                        'amount_available_today': round(amount_available_today),
                        'cumulative_usable_by_goal_year': round(total_usable_by_goal_year),
                        'amount_used': round(amount_to_apply),
                        'fv_contribution': round(amount_to_apply),
                        'rsu_years_utilized': years_used,
                        'rsu_years_utilized_label': years_label,
                        'rate': f"{RSU_GROWTH_RATE * 100:.1f}%",
                        'rsu_consumed_so_far': round(rsu_consumed),
                        'years_to_goal': years_to_goal
                    })

                    if goal['corpus_gap'] <= 0.1 * goal['target_corpus']:
                        goal['filter'] = [{'type': 'mostly_funded'}]

                rsu_portfolio.append({
                    'company_name': rsu_entry.get('company_name', ticker),
                    'ticker': ticker,
                    'price_usd_today': price_usd,
                    'usd_to_inr_rate': usd_to_inr,
                    'amount_available_today': round(amount_available_today),
                    'total_rsu_value_inr': total_rsu_value,
                    'tranches': tranche_details,
                    'rsu_used_tracker': rsu_used_tracker,
                    'rsu_total_consumed': round(rsu_consumed),
                    'rsu_remaining': max(0.0, round(total_rsu_value * RSU_USABLE_CAP - rsu_consumed, 2))
                })
    for goal in results:
        _report_gap(goal, monthly_surplus, current_year)
    key_to_remove=[]
    for freed in freed_sip:
        if freed>=retirement_year:
            key_to_remove.append(freed) 
    
    for key in key_to_remove:
        freed_sip.pop(key)

    # print(f"freed_sip afterwards: {freed_sip}")

    fund_allocation={
        "goals": results,
        "ending_monthly_surplus": monthly_surplus,
        "ending_liquid_pool": liquid_pool,
        "ending_freed_sip_schedule": freed_sip,
        "deficit_coverage": deficit_coverage,
        # Held back from ending_liquid_pool; smaller than needed when savings run out.
        "deficit_reserve": deficit_reserve,
        "deficit_reserve_needed": deficit_reserve_needed,
        "rsu_portfolio": rsu_portfolio,
        "ssy_tracker": ssy_tracker,
        # Display-only: each SSY account projected to maturity. Read by the
        # plan deck; nothing in the workflow reads it.
        "ssy_projection": project_ssy_accounts(state, ssy_tracker, results),
    }

    if state['loans_exist'] == True:
        EMI_allocation = True   # trigger prepayment whenever loans exist; plan_prepayments sources cash from multiple streams

    print(f"Goal Allocation: {fund_allocation}\n") 
    print("--------------------------"*6)
    
    return {'goal_funding': [fund_allocation], 'EMI_allocation': EMI_allocation, 'at_optimal': False } 


from pprint import pprint
from Financial_Planning.Loan_Prepayment.engine import run_prepayment_engine, is_loan_closure_goal
from Financial_Planning.Loan_Prepayment import config as prepayment_config


def _empty_liability_result(state) -> dict:
    return {
        'per_loan': [], 'freed_timeline': {}, 'allocated_monthly_surplus': 0.0,
        'allocated_lump_sum': 0.0, 'assumptions': {}, 'unused_monthly_surplus': state.get('monthly_surplus', 0.0)
    }


def _financial_summary_row(client_data: dict) -> dict:
    fs = (client_data.get('investment_details') or {}).get('financial_summary') or {}
    if isinstance(fs, list):
        fs = fs[0] if fs else {}
    return fs if isinstance(fs, dict) else {}


def _fnum(value) -> float:
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def plan_prepayments(state: ClientState):
    """
    Loan prepayment planning: thin adapter around the deterministic prepayment engine
    (Financial_Planning/Loan_Prepayment, plan 0011, Armstrong Capital final-logic spec).

    - Builds the engine inputs from state (income, essential expenses, emergency fund, and the
      liquid pool / monthly surplus / freed SIPs left AFTER the first plan_goals run, so money
      assigned to goals is never reused for prepayment).
    - Calls run_prepayment_engine (pure, no LLM). The engine compares no extra payment, immediate,
      deferred, recurring and hybrid schedules and protects the emergency reserve, affordability
      and near-term goals.
    - Maps the result onto the existing `liability_allocation` shape (legacy keys kept) plus an
      `engine` sub-dict, and returns `loan_prepayment_engine`.
    - Goal safeguard (K2): if a post-retirement goal is unfunded the engine is still run for a
      complete output, but every loan is `no_extra_payment` (reason post_retirement_goal_unfunded).

    Runs exactly once per plan (see check_for_pre_payment).
    """
    print("\n" + "=" * 120)
    print("NODE: plan_prepayments (deterministic prepayment engine)")
    print("=" * 120)

    # deep copy to avoid mutating original state
    client_data = copy.deepcopy(state['client_data'])
    liabilities = copy.deepcopy(client_data.get('liabilities', []))

    # Early return if no liabilities exist
    if not liabilities or len(liabilities) == 0:
        print("\n[DEBUG] No liabilities found. Skipping prepayment planning.\n")
        final_output = {
            'liability_allocation': [{
                'per_loan': [],
                'freed_timeline': {},
                'allocated_monthly_surplus': 0.0,
                'allocated_lump_sum': 0.0,
                'assumptions': {},
                'unused_monthly_surplus': state.get('monthly_surplus', 0.0)
            }],
            'freed_timeline': [{}],
            'used_monthly_surplus': [0.0],
            'used_liquid_surplus': [0.0],
            'EMI_allocated': False,
            'loan_prepayed_times': state.get('loan_prepayed_times', 0),
            'unused_monthly_surplus': [state.get('monthly_surplus', 0.0)]
        }
        pprint(final_output, sort_dicts=False)
        return final_output

    today = date.today()
    client_info = client_data.get('client_data', {})
    retirement_age = int(client_info.get('retirement_age', 60))
    client_age = int(client_info.get('client_age', 35))
    retirement_year = today.year + (retirement_age - client_age)

    # ------------------------------------------------------------------
    # Goal safeguard (K2): no prepayment if any post-retirement goal is unfunded
    # ------------------------------------------------------------------
    last_goal_funding = state['goal_funding'][-1]
    post_retirement_unfunded = [
        g for g in last_goal_funding.get('goals', [])
        if g.get('target_year', 0) > retirement_year
        and not is_loan_closure_goal(g)
        and float(g.get('corpus_gap', g.get('corpus_needed', 0)) or 0) > 0
    ]
    guard_reason = 'post_retirement_goal_unfunded' if post_retirement_unfunded else None
    if guard_reason:
        print(f"[INFO] Goal safeguard: {len(post_retirement_unfunded)} unfunded post-retirement goal(s) "
              f"-> no additional payment will be recommended.")

    fs = _financial_summary_row(client_data)
    ending_monthly_surplus = _fnum(last_goal_funding.get('ending_monthly_surplus', 0))
    ending_liquid_pool = _fnum(last_goal_funding.get('ending_liquid_pool', 0))
    inputs = {
        'liabilities': liabilities,
        'income': _fnum(fs.get('monthly_salary')) + _fnum(fs.get('other_income(rental/interest/other)')),
        'essential_expenses': (_fnum(fs.get('monthly_expenses_excl_emis'))
                               + _fnum(fs.get('miscellaneous_kids_education_expenses_monthly'))),
        'existing_emergency_fund': _fnum(fs.get('emergency_fund_maintained')),
        'ending_liquid_pool': ending_liquid_pool,
        # plan_goals has already set savings aside for a deficit. Passing it on
        # would charge the remaining pool for the same bills twice.
        'ending_monthly_surplus': max(0.0, ending_monthly_surplus),
        'surplus_after_emis': True,
        'whole_year_sips': True,
        # Future releases can be allocated again in the second goal pass.
        # Do not also spend them on prepayments without reserving them first.
        'ending_freed_sip_schedule': {},
        'goals': last_goal_funding.get('goals', []),
        'liquid_assets': state.get('liquid_assets', []) or [],
        'today': today,
        'guard_reason': guard_reason,
    }

    loan_prepayed_times = state.get('loan_prepayed_times', 0) + 1

    try:
        engine_out = run_prepayment_engine(inputs)
    except Exception as e:  # never crash the plan: fall back to the no-prepayment baseline
        print(f"[ERROR] Loan prepayment engine failed: {e!r}. Falling back to the baseline (no extra payment).")
        baseline_result = copy.deepcopy(state['liability_allocation'][0]) if state.get('liability_allocation') \
            else _empty_liability_result(state)
        engine_out = {'error': str(e), 'recommended_strategy': 'no_extra_payment'}
        baseline_result['engine'] = engine_out
        return {
            'liability_allocation': [baseline_result],
            'freed_timeline': [baseline_result.get('freed_timeline', {})],
            'used_monthly_surplus': [0.0],
            'used_liquid_surplus': [0.0],
            'EMI_allocated': False,
            'loan_prepayed_times': loan_prepayed_times,
            'unused_monthly_surplus': [state.get('monthly_surplus', 0.0)],
            'loan_prepayment_engine': engine_out,
        }

    # ------------------------------------------------------------------
    # Map engine output to the legacy per_loan shape (deck adapter, choose_optimal_strategy)
    # ------------------------------------------------------------------
    per_loan_results = []
    for p in engine_out['per_loan']:
        outcome = p['outcome']
        payments = [e for e in p['schedule'] if (e.get('amount') or 0) > 0]
        strategy = p['strategy']
        per_loan_results.append({
            "type": p['type'],
            "loan_score": (p.get('priority') or {}).get('score'),          # 0-100 (spec section 4)
            "baseline_months": outcome['baseline_months'],
            "baseline_close_date": outcome['baseline_close_date'],
            "accelerated_months": outcome['new_months'],
            "accelerated_close_date": outcome['new_close_date'],
            "interest_saved": float(outcome['interest_saved'] or 0.0),
            "avg_monthly_extra_applied": 0.0,                               # discrete payments, no EMI top-up (B8)
            "lump_sum_applied": float(sum(e['amount'] for e in payments if e['month'] == 0)),
            "freed_by_year": {k: float(v) for k, v in (p.get('freed_by_year') or {}).items()},
            "freed_sip_utilized": 0.0,
            "allocation_method_monthly": strategy,
            "allocation_method_lump": strategy,
            "penalty_expires_in_months": p.get('penalty_expires_in_months'),
            # new keys (plan 0011)
            "strategy": strategy,
            "treatment": p['treatment'],
            "revised_emi": outcome['revised_emi'],
            "prepayment_schedule": [{"date": e['date'], "month": e['month'], "amount": float(e['amount']),
                                     "reason": e['reason']} for e in payments],
            "future_prepayments_total": float(sum(e['amount'] for e in payments if e['month'] > 0)),
            "status": p['status'],
            "reason": p['reason'],
        })

    totals = engine_out['totals']
    allocated_monthly = float(totals['allocated_monthly_surplus'])
    allocated_lump = float(totals['allocated_lump_sum'])
    unused_monthly_surplus = max(0.0, ending_monthly_surplus - allocated_monthly)

    result = {
        "per_loan": per_loan_results,
        "freed_timeline": dict(engine_out['freed_timeline']),
        "allocated_monthly_surplus": allocated_monthly,
        "allocated_lump_sum": allocated_lump,
        "freed_sip_utilized_total": 0.0,
        "cascade_schedule": {},
        "assumptions": {
            "today": today.isoformat(),
            "monthly_budget_today": allocated_monthly,
            "liquid_pool_available": ending_liquid_pool,
            "simulation": "loan_prepayment_engine_v1",
            "spec": "Armstrong_Capital_Loan_Prepayment_Engine_Final_Logic",
        },
        "unused_monthly_surplus": float(unused_monthly_surplus),
        "engine": engine_out,
    }

    print(f"Affordability            : {engine_out['affordability'].get('status')} "
          f"(EMI ratio {engine_out['affordability'].get('emi_ratio')})")
    print(f"Allocated lump sum       : {allocated_lump:,.2f}")
    print(f"Allocated monthly surplus: {allocated_monthly:,.2f}")
    print(f"Freed timeline           : {result['freed_timeline']}")
    for loan in per_loan_results:
        print(f"  - {loan['type']}: score={loan['loan_score']} | strategy={loan['strategy']} "
              f"({loan['treatment']}) | reason={loan['reason']} | payments={len(loan['prepayment_schedule'])} | "
              f"months {loan['baseline_months']} -> {loan['accelerated_months']} | "
              f"interest saved={loan['interest_saved']:.2f}")
    print("=" * 120 + "\n")

    return {
        'liability_allocation': [result],
        'freed_timeline': [result['freed_timeline']],
        'used_monthly_surplus': [allocated_monthly],
        'used_liquid_surplus': [allocated_lump],
        'EMI_allocated': True,
        'loan_prepayed_times': loan_prepayed_times,
        'unused_monthly_surplus': [result['unused_monthly_surplus']],
        'loan_prepayment_engine': engine_out,
    }


def _goal_shortfalls(goal_scenario: dict) -> list:
    """[{goal_name, target_year, corpus_gap}] for goals with a gap; loan-closure goals excluded (K1)."""
    rows = []
    for g in (goal_scenario or {}).get('goals', []) or []:
        if is_loan_closure_goal(g):
            continue
        gap = _fnum(g.get('corpus_gap'))
        if gap > 0:
            rows.append({'goal_name': g.get('goal_name'), 'target_year': g.get('target_year'), 'corpus_gap': gap})
    return rows


def _goals_short(goal_scenario: dict) -> dict:
    """{(goal_name, target_year): goal_name} for goals marked postponed / unfunded."""
    out = {}
    for g in (goal_scenario or {}).get('goals', []) or []:
        if is_loan_closure_goal(g):
            continue
        for allocation in g.get('filter') or []:
            if isinstance(allocation, dict) and allocation.get('type') in ('postponed', 'unfunded'):
                out[(g.get('goal_name'), g.get('target_year'))] = g.get('goal_name')
                break
    return out


def choose_optimal_strategy(state):
    """
    Decide between the single prepayment scenario and the no-prepayment baseline (plan 0011, B7).

    goal_funding[0] / liability_allocation[0] are the baseline (no prepayment).
    goal_funding[-1] / liability_allocation[-1] are the plan after the prepayment engine ran and
    plan_goals recalculated goal funding.

    The prepayment scenario is rejected, and the baseline returned, when it harms goals
    (spec sections 1 and 11), ignoring loan-closure goals:
      (a) a goal is postponed / unfunded in the scenario but not in the baseline, or
      (b) the total corpus gap grows by more than GOAL_GAP_TOLERANCE.

    Returns optimal_goal_allocation, optimal_loan_allocation, final_unused_monthly_surplus,
    at_optimal, optimization_score (total economic benefit), selected_scenario_index
    (0 = prepayment scenario, -1 = baseline) and the updated loan_prepayment_engine.
    """
    print("--------------------------"*6)
    print("\n")
    print("Node: choose_optimal_strategy \n")
    print("Choosing an optimal strategy... \n")

    goal_funding = state['goal_funding']
    liability_allocation = state.get('liability_allocation') or []
    baseline_goals = goal_funding[0]
    baseline_loans = liability_allocation[0] if liability_allocation else _empty_liability_result(state)

    # No prepayment scenario ran (no loans): the baseline is the plan
    if len(goal_funding) < 2 or len(liability_allocation) < 2:
        optimal_goal_alloc = goal_funding[-1]
        return {
            'optimal_goal_allocation': optimal_goal_alloc,
            'loan_closure_at_retirement': _selected_closures(optimal_goal_alloc),
            'optimal_loan_allocation': baseline_loans,
            'final_unused_monthly_surplus': optimal_goal_alloc['ending_monthly_surplus'],
            'at_optimal': True,
        }

    scenario_goals = goal_funding[-1]
    scenario_loans = liability_allocation[-1]
    engine = copy.deepcopy(scenario_loans.get('engine') or state.get('loan_prepayment_engine') or {})

    before = _goal_shortfalls(baseline_goals)
    after = _goal_shortfalls(scenario_goals)
    gap_before = sum(r['corpus_gap'] for r in before)
    gap_after = sum(r['corpus_gap'] for r in after)
    gap_increase = gap_after - gap_before

    short_before = _goals_short(baseline_goals)
    short_after = _goals_short(scenario_goals)
    baseline_names_short = set(short_before.values())
    baseline_keys = {(g.get('goal_name'), g.get('target_year')) for g in baseline_goals.get('goals', []) or []}
    goals_newly_short = []
    for key, name in short_after.items():
        if key in short_before:
            continue
        if key not in baseline_keys and name in baseline_names_short:
            continue      # same goal, already short in the baseline under a different target year
        goals_newly_short.append({'goal_name': name, 'target_year': key[1]})

    prepaid_any = any((l.get('strategy') or 'no_extra_payment') != 'no_extra_payment'
                      for l in scenario_loans.get('per_loan', []))
    harmed = prepaid_any and (bool(goals_newly_short) or gap_increase > prepayment_config.GOAL_GAP_TOLERANCE)

    engine['goals'] = {'before': before, 'after': after}

    if harmed:
        print(f"[INFO] Prepayment scenario rejected: goals newly short={goals_newly_short}, "
              f"gap increase={gap_increase:,.0f}. Returning the no-prepayment baseline.")
        rejected_by_loan = {str(l.get('type')): l.get('strategy') for l in scenario_loans.get('per_loan', [])}
        engine['recommended_strategy'] = 'no_extra_payment'
        engine['goal_safeguard_rejection'] = {
            'rejected_strategy_by_loan': rejected_by_loan,
            'goals_newly_short': goals_newly_short,
            'gap_increase': gap_increase,
        }
        engine['goals'] = {'before': before, 'after': before, 'after_rejected_schedule': after}
        optimal_loan = copy.deepcopy(baseline_loans)
        for entry in optimal_loan.get('per_loan', []):
            entry['strategy'] = 'no_extra_payment'
            entry['treatment'] = None
            entry['reason'] = 'rejected: reduced goal funding'
            entry['prepayment_schedule'] = []
            entry['future_prepayments_total'] = 0.0
        optimal_loan['engine'] = engine
        optimal_goal = baseline_goals
        optimal_score = 0.0
        optimal_index = -1
    else:
        engine.setdefault('goal_safeguard_rejection', None)
        optimal_loan = {**scenario_loans, 'engine': engine}
        optimal_goal = scenario_goals
        optimal_score = _fnum((engine.get('totals') or {}).get('total_economic_benefit'))
        optimal_index = 0

    print(f"Selected scenario index: {optimal_index} (0 = prepayment scenario, -1 = baseline)")
    print("--------------------------"*6)
    return {
        'optimal_goal_allocation': optimal_goal,
        'loan_closure_at_retirement': _selected_closures(optimal_goal),
        'optimal_loan_allocation': optimal_loan,
        'final_unused_monthly_surplus': optimal_goal['ending_monthly_surplus'],
        'at_optimal': True,
        'optimization_score': optimal_score,
        'selected_scenario_index': optimal_index,
        'loan_prepayment_engine': engine,
    }

"""
Run the Armstrong LangGraph financial planning workflow from this repo.

Requires repo root on sys.path and cwd = repo root so Financial_Planning/* data paths resolve.
"""

from __future__ import annotations

import json
import os
import sys
from copy import deepcopy
from pathlib import Path

from stdio_utf8 import force_utf8_stdio

REPO_ROOT = Path(__file__).resolve().parent.parent


class FinancialPlanDependencyError(RuntimeError):
    """Raised when LangGraph / LangChain stack is not installed in the active Python env."""


def ensure_fp_runtime() -> None:
    force_utf8_stdio()
    os.chdir(str(REPO_ROOT))
    root = str(REPO_ROOT)
    if root not in sys.path:
        sys.path.insert(0, root)


def build_ssy_summary_preview(oga: dict) -> list[dict]:
    """
    Build SSY Tracker rows for the plan review UI (matches Armstrong index.html ssy_summary).
    """
    if not isinstance(oga, dict):
        return []

    tracker = oga.get("ssy_tracker")
    if not isinstance(tracker, dict):
        tracker = {}

    total_fv_by_child: dict[str, float] = {}
    for g in oga.get("goals") or []:
        if not isinstance(g, dict):
            continue
        for f in g.get("funded_from") or []:
            if not isinstance(f, dict) or f.get("type") != "ssy_funds":
                continue
            source = str(f.get("source") or "")
            child = source.replace("SSY account of ", "").strip()
            if not child:
                continue
            tfv = f.get("total_ssy_fv")
            if tfv is not None:
                try:
                    total_fv_by_child[child] = max(
                        total_fv_by_child.get(child, 0.0), float(tfv)
                    )
                except (TypeError, ValueError):
                    pass

    rows: list[dict] = []
    for child_name, data in tracker.items():
        if not isinstance(data, dict):
            continue
        remaining = float(data.get("remaining_balance") or 0)
        maturity_year = data.get("maturity_year")
        total_fv = data.get("total_fv") or total_fv_by_child.get(child_name)
        locked = data.get("locked")
        if locked is None:
            locked = remaining > 0
        rows.append(
            {
                "child_name": child_name,
                "total_fv": total_fv,
                "total_withdrawn": data.get("total_withdrawn", 0),
                "remaining_balance": remaining,
                "maturity_year": maturity_year,
                "locked": bool(locked),
            }
        )
    return rows


def _build_spouse_preview(client_payload: dict) -> dict | None:
    inner = client_payload.get("client_data") or {}
    spouse = inner.get("spouse")
    if isinstance(spouse, dict) and (spouse.get("spouse_name") or spouse.get("spouse_dob")):
        return dict(spouse)

    name = inner.get("spouse_name")
    dob = inner.get("spouse_dob")
    if not name and not dob:
        return None
    return {"spouse_name": name, "spouse_dob": dob}


def _marriage_funding_status(goal: dict) -> str:
    gap = goal.get("corpus_gap")
    if gap is None:
        gap = goal.get("corpus_needed")
    try:
        gap_f = float(gap) if gap is not None else None
    except (TypeError, ValueError):
        gap_f = None
    funded_from = goal.get("funded_from") or []
    if gap_f is not None and gap_f <= 0:
        return "funded"
    if funded_from:
        return "partial"
    return "not_funded"


def _build_marriage_goals_preview(state: dict, client_payload: dict) -> list[dict]:
    financial_goals = client_payload.get("financial_goals") or []
    raw_lookup = {
        g["goal_name"]: g.get("capital_required_today", 0)
        for g in financial_goals
        if isinstance(g, dict) and g.get("goal_name")
    }

    rows: list[dict] = []
    oga = state.get("optimal_goal_allocation") or {}
    for goal in oga.get("goals") or []:
        if not isinstance(goal, dict):
            continue
        goal_name = str(goal.get("goal_name", "")).strip()
        if not any(word in goal_name.lower() for word in ("marriage", "wedding")):
            continue
        child_name = goal_name.rsplit(" ", 1)[0]
        rows.append(
            {
                "goal_name": goal_name,
                "child_name": child_name,
                "target_year": goal.get("target_year"),
                "current_cost": raw_lookup.get(goal_name, 0),
                "future_cost": goal.get("target_corpus") or goal.get("corpus_needed"),
                "status": _marriage_funding_status(goal),
            }
        )

    if rows:
        return rows

    for g in financial_goals:
        if not isinstance(g, dict):
            continue
        goal_name = str(g.get("goal_name", ""))
        if not any(word in goal_name.lower() for word in ("marriage", "wedding")):
            continue
        child_name = goal_name.rsplit(" ", 1)[0] if goal_name.lower().endswith("marriage") else goal_name
        rows.append(
            {
                "goal_name": goal_name,
                "child_name": child_name,
                "target_year": g.get("target_year"),
                "current_cost": g.get("capital_required_today"),
                "future_cost": None,
                "status": "not_funded",
            }
        )
    return rows


def _build_real_estate_preview(client_payload: dict) -> list[dict]:
    inv = client_payload.get("investment_details") or {}
    items = inv.get("real_estate_investment") or []
    return [dict(x) for x in items if isinstance(x, dict)]


def _education_funding_status(goal: dict) -> str:
    gap = goal.get("final_gap")
    if gap is None:
        gap = goal.get("corpus_gap")
    try:
        gap_f = float(gap) if gap is not None else None
    except (TypeError, ValueError):
        gap_f = None
    funded_from = goal.get("funded_from") or []
    if gap_f is not None and gap_f <= 0:
        return "funded"
    if funded_from:
        return "partial"
    return "not_funded"


def _education_goal_side(goal_name: str) -> str | None:
    parts = str(goal_name or "").split()
    if len(parts) < 2 or parts[1] not in ("UG", "PG"):
        return None
    return parts[1]


def _normalize_destination_label(raw) -> str | None:
    if raw is None:
        return None
    normalized = str(raw).strip().lower()
    if normalized == "domestic":
        return "Domestic"
    if normalized == "international":
        return "International"
    return None


def _education_destination_for_goal(goal: dict, goal_name: str, client_payload: dict) -> str | None:
    side = _education_goal_side(goal_name)
    if side is None:
        return None

    from_goal = _normalize_destination_label(goal.get("destination"))
    if from_goal:
        return from_goal

    parts = str(goal_name or "").split()
    child_name = parts[0] if parts else ""
    summary = client_payload.get("education_planning_summary") or []
    if not isinstance(summary, list):
        return None
    for entry in summary:
        if not isinstance(entry, dict):
            continue
        if str(entry.get("name") or "").strip() != child_name:
            continue
        if str(entry.get("type") or "").strip().upper() != side:
            continue
        from_summary = _normalize_destination_label(entry.get("destination"))
        if from_summary:
            return from_summary
    return None


def _education_goal_start_end(
    goal_name: str,
    targets_by_child: dict,
) -> tuple[int | None, int | None]:
    """
    Education goals are named '{child} UG ...' / '{child} PG ...' (see allocations_nodes).
    Second token is UG/PG even when stream/destination suffix follows, e.g.
    'Ishita UG (MBBS, Domestic)'.
    """
    parts = str(goal_name or "").split()
    if len(parts) < 2 or parts[1] not in ("UG", "PG"):
        return None, None
    targets = targets_by_child.get(parts[0]) if isinstance(targets_by_child, dict) else None
    if not isinstance(targets, dict):
        return None, None
    if parts[1] == "UG":
        start = targets.get("ug_start_year")
        end = targets.get("ug_end_year") or targets.get("ug_target_year")
        return start, end
    start = targets.get("pg_start_year") or targets.get("pg_target_year")
    end = targets.get("pg_end_year") or targets.get("pg_program_end_year")
    return start, end


def _build_education_planning_preview(state: dict, client_payload: dict) -> list[dict]:
    """Per-child UG/PG costs and funding from education_planning_summary (post Make Plan)."""
    cd = client_payload if isinstance(client_payload, dict) else {}
    summary = cd.get("education_planning_summary") or []
    if not isinstance(summary, list) or not summary:
        return []

    inner = cd.get("client_data") or {}
    children = inner.get("children") or []
    dob_map = {
        str(c.get("child_name")): c.get("child_dob")
        for c in children
        if isinstance(c, dict) and c.get("child_name")
    }
    targets_map = cd.get("education_target_years_by_child") or {}

    allocations = {
        g["goal_name"]: g for g in (state.get("optimal_goal_allocation") or {}).get("goals") or []
        if isinstance(g, dict) and g.get("goal_name") and g.get("corpus_gap") is not None
    }
    blocks: dict[str, dict] = {}
    for goal in summary:
        if not isinstance(goal, dict):
            continue
        name = str(goal.get("name") or "").strip()
        gtype = goal.get("type")
        if not name or gtype not in ("UG", "PG"):
            continue
        if name not in blocks:
            row: dict = {"child_name": name, "dob": dob_map.get(name)}
            t = targets_map.get(name) if isinstance(targets_map, dict) else None
            if isinstance(t, dict):
                row.update(t)
            blocks[name] = row
        side = "ug" if gtype == "UG" else "pg"
        blocks[name][f"{side}_stream"] = goal.get("stream")
        blocks[name][f"{side}_destination"] = goal.get("destination")
        blocks[name][f"{side}_current_cost"] = goal.get("current_cost")
        blocks[name][f"{side}_future_cost"] = goal.get("future_cost")
        allocated = allocations.get(f"{name} {gtype}")
        if allocated:
            goal = {**goal, "final_gap": allocated["corpus_gap"],
                    "funded_from": allocated.get("funded_from") or goal.get("funded_from")}
        blocks[name][f"{side}_corpus_gap"] = goal.get("final_gap")
        blocks[name][f"{side}_target_year"] = goal.get("target_year")
        blocks[name][f"{side}_status"] = _education_funding_status(goal)

    return list(blocks.values())


def _build_education_targets_preview(state: dict, client_payload: dict) -> list[dict]:
    cd = client_payload if isinstance(client_payload, dict) else {}
    by_child = cd.get("education_target_years_by_child")
    if isinstance(by_child, dict) and by_child:
        rows: list[dict] = []
        for child_name, targets in by_child.items():
            if not isinstance(targets, dict):
                continue
            rows.append({"child_name": child_name, **targets})
        return rows

    summary = cd.get("education_planning_summary") or []
    if not isinstance(summary, list):
        return []

    seen: set[str] = set()
    rows = []
    for goal in summary:
        if not isinstance(goal, dict) or goal.get("type") != "UG":
            continue
        name = goal.get("name")
        if not name or name in seen:
            continue
        seen.add(name)
        rows.append(
            {
                "child_name": name,
                "ug_duration": goal.get("ug_duration"),
                "ug_start_year": goal.get("ug_start_year"),
                "ug_end_year": goal.get("ug_start_year", 0) + goal.get("ug_duration", 0)
                if goal.get("ug_start_year") is not None
                else goal.get("target_year"),
                "ug_target_year": goal.get("target_year"),
                "pg_stream": goal.get("pg_stream"),
                "pg_duration": goal.get("pg_duration"),
                "pg_start_year": goal.get("pg_target_year"),
                "pg_end_year": (
                    goal.get("pg_target_year") + goal.get("pg_duration", 0)
                    if goal.get("pg_target_year") is not None and goal.get("pg_duration")
                    else None
                ),
                "pg_target_year": goal.get("pg_target_year"),
                "pg_program_end_year": (
                    goal.get("pg_target_year") + goal.get("pg_duration", 0)
                    if goal.get("pg_target_year") is not None and goal.get("pg_duration")
                    else None
                ),
            }
        )
    return rows


def _build_loan_prepayment_preview(state: dict) -> dict | None:
    """Compact view of the loan prepayment engine output (plan 0011). None when there are no loans."""
    ola = state.get("optimal_loan_allocation")
    engine = ola.get("engine") if isinstance(ola, dict) else None
    if not isinstance(engine, dict) or not engine:
        engine = state.get("loan_prepayment_engine")
    if not isinstance(engine, dict) or not engine.get("per_loan"):
        return None

    rejection = engine.get("goal_safeguard_rejection") or None
    afford = engine.get("affordability") or {}
    audit = engine.get("audit") or {}
    today = engine.get("liquidity_today") or {}

    closures = [c for c in state.get("loan_closure_at_retirement") or [] if isinstance(c, dict)]
    used: set[int] = set()
    loans = []
    for loan_index, p in enumerate(engine.get("per_loan") or []):
        if not isinstance(p, dict):
            continue
        outcome = p.get("outcome") or {}
        comparison = p.get("comparison") or {}
        payments = [e for e in (p.get("schedule") or []) if isinstance(e, dict) and (e.get("amount") or 0) > 0]
        row = {
            "type": p.get("type"),
            "priority_score": (p.get("priority") or {}).get("score"),
            "strategy": p.get("strategy"),
            "treatment": p.get("treatment"),
            "total_prepaid": outcome.get("total_prepaid"),
            "interest_saved": outcome.get("interest_saved"),
            "economic_benefit": comparison.get("economic_benefit"),
            "new_close_date": outcome.get("new_close_date"),
            "revised_emi": outcome.get("revised_emi"),
            "reason": p.get("reason"),
            "payments": [
                {"date": e.get("date"), "amount": e.get("amount"), "reason": e.get("reason")}
                for e in payments[:6]
            ],
        }
        if rejection:
            # The schedule was rejected because it reduced goal funding: show what is recommended.
            row.update(
                {
                    "rejected_strategy": p.get("strategy"),
                    "strategy": "no_extra_payment",
                    "treatment": None,
                    "total_prepaid": 0,
                    "interest_saved": 0,
                    "economic_benefit": 0,
                    "new_close_date": outcome.get("baseline_close_date"),
                    "revised_emi": outcome.get("emi_before"),
                    "reason": "rejected: reduced goal funding",
                    "payments": [],
                }
            )
        # Plan 0013: a loan still running at retirement is paid off then from its loan-closure goal.
        kind = str(p.get("type") or "").strip().lower()
        closure = next(
            (c for c in closures if c.get("loan_index", loan_index) == loan_index and str(c.get("loan_type") or "").strip().lower() == kind and id(c) not in used),
            None,
        )
        if closure is not None:
            used.add(id(closure))
            from Financial_Planning.Loan_Prepayment.engine import closure_funding_gap
            if closure_funding_gap(state, closure) > 0:
                closure = None
        row["closure_at_retirement"] = (
            {
                "date": closure.get("payoff_date"),
                "amount": closure.get("balance_at_retirement"),
                "interest_saved": closure.get("interest_saved"),
            }
            if closure
            else None
        )
        loans.append(row)

    preview = {
        "affordability": {
            "emi_ratio": afford.get("emi_ratio"),
            "status": afford.get("status"),
            "notes": afford.get("notes") or [],
        },
        "recommended_strategy_by_loan": loans,
        "liquidity_today": {
            "eligible_assets": today.get("eligible_assets"),
            "emergency_reserve_required": today.get("emergency_reserve_required"),
            "additional_reserve": today.get("additional_reserve"),
            "near_term_reserve": today.get("near_term_reserve"),
            "safe_capacity": today.get("safe_capacity"),
        },
        "missing_inputs": audit.get("missing_inputs") or [],
        "advisor_approval_status": audit.get("advisor_approval_status") or "pending_advisor_review",
        "goal_safeguard_rejection": rejection,
    }
    return json.loads(json.dumps(preview, default=str))


def _cashflow_warning(state: dict) -> dict | None:
    """Replay the selected plan with flat income, expenses and zero cash growth."""
    from datetime import date

    client = state.get("client_data") or {}
    personal = client.get("client_data") or {}
    allocation = state.get("optimal_goal_allocation") or {}
    if (state.get("monthly_surplus") is None or state.get("liquid_pool") is None
            or not isinstance(allocation, dict) or not allocation
            or personal.get("retirement_age") is None or personal.get("client_age") is None):
        return None
    years = int(personal["retirement_age"]) - int(personal["client_age"])
    if not 0 < years <= 120:
        return None

    from Financial_Planning.Loan_Prepayment.engine import amortise

    months = years * 12
    year = date.today().year
    cash = float(state["liquid_pool"])
    # Monthly surplus already deducts existing SIPs and all current EMIs.
    net = [float(state["monthly_surplus"])] * months
    loans = client.get("liabilities") or []
    actions = (state.get("optimal_loan_allocation") or {}).get("per_loan") or []
    extras = [0.0] * (months + 1)
    for i, loan in enumerate(loans):
        action = actions[i] if i < len(actions) else {}
        payments = {}
        for entry in action.get("prepayment_schedule") or []:
            month = int(entry["month"])
            payments[month] = payments.get(month, 0) + float(entry["amount"])
        emi = float(loan.get("emi_amount") or 0)
        if not loan.get("outstanding_balance") or loan.get("interest_rate") is None:
            return None  # No reliable repayment timeline.
        schedule = amortise(float(loan["outstanding_balance"]), float(loan["interest_rate"]),
                            emi, payments=payments, treatment=action.get("treatment") or "reduce_tenure",
                            max_months=months)
        if not schedule.closed and len(schedule.emi_paid) <= months:
            return None
        for m, amount in enumerate(schedule.prepaid):
            extras[m] += amount
        for m in range(1, months + 1):
            net[m - 1] += emi - (schedule.emi_paid[m] if m < len(schedule.emi_paid) else 0)

    for goal in allocation.get("goals") or []:
        for source in goal.get("funded_from") or []:
            cash -= float(source.get("principal_used_today") or 0)
            if source.get("type") in ("sip_from_surplus", "sip_from_partial_surplus", "freed_sip"):
                start = max(0, (int(source.get("from_year") or year) - year) * 12)
                end = min(months, (int(source.get("to_year") or year) - year) * 12)
                for i in range(start, end):
                    net[i] -= float(source.get("monthly") or 0)

    # Use nominal prepayments on their actual months, never also the discounted reserve.
    cash -= extras[0]
    minimum = cash
    first = 0 if cash < -5 else None
    for m, balance in enumerate(net, 1):
        cash += balance - extras[m]
        minimum = min(minimum, cash)
        if first is None and cash < -5:
            first = m
    # Ignore small differences from whole-rupee allocations, as in the monthly audit.
    deficits = [m for m, amount in enumerate(net, 1) if amount < -1]
    if not deficits and first is None:
        return None
    return {
        "deficit_months": len(deficits),
        "first_deficit_month": deficits[0] if deficits else None,
        "peak_monthly_deficit": round(-min(net)) if deficits else 0,
        "first_cash_shortfall_month": first,
        "peak_cash_shortfall": round(-minimum) if first is not None else 0,
    }


def summarize_plan_state(state: dict) -> dict:
    """Compact view for API / UI (full state can be very large)."""
    cd = state.get("client_data") or {}
    inner = cd.get("client_data") or {}
    name = inner.get("name", "Client")
    fo = state.get("financial_overview") or {}
    risk = state.get("risk_appetite") or {}
    goals = state.get("sorted_goals")
    if isinstance(goals, list):
        # Preserve the original advisor order in the graph. Only active closure
        # goals belong in the final review, at the selected schedule's balance.
        if "loan_closure_at_retirement" in state and state.get("optimal_goal_allocation"):
            balances = {c["loan_index"]: c["balance_at_retirement"]
                        for c in state.get("loan_closure_at_retirement") or [] if "loan_index" in c}
            active = []
            for goal in goals:
                closure = goal.get("loan_closure") or {}
                if "loan_index" in closure:
                    index = closure["loan_index"]
                    if index not in balances:
                        continue
                    goal = {**goal, "corpus_needed": balances[index]}
                active.append(goal)
            goals = active
        goal_rows = [
            {
                "goal_name": g.get("goal_name"),
                "priority_rank": g.get("priority_rank"),
                "priority_score": g.get("priority_score"),
                "target_year": g.get("target_year"),
                "corpus_needed": g.get("corpus_needed"),
            }
            for g in goals[:25]
        ]
    else:
        goal_rows = []

    oga = state.get("optimal_goal_allocation") or {}
    oga_goals = oga.get("goals") if isinstance(oga, dict) else None
    schemes_fv = state.get("retirement_schemes_fv") or {}
    alloc_preview = []

    def _display_scheme_type(category: str) -> str:
        cat = str(category or "").strip()
        if not cat:
            return "Retirement Scheme"
        if cat.lower() in ("epf", "ppf", "nps", "ulip"):
            return cat.upper()
        return cat.replace("_", " ").title()

    def _retirement_scheme_rows() -> list[dict]:
        rows: list[dict] = []
        schemes_by_category = (
            schemes_fv.get("schemes", {}) if isinstance(schemes_fv, dict) else {}
        )
        category_totals = (
            schemes_fv.get("category_totals", {}) if isinstance(schemes_fv, dict) else {}
        )
        for category, schemes in schemes_by_category.items():
            scheme_type = _display_scheme_type(category)
            for scheme in schemes or []:
                if not isinstance(scheme, dict):
                    continue
                scheme_no = scheme.get("scheme_no")
                label = (
                    scheme_type
                    if scheme_no in (None, "")
                    else f"{scheme_type} {scheme_no}"
                )
                rows.append(
                    {
                        "type": scheme_type,
                        "label": label,
                        "amount": scheme.get("total_invested"),
                        "fv": scheme.get("future_value"),
                    }
                )
        if rows:
            return rows
        for category, total_fv in category_totals.items():
            if total_fv:
                rows.append(
                    {
                        "type": _display_scheme_type(category),
                        "label": _display_scheme_type(category),
                        "amount": None,
                        "fv": total_fv,
                    }
                )
        return rows

    def _extract_retirement_source_amount(entry: dict) -> float | None:
        if entry.get("source") == "future_values_retirement_investments":
            v = entry.get("amount")
            return float(v) if v is not None else None
        v = entry.get("future_values_retirement_investments")
        if v is not None:
            try:
                return float(v)
            except (TypeError, ValueError):
                return None
        return None

    def _normalize_funded_from(funded_from: list) -> list[dict]:
        """Match Armstrong api.py _funded() shape for the review UI."""
        out: list[dict] = []
        for f in funded_from:
            if not isinstance(f, dict):
                continue
            ft = f.get("type", "")
            if ft in ("sip_from_surplus", "sip_from_partial_surplus"):
                out.append(
                    {
                        "type": "SIP",
                        "monthly": f.get("monthly"),
                        "from_year": f.get("from_year"),
                        "to_year": f.get("to_year"),
                        "rate": f.get("rate"),
                        "fv": f.get("fv_contribution"),
                    }
                )
            elif ft == "freed_sip":
                out.append(
                    {
                        "type": "Freed cash flow",
                        "monthly": f.get("monthly"),
                        "from_year": f.get("from_year"),
                        "to_year": f.get("to_year"),
                        "rate": f.get("rate"),
                        "fv": f.get("fv_contribution"),
                    }
                )
            elif ft in ("lumpsum_from_liquid", "lumpsum_from_liquid_partial"):
                out.append(
                    {
                        "type": "Lumpsum",
                        "amount": f.get("principal_used_today", f.get("amount_used")),
                        "from_year": f.get("from_year"),
                        "to_year": f.get("to_year"),
                        "rate": f.get("rate"),
                        "fv": f.get("fv_contribution"),
                    }
                )
            elif ft == "ssy_funds":
                out.append(
                    {
                        "type": "SSY",
                        "source": f.get("source"),
                        "amount": f.get("amount_used"),
                    }
                )
            elif ft == "esop_funds":
                out.append(
                    {
                        "type": "ESOP",
                        "amount": f.get("pv_allocated_today", f.get("usable_esop_today")),
                        "from_year": f.get("from_year"),
                        "to_year": f.get("to_year"),
                        "rate": f.get("rate"),
                        "fv": f.get("fv_contribution", f.get("usable_esop_fv_at_goal")),
                    }
                )
            elif ft == "rsu_funds":
                out.append(
                    {
                        "type": "rsu_funds",
                        "source": f.get("source"),
                        "ticker": f.get("ticker"),
                        "amount_used": f.get("amount_used"),
                        "rsu_years_utilized": f.get("rsu_years_utilized"),
                        "rsu_years_utilized_label": f.get("rsu_years_utilized_label"),
                        "rate": f.get("rate"),
                        "fv": f.get("fv_contribution", f.get("amount_used")),
                    }
                )
        return out

    if isinstance(oga_goals, list):
        targets_by_child = cd.get("education_target_years_by_child") or {}
        for g in oga_goals[:20]:
            raw_note = g.get("note")
            if isinstance(raw_note, list):
                notes_out = [str(x)[:800] for x in raw_note[:8]]
            elif raw_note:
                notes_out = [str(raw_note)[:800]]
            else:
                notes_out = []
            raw_funded = g.get("funded_from") if isinstance(g.get("funded_from"), list) else []
            funded_preview = _normalize_funded_from(raw_funded)

            goal_name = str(g.get("goal_name") or "")
            if goal_name.lower() == "retirement":
                sourced = g.get("sourced_from") if isinstance(g.get("sourced_from"), list) else []
                if not sourced:
                    sourced = [
                        item
                        for item in raw_funded
                        if isinstance(item, dict)
                        and (
                            "future_values_retirement_investments" in item
                            or item.get("source")
                            == "future_values_retirement_investments"
                        )
                    ]
                ret_amount = next(
                    (
                        amt
                        for amt in (
                            _extract_retirement_source_amount(dict(item))
                            for item in sourced
                            if isinstance(item, dict)
                        )
                        if amt is not None
                    ),
                    None,
                )
                if ret_amount is None and isinstance(schemes_fv, dict):
                    ret_amount = schemes_fv.get("grand_total")
                if ret_amount is not None:
                    funded_preview.append(
                        {
                            "type": "Retirement Schemes",
                            "total_fv": ret_amount,
                            "breakdown": _retirement_scheme_rows(),
                        }
                    )
                funded_preview.extend(
                    {"type": "Existing SIPs", "source": "Already running", "fv": item.get("amount")}
                    for item in sourced
                    if isinstance(item, dict) and item.get("source") == "future_values_existing_sips"
                )

            edu_start, edu_end = _education_goal_start_end(goal_name, targets_by_child)
            row: dict = {
                "goal_name": g.get("goal_name"),
                "corpus_needed": g.get("corpus_needed"),
                "corpus_gap": g.get("corpus_gap"),
                "target_corpus": g.get("target_corpus"),
                "target_year": (raw_note.get("to_year") or g.get("target_year"))
                if isinstance(raw_note, dict) and raw_note.get("type") == "postponed"
                else g.get("target_year"),
                "filter": g.get("filter"),
                "notes": notes_out,
                "funded_from_preview": funded_preview,
            }
            if edu_start is not None and edu_end is not None:
                row["start_year"] = edu_start
                row["end_year"] = edu_end
            destination = _education_destination_for_goal(g, goal_name, cd)
            if destination:
                row["destination"] = destination
            alloc_preview.append(row)

    def _last_num(val):
        if val is None:
            return None
        if isinstance(val, list) and val:
            try:
                return float(val[-1])
            except (TypeError, ValueError):
                return val[-1]
        return val

    oga_for_ssy = state.get("optimal_goal_allocation") or {}
    ssy_summary_preview = build_ssy_summary_preview(
        oga_for_ssy if isinstance(oga_for_ssy, dict) else {}
    )

    spouse_preview = _build_spouse_preview(cd if isinstance(cd, dict) else {})
    marriage_goals_preview = _build_marriage_goals_preview(
        state, cd if isinstance(cd, dict) else {}
    )
    real_estate_preview = _build_real_estate_preview(cd if isinstance(cd, dict) else {})
    education_targets_preview = _build_education_targets_preview(
        state, cd if isinstance(cd, dict) else {}
    )
    education_planning_preview = _build_education_planning_preview(
        state, cd if isinstance(cd, dict) else {}
    )

    term_insurance_requirement = None
    term = state.get("term_insurance_summary") or {}
    if term:
        def _num(v):
            if v is None:
                return 0
            try:
                return int(float(v))
            except (TypeError, ValueError):
                return 0

        pv = _num(term.get("pv_of_expenses", 0))
        edu = _num(term.get("kids_education_cost", 0))
        liab = _num(term.get("current_liabilities", 0))
        cover = _num(term.get("existing_cover", 0))
        liquid = _num(term.get("liquidable_assets", 0))
        total = _num(term.get("total_term_required", 0))

        term_insurance_requirement = {
            "section": "Term Insurance Requirement",
            "total_cover_required": total,
            "breakdown": {
                "income_replacement_corpus": pv,
                "kids_education_cost": edu,
                "outstanding_liabilities": liab,
                "less_existing_cover": -cover,
                "less_liquid_assets": -liquid,
            },
            "note": (
                f"Client needs a total term cover of ₹{total:,}. "
                f"This accounts for income replacement (₹{pv:,}), "
                f"children's education (₹{edu:,}), "
                f"outstanding liabilities (₹{liab:,}), "
                f"less existing cover (₹{cover:,}) "
                f"and liquid assets (₹{liquid:,})."
            ),
        }

    # Wealth at retirement — donut + table breakdown of the projected corpus.
    wealth_at_retirement_preview = None
    war = state.get("wealth_at_retirement") or {}
    if isinstance(war, dict) and war.get("breakdown"):
        # Friendly labels for each source key in the breakdown.
        _war_labels = {
            "epf": "EPF",
            "ppf": "PPF",
            "nps": "NPS",
            "fixed_deposits": "Fixed Deposits",
            "mutual_funds": "Remaining mutual funds",
            "existing_sips": "Existing SIPs",
            "real_estate": "Real Estate",
            "esop": "ESOP (leftover)",
            "rsu": "RSU (leftover)",
            "sip": "SIP",
            "freed_sip": "Freed cash flow",
            "lumpsum": "Lumpsum",
        }
        rows = []
        for key, entry in (war.get("breakdown") or {}).items():
            if not isinstance(entry, dict):
                continue
            try:
                fv = float(entry.get("future_value", 0) or 0)
            except (TypeError, ValueError):
                fv = 0.0
            if fv <= 0:
                continue
            rows.append(
                {
                    "key": key,
                    "label": _war_labels.get(key, key.replace("_", " ").title()),
                    "future_value": round(fv, 2),
                    "rate": entry.get("rate", "-"),
                }
            )
        if rows:
            wealth_at_retirement_preview = {
                "retirement_year": war.get("retirement_year"),
                "total_corpus": war.get("total_corpus"),
                "rows": rows,
            }

    annuity_preview = None
    ra = state.get("retirement_annuity") or {}
    if isinstance(ra, dict) and ra.get("sources"):
        annuity_preview = ra

    rsu_portfolio_preview: list[dict] = []
    if isinstance(oga, dict):
        raw_rsu = oga.get("rsu_portfolio")
        if isinstance(raw_rsu, list):
            for entry in raw_rsu:
                if not isinstance(entry, dict):
                    continue
                tranches = entry.get("tranches") or []
                rsu_portfolio_preview.append(
                    {
                        "company_name": entry.get("company_name"),
                        "ticker": entry.get("ticker"),
                        "price_usd_today": entry.get("price_usd_today"),
                        "usd_to_inr_rate": entry.get("usd_to_inr_rate"),
                        "amount_available_today": entry.get("amount_available_today"),
                        "total_rsu_value_inr": entry.get("total_rsu_value_inr"),
                        "tranches": [
                            {
                                "year": t.get("year"),
                                "no_shares": t.get("no_shares"),
                                "price_per_share_inr": t.get("price_per_share_inr"),
                                "tranche_value_inr": t.get("tranche_value_inr"),
                            }
                            for t in tranches
                            if isinstance(t, dict)
                        ],
                        "rsu_total_consumed": entry.get("rsu_total_consumed"),
                        "rsu_remaining": entry.get("rsu_remaining"),
                    }
                )

    financial = (cd.get("investment_details") or {}).get("financial_summary") or [{}]
    summary = financial[0] if isinstance(financial, list) else financial
    cash = summary.get("bank_cash") or {}
    cash_warnings = list(cash.get("warnings") or [])
    remaining = float(_last_num(oga.get("ending_liquid_pool")) or 0) if isinstance(oga, dict) else 0
    remaining -= float((state.get("optimal_loan_allocation") or {}).get("allocated_lump_sum") or 0)
    if cash.get("investable") and remaining >= 1:
        cash_warnings.append("The liquid pool includes bank cash and still has unused funds. Review the allocation.")

    return {
        "client_name": name,
        "bank_cash_warnings": cash_warnings,
        "goal_warnings": cd.get("goal_warnings") or [],
        "monthly_surplus": state.get("monthly_surplus"),
        "cashflow_warning": _cashflow_warning(state),
        "deficit_reserve": {
            "reserved": oga["deficit_reserve"],
            "needed": oga.get("deficit_reserve_needed"),
        } if isinstance(oga, dict) and oga.get("deficit_reserve_needed") else None,
        "risk_appetite": risk,
        "financial_overview_keys": list(fo.keys()) if isinstance(fo, dict) else [],
        "liquidity_ratio": fo.get("liquidity_ratio") if isinstance(fo, dict) else None,
        "liquidity_flag": fo.get("liquidity_flag") if isinstance(fo, dict) else None,
        "flexibility": fo.get("flexibility") if isinstance(fo, dict) else None,
        "spending_behavior": fo.get("spending_behavior") if isinstance(fo, dict) else None,
        "ending_liquid_pool": _last_num(oga.get("ending_liquid_pool")) if isinstance(oga, dict) else None,
        "ending_monthly_surplus": _last_num(oga.get("ending_monthly_surplus")) if isinstance(oga, dict) else None,
        "sorted_goals_preview": goal_rows,
        "goal_order_source": state.get("goal_order_source"),
        "goal_allocation_preview": alloc_preview,
        "loans_exist": state.get("loans_exist"),
        "loan_prepayment_preview": _build_loan_prepayment_preview(state),
        "final_unused_monthly_surplus": state.get("final_unused_monthly_surplus"),
        "retirement_goal_preview": (state.get("retirement_goal") or [])[:2]
        if isinstance(state.get("retirement_goal"), list)
        else state.get("retirement_goal"),
        "ssy_summary_preview": ssy_summary_preview,
        "spouse_preview": spouse_preview,
        "marriage_goals_preview": marriage_goals_preview,
        "real_estate_preview": real_estate_preview,
        "education_targets_preview": education_targets_preview,
        "education_planning_preview": education_planning_preview,
        "term_insurance_requirement": term_insurance_requirement,
        "wealth_at_retirement_preview": wealth_at_retirement_preview,
        "annuity_preview": annuity_preview,
        "rsu_portfolio_preview": rsu_portfolio_preview,
    }


def _load_workflow_runner():
    try:
        from Financial_Planning.Workflow.workflow import run_financial_plan_workflow

        return run_financial_plan_workflow
    except ModuleNotFoundError as e:
        name = getattr(e, "name", None) or str(e)
        raise FinancialPlanDependencyError(
            "Missing Python package(s) for Make plan. Use the same venv as the FastAPI server and run: "
            "pip install -r backend/requirements.txt "
            f"(import failed for: {name})."
        ) from e


def json_safe_workflow_state(state: dict) -> dict:
    """Round-trip workflow state through JSON so dates and other types serialize for the API."""
    return json.loads(json.dumps(state, default=str))


def run_financial_plan_for_client(
    client_payload: dict,
    *,
    include_workflow_state: bool = True,
) -> dict:
    """
    client_payload: same shape as Armstrong `client_data` (client_data + investment_details + goals + ...).
    """
    ensure_fp_runtime()
    run_financial_plan_workflow = _load_workflow_runner()

    payload = deepcopy(client_payload)
    raw = run_financial_plan_workflow(payload)
    summary = summarize_plan_state(raw)
    result: dict = {
        "ok": True,
        "summary": summary,
    }
    if include_workflow_state:
        result["workflow_state"] = json_safe_workflow_state(raw)
    return result


# ---------------------------------------------------------------------------
# Interactive runs: the advisor sets the goal order (plan 0012)
# ---------------------------------------------------------------------------

PLAN_SESSION_TTL_SECONDS = 2 * 60 * 60   # a paused run is dropped after 2 h
_plan_sessions: dict[str, float] = {}    # thread_id -> time.monotonic() at start


class PlanSessionNotFound(KeyError):
    """No paused plan under this id: never started, finished, cancelled, expired or the API restarted."""


def _load_interactive_workflow():
    try:
        from Financial_Planning.Workflow import workflow as wf

        return wf
    except ModuleNotFoundError as e:
        name = getattr(e, "name", None) or str(e)
        raise FinancialPlanDependencyError(
            "Missing Python package(s) for Make plan. Use the same venv as the FastAPI server and run: "
            "pip install -r backend/requirements.txt "
            f"(import failed for: {name})."
        ) from e


def _purge_expired_sessions(wf) -> None:
    import time

    now = time.monotonic()
    for thread_id, started in list(_plan_sessions.items()):
        if now - started > PLAN_SESSION_TTL_SECONDS:
            _plan_sessions.pop(thread_id, None)
            wf.cancel_interactive_workflow(thread_id)


def _interactive_response(outcome: dict, include_workflow_state: bool) -> dict:
    if outcome["status"] == "awaiting_goal_order":
        return {
            "ok": True,
            "status": "awaiting_goal_order",
            "thread_id": outcome["thread_id"],
            "goals": outcome.get("goals") or [],
            "note": outcome.get("note") or "",
        }
    _plan_sessions.pop(outcome["thread_id"], None)
    raw = outcome["state"]
    result: dict = {"ok": True, "status": "complete", "summary": summarize_plan_state(raw)}
    if include_workflow_state:
        result["workflow_state"] = json_safe_workflow_state(raw)
    return result


def start_financial_plan_for_client(
    client_payload: dict,
    *,
    include_workflow_state: bool = True,
) -> dict:
    """Run the plan until the advisor's goal order is needed.

    Returns {"ok", "status": "awaiting_goal_order", "thread_id", "goals"} -- send the
    order to resume_financial_plan -- or, when there is nothing to order (fewer than
    two goals), the finished plan with "status": "complete".
    """
    import time
    import uuid

    ensure_fp_runtime()
    wf = _load_interactive_workflow()
    _purge_expired_sessions(wf)
    thread_id = uuid.uuid4().hex
    _plan_sessions[thread_id] = time.monotonic()
    try:
        outcome = wf.start_interactive_workflow(deepcopy(client_payload), thread_id)
    except Exception:
        _plan_sessions.pop(thread_id, None)
        wf.cancel_interactive_workflow(thread_id)
        raise
    return _interactive_response(outcome, include_workflow_state)


def resume_financial_plan(
    thread_id: str,
    goal_order: list[str],
    *,
    include_workflow_state: bool = True,
) -> dict:
    """Finish a paused plan with the advisor's goal order (goal keys or names, each once).

    PlanSessionNotFound: nothing paused under thread_id. ValueError: the order does not
    list every goal exactly once (the plan stays paused).
    """
    ensure_fp_runtime()
    wf = _load_interactive_workflow()
    _purge_expired_sessions(wf)
    if thread_id not in _plan_sessions:
        raise PlanSessionNotFound(thread_id)
    try:
        outcome = wf.resume_interactive_workflow(thread_id, goal_order)
    except KeyError as exc:
        _plan_sessions.pop(thread_id, None)
        raise PlanSessionNotFound(thread_id) from exc
    except ValueError:
        raise
    except Exception:
        _plan_sessions.pop(thread_id, None)
        wf.cancel_interactive_workflow(thread_id)
        raise
    return _interactive_response(outcome, include_workflow_state)


def cancel_financial_plan(thread_id: str) -> None:
    """Drop a paused plan (the advisor closed the goal-order dialog)."""
    wf = _load_interactive_workflow()
    _plan_sessions.pop(thread_id, None)
    wf.cancel_interactive_workflow(thread_id)

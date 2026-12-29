"""The client deck as JSON, so the dashboard shows what the PPT says.

deck_preview(final_state) runs the same steps the deck does -- adapt() for the
values, then the renderer's own format_numbers() and derive() for totals,
shares and house-style money -- and returns the figures of slides 1-5:

1. cover            client display name, review date
2. personal         client, spouse, children, horizon, risk appetite, goals
3. cashflow         income, expenses, EMIs, committed savings, surplus
4. position         total assets, liabilities, net worth
5. allocation       current assets by class with shares

deck_preview() also returns "slides": every page the downloaded deck would
contain (same slide selection as the renderer's plan_slides), each with the
text values of its tokens and its table rows, keyed by template slide number.

Commentary is the deck's template sentence (the downloaded PPT may reword it
with the LLM; the figures are identical). Nothing here is computed afresh.
"""

from __future__ import annotations

import json
import logging
import sys
from datetime import date

from .adapter import _NO_PREPAY_REASONS, _apportion, _education_stage, _goals, _loans, _month_year, _rupees, _year_of, _display_goal_name, _fmt_date, _instrument_value, _money, _number, _rate, adapt
from .deck import PACKAGE

if str(PACKAGE) not in sys.path:
    sys.path.insert(0, str(PACKAGE))

from pptx_derive import derive, format_numbers, is_included  # noqa: E402  (renderer package)

_MANIFEST = PACKAGE / "pptx_template_tokens.json"
_SAMPLES: dict | None = None


def _samples() -> dict:
    global _SAMPLES
    if _SAMPLES is None:
        tokens = json.loads(_MANIFEST.read_text(encoding="utf-8"))["tokens"]
        _SAMPLES = {k: v["sample"] for k, v in tokens.items()}
    return _SAMPLES


def _text(values: dict, key: str) -> str | None:
    value = values.get(key)
    if value in (None, ""):
        return None
    return str(value)


_SLIDE_TOKENS: dict[int, list[str]] | None = None
_CAPS: dict | None = None


def _template_tokens():
    """{slide number: tokens on it} and list capacities, read once from the template."""
    global _SLIDE_TOKENS, _CAPS
    if _SLIDE_TOKENS is None:
        import zipfile

        import populate_pptx as pop

        with zipfile.ZipFile(pop.TEMPLATE) as z:
            order = pop.slide_order(z)
            _CAPS = pop.capacities(z, order)
            _SLIDE_TOKENS = {
                i: sorted(set(pop.TOKEN.findall(z.read(name).decode("utf8"))))
                for i, name in enumerate(order, 1)
            }
    return _SLIDE_TOKENS, _CAPS


def _pages(values: dict, lists: dict, include: dict, samples: dict) -> list[dict]:
    """The pages the deck ships, as the renderer chooses them, with their text values."""
    import copy

    import populate_pptx as pop

    tokens, caps = _template_tokens()
    values, lists = dict(values), copy.deepcopy(lists)
    if lists.get("loan"):
        values.update(pop.row_tokens("loan", lists["loan"][:1]))
    try:
        pages = pop.plan_slides(len(tokens), lists, caps, include, samples, goals=lists.pop("goals", None))
    except SystemExit as exc:  # a list too long for its slide: the deck itself would fail too
        raise ValueError(str(exc)) from exc
    for prefix, spec in pop.LISTS.items():
        if spec["mode"] in ("fold", "fixed") and prefix in lists:
            values.update(pop.row_tokens(prefix, lists[prefix]))
    out = []
    for page in pages:
        n = page["src"]
        if page["dropped"] or (n in (5, 6) and values.get("_assets_rows") == 0):
            continue
        local = dict(values, **page["over"])
        for prefix, items in page["rows"].items():
            local.update(pop.row_tokens(prefix, items))
        out.append({
            "n": n,
            "t": {k: str(local[k]) for k in [*tokens.get(n, []), *pop.GRAPHIC_INPUTS.get(n, [])] if k in local
                  and k not in ("page_no", "page_total") and str(local[k]) != ""},
            "rows": {prefix: [{f: str(v) for f, v in item.items() if f != "to_include"} for item in items]
                     for prefix, items in page["rows"].items()},
            "cont": bool(page["cont"]),
        })
    return out


def _age(dob, today: date) -> int | None:
    """Whole years from an ISO or Indian-order date of birth, or None."""
    from datetime import datetime
    for pattern in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            born = datetime.strptime(str(dob or "").strip()[:10], pattern).date()
        except ValueError:
            continue
        return today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return None


def _holdings(pairs) -> list[dict]:
    return [{"label": label, "value": _money(amount)} for label, amount in pairs if amount]


def _family(final_state: dict, today: date) -> dict:
    """Client, spouse and children details for the snapshot cards."""
    cd = final_state.get("client_data") or {}
    client = cd.get("client_data") or {}
    spouse = client.get("spouse") or {}
    spouse_name = str(client.get("spouse_name") or spouse.get("spouse_name") or "").strip()
    spouse_dob = client.get("spouse_dob") or spouse.get("spouse_dob")
    esop = spouse.get("esop") or {}
    pf = spouse.get("provident_fund") or {}
    fd = spouse.get("fd_bond") or {}
    spouse_out = None
    if spouse_name or spouse_dob:
        spouse_out = {
            "name": spouse_name or None,
            "dob": _fmt_date(spouse_dob) or None,
            "age": _age(spouse_dob, today),
            "holdings": _holdings([
                ("Mutual funds", spouse.get("spouse_investment_mutual_fund_value")),
                ("Direct equity", spouse.get("spouse_investment_direct_equity_value")),
                ("Vested ESOPs", esop.get("vested")),
                ("Unvested ESOPs", esop.get("unvested")),
                ("Provident Fund", pf.get("current_value")),
                ("Fixed deposits & bonds", fd.get("invested_amount")),
            ]),
            "pf_monthly": _money(pf["monthly_contribution"]) if pf.get("monthly_contribution") else None,
        }

    plans = {str(e.get("name_of_kid") or "").strip().lower(): e
             for e in cd.get("education_planning") or [] if isinstance(e, dict)}

    def stage(plan, key, target_key):
        stream = str(plan.get(f"{key}_stream") or "").strip()
        if not stream:
            return None
        return {"stream": stream, "destination": str(plan.get(f"{key}_destination") or "").strip() or None,
                "target": _money(plan.get(target_key)) if plan.get(target_key) else None}

    children = []
    for c in client.get("children") or []:
        if not isinstance(c, dict) or not c.get("child_name"):
            continue
        name = str(c["child_name"]).strip()
        plan = plans.get(name.lower(), {})
        age = c.get("child_age")
        children.append({
            "name": name,
            "dob": _fmt_date(c.get("child_dob")) or None,
            "age": age if age not in (None, "") else _age(c.get("child_dob"), today),
            "gender": str(c.get("Gender") or "").strip() or None,
            "ug": stage(plan, "graduation", "user_target_corpus_graduation"),
            "pg": stage(plan, "post_graduation", "user_target_corpus_post_graduation"),
            "savings": _holdings([(str(i.get("type") or "Investment").title(), i.get("current_value"))
                                  for i in c.get("investments") or [] if isinstance(i, dict)]),
        })

    return {
        "organization": str(client.get("organization_name") or "").strip() or None,
        "desired_annuity": _money(client["desired_monthly_annuity"]) + " / month"
        if client.get("desired_monthly_annuity") else None,
        "spouse": spouse_out,
        "children_detail": children,
    }


def _goals_by_priority(final_state: dict) -> list[dict]:
    """The plan's goals in the order the advisor (or the scorer) ranked them."""
    goals = [g for g in final_state.get("sorted_goals") or [] if isinstance(g, dict) and g.get("goal_name")]
    goals.sort(key=lambda g: (g.get("priority_rank") is None, g.get("priority_rank") or 0))
    return [{
        "rank": g.get("priority_rank") or i,
        "name": _display_goal_name(g.get("goal_name")),
        "year": str(g["target_year"]) if g.get("target_year") else None,
        "corpus": _money(g.get("target_corpus")) if g.get("target_corpus") else None,
    } for i, g in enumerate(goals, 1)]


# Asset mix for the Assets summary: fixed order, so each category keeps its chart colour.
ASSET_CATEGORIES = (
    ("liquid", "Liquid assets"),
    ("fixed", "Fixed assets"),
    ("ssy", "Sukanya Samriddhi"),
    ("rsu", "RSUs"),
    ("esops", "ESOPs"),
    ("retirement", "Retirement funds"),
)
_CATEGORY_OF = {
    "real_estate_investment": "fixed", "real_estate": "fixed", "bonds": "fixed", "pms_aif": "fixed",
    "ncd_govt": "fixed", "epf": "retirement", "ppf": "retirement", "nps": "retirement", "ssy": "ssy",
}
_ASSET_LABELS = {
    "mutual_funds": "Mutual funds", "direct_equity": "Direct equity", "fixed_deposits": "Fixed deposit",
    "gold": "Gold", "reits": "REITs", "other_investments": "Other investments", "bonds": "Bonds",
    "pms_aif": "PMS / AIF", "ncd_govt": "NCDs & government securities", "epf": "Employees' Provident Fund",
    "ppf": "Public Provident Fund", "nps": "National Pension Scheme",
}


def _asset_item(kind: str, d: dict) -> dict:
    value = _instrument_value(d)
    label, detail = _ASSET_LABELS.get(kind, kind.replace("_", " ").capitalize()), None
    if kind in ("real_estate_investment", "real_estate"):
        label = str(d.get("property_name") or "Property")
        detail = " · ".join(x for x in (
            str(d.get("property_type") or "").strip(),
            "Self-occupied" if d.get("is_self_occupied") else "",
            f"Rent {_money(d['rental_income'])} / month" if _number(d.get("rental_income")) else "",
        ) if x) or None
    elif kind == "fixed_deposits":
        label = f"Fixed deposit · {d['name_of_bank']}" if d.get("name_of_bank") else "Fixed deposit"
        detail = " · ".join(x for x in (
            _rate(d["interest_rate"]) if _number(d.get("interest_rate")) else "",
            f"Matures {_fmt_date(d['maturity_date'])}" if d.get("maturity_date") else "") if x) or None
    elif kind in ("epf", "ppf", "nps"):
        monthly = d.get("employee_employer_contribution_monthly") or d.get("monthly_contribution")
        detail = " · ".join(x for x in (
            f"{_money(monthly)} / month" if _number(monthly) else "",
            _rate(d["interest_rate"]) if _number(d.get("interest_rate")) else "") if x) or None
    elif kind == "mutual_funds" and _number(d.get("sip_amount")):
        detail = f"SIP {_money(d['sip_amount'])} / month"
    return {"label": label, "amount": value, "value": _money(value), "detail": detail}


def _asset_mix(final_state: dict) -> dict:
    """Every holding grouped as liquid, fixed, SSY, RSU, ESOP or retirement, with shares."""
    cats = {key: [] for key, _ in ASSET_CATEGORIES}
    for bucket in ("liquid_assets", "fixed_assets", "retirement_assets"):
        for entry in final_state.get(bucket) or []:
            if not isinstance(entry, dict):
                continue
            for kind, d in entry.items():
                if kind in ("ulip", "esops", "rsu", "ssy"):  # ULIPs are policies; the rest come below
                    continue
                item = _asset_item(kind, d if isinstance(d, dict) else {"current_value": d})
                if item["amount"]:
                    cats[_CATEGORY_OF.get(kind, "liquid")].append(item)

    client = (final_state.get("client_data") or {}).get("client_data") or {}
    for child in client.get("children") or []:
        for inv in (child or {}).get("investments") or []:
            if str(inv.get("type", "")).strip().upper() == "SUKANYA SAMRIDDHI YOJANA" and _number(inv.get("current_value")):
                amount = _number(inv["current_value"])
                yearly = _number(inv.get("annual_contribution"))
                cats["ssy"].append({"label": f"{child.get('child_name') or 'Child'}'s account", "amount": amount,
                                    "value": _money(amount),
                                    "detail": f"{_money(yearly)} a year" if yearly else None})

    details = (final_state.get("client_data") or {}).get("investment_details") or {}
    for e in details.get("esops") or []:
        vested, unvested = _number(e.get("vested_esops_value")), _number(e.get("unvested_esops_value"))
        if vested:
            cats["esops"].append({"label": "Vested ESOPs", "amount": vested, "value": _money(vested), "detail": None})
        if unvested:
            cats["esops"].append({"label": "Unvested ESOPs", "amount": 0.0, "value": _money(unvested),
                                  "detail": "Not counted until it vests"})

    portfolio = next((f.get("rsu_portfolio") for f in reversed(final_state.get("goal_funding") or [])
                      if isinstance(f, dict) and f.get("rsu_portfolio")), None) or []
    for r in portfolio:
        today, total = _number(r.get("amount_available_today")), _number(r.get("total_rsu_value_inr"))
        tranches = r.get("tranches") or []
        last = tranches[-1].get("year") if tranches else None
        cats["rsu"].append({
            "label": f"{r.get('company_name') or r.get('ticker')}" + (f" ({r['ticker']})" if r.get("ticker") else ""),
            "amount": today, "value": _money(today),
            "detail": f"{_money(total)} across {len(tranches)} tranches" + (f" to {last}" if last else "") if total else None,
        })

    amounts = {key: sum(i["amount"] for i in cats[key]) for key, _ in ASSET_CATEGORIES}
    total = sum(amounts.values())
    shares = _apportion({k: v for k, v in amounts.items() if v}, total)
    return {
        "total": _money(total),
        "categories": [{
            "key": key, "label": label, "amount": round(amounts[key]), "value": _money(amounts[key]),
            "share": shares.get(key, "0%"),
            "items": [{k: v for k, v in i.items() if k != "amount"}
                      for i in sorted(cats[key], key=lambda i: -i["amount"])],
        } for key, label in ASSET_CATEGORIES if cats[key]],
    }


_STRATEGY_LABELS = {
    "no_extra_payment": "Keep paying the EMI",
    "one_time": "One-time prepayment",
    "recurring": "Regular prepayments",
    "hybrid": "Lump sum, then regular prepayments",
}


def _balance_path(balance: float, rate: float, emi: float, payments: list[dict],
                  revised_emi: float | None, reduce_emi: bool, start: date) -> list[dict]:
    """Year-end balances on the current EMI and with the planned prepayments."""
    r = rate / 12 if rate >= 0.0001 else 0.0
    by_month: dict[int, float] = {}
    for p in payments:
        by_month[int(_number(p.get("month")))] = by_month.get(int(_number(p.get("month"))), 0) + _number(p.get("amount"))

    def run(with_plan: bool) -> dict[int, float]:
        b, out, pay = balance, {start.year: balance}, emi
        for m in range(0, 600):
            if b <= 0.5:
                break
            if with_plan and m in by_month:
                b = max(0.0, b - by_month[m])
                if reduce_emi and revised_emi:
                    pay = revised_emi
            interest = b * r
            if pay <= interest:          # EMI too small to amortise: stop rather than loop forever
                break
            b = max(0.0, b + interest - pay)
            year = start.year + (start.month - 1 + m + 1) // 12
            out[year] = b
        return out

    base, plan = run(False), run(True)
    years = sorted(set(base) | set(plan))
    last_base, last_plan, rows = balance, balance, []
    for y in years:
        last_base = base.get(y, 0.0 if y > max(base) else last_base)
        last_plan = plan.get(y, 0.0 if y > max(plan) else last_plan)
        rows.append({"year": y, "base": round(last_base), "plan": round(last_plan)})
    return rows


def _months_to_close(balance: float, rate: float, emi: float) -> int | None:
    r, b = rate / 12, balance
    for m in range(1, 601):
        if emi <= b * r:
            return None
        b = b * (1 + r) - emi
        if b <= 0.5:
            return m
    return None


def _when(value) -> str | None:
    text = _month_year(value) if value else None
    return text if text and text != "—" else None


def _month_after(start: date, months: int) -> str:
    idx = start.year * 12 + start.month - 1 + months
    return date(idx // 12, idx % 12 + 1, 1).strftime("%b %Y")


def _liabilities(final_state: dict, review_on: date) -> dict | None:
    """Every loan with its numbers, the prepayment advice and a balance path, plus the totals."""
    raw = [l for l in final_state.get("liabilities")
           or (final_state.get("client_data") or {}).get("liabilities") or [] if isinstance(l, dict)
           and (_number(l.get("outstanding_balance")) or _number(l.get("emi_amount")))]
    if not raw:
        return None
    rows = _loans(final_state, review_on) if final_state.get("liabilities") else []
    alloc = (final_state.get("optimal_loan_allocation") or {})
    plans = alloc.get("per_loan") or []
    engine = alloc.get("engine") or final_state.get("loan_prepayment_engine") or {}
    engine_loans = engine.get("per_loan") or []
    income = _number(((((final_state.get("client_data") or {}).get("investment_details") or {})
                       .get("financial_summary") or [{}])[0] or {}).get("monthly_salary"))

    def find(items, kind, i):
        if i < len(items) and str(items[i].get("type")) == kind:
            return items[i]
        return next((x for x in items if str(x.get("type")) == kind), {})

    loans, total_out, total_emi = [], 0.0, 0.0
    for i, l in enumerate(raw):
        row = rows[i] if i < len(rows) else {"rate": _rate(l.get("interest_rate"))}
        kind = str(l.get("type") or "Loan").strip()
        plan, eng = find(plans, kind, i), find(engine_loans, kind, i)
        outstanding, emi, rate = _number(l.get("outstanding_balance")), _number(l.get("emi_amount")), _number(l.get("interest_rate"))
        rate = rate / 100 if rate > 1 else rate
        total_out += outstanding
        total_emi += emi
        payments = [p for p in plan.get("prepayment_schedule") or eng.get("schedule") or []
                    if isinstance(p, dict) and _number(p.get("amount")) > 0]
        strategy = str(plan.get("strategy") or eng.get("strategy") or "no_extra_payment")
        treatment = plan.get("treatment") or eng.get("treatment")
        revised = _number(plan.get("revised_emi")) or None
        outcome = eng.get("outcome") or {}
        rvr = eng.get("rate_vs_return") or {}
        base_m, new_m = _number(plan.get("baseline_months")), _number(plan.get("accelerated_months"))
        prepaying = strategy != "no_extra_payment" and bool(payments)
        if not base_m:  # loan the engine did not evaluate: run the EMI out
            base_m = _months_to_close(outstanding, rate, emi) or 0
        close_text = _when(plan.get("baseline_close_date")) or (_month_after(review_on, int(base_m)) if base_m else None)
        loans.append({
            "key": f"loan-{i}",
            "name": row.get("name") or kind.title(),
            "outstanding": _money(outstanding),
            "outstanding_amount": round(outstanding),
            "emi": _rupees(emi),
            "rate": row.get("rate"),
            "closes": close_text or row.get("closing_year"),
            "new_closes": _when(plan.get("accelerated_close_date")) or close_text or row.get("new_closing_year"),
            "months_left": int(base_m) if base_m else None,
            "months_saved": int(base_m - new_m) if base_m and new_m and new_m < base_m else 0,
            "interest_remaining": row.get("interest_outstanding"),  # same figure as the deck
            "interest_saved": row.get("interest_saved"),
            "prepay_total": row.get("prepay_amount"),
            "revised_emi": _rupees(revised) if revised and abs(revised - emi) >= 1 else None,
            "prepaying": prepaying,
            "strategy": _STRATEGY_LABELS.get(strategy, strategy.replace("_", " ").capitalize()),
            "treatment": {"reduce_emi": "Lowers the EMI", "reduce_tenure": "Shortens the tenure"}.get(str(treatment)),
            "reason": None if prepaying else _NO_PREPAY_REASONS.get(str(plan.get("reason") or eng.get("reason") or ""), None),
            "comment": row.get("comment"),
            "schedule": [{"when": "Now" if not _number(p.get("month")) else _month_year(p.get("date")),
                          "amount": _money(p.get("amount"))} for p in payments],
            "priority_score": (eng.get("priority") or {}).get("score"),
            "priority_note": (eng.get("priority") or {}).get("explanation"),
            "loan_rate": _rate(rvr["loan_rate"]) if rvr.get("loan_rate") is not None else row.get("rate"),
            "investment_return": _rate(rvr["comparable_return"]) if rvr.get("comparable_return") else None,
            "penalty_months": int(_number(eng.get("penalty_expires_in_months") or l.get("time_left_to_come_out_of_penalty_period(months)"))),
            "freed": [{"year": str(y), "amount": _rupees(a)} for y, a in sorted((plan.get("freed_by_year") or {}).items())]
            or ([{"year": close_text[-4:], "amount": _rupees(emi)}] if close_text and emi else []),
            "path": _balance_path(outstanding, rate, emi, payments, revised, treatment == "reduce_emi", review_on),
        })

    aff = engine.get("affordability") or {}
    liq = engine.get("liquidity_today") or {}
    closes = [str(x["new_closes"])[-4:] for x in loans if str(x.get("new_closes") or "")[-4:].isdigit()]
    return {
        "total_outstanding": _money(total_out),
        "total_emi": _rupees(total_emi),
        "emi_ratio": f"{aff['emi_ratio'] * 100:.0f}%" if aff.get("emi_ratio") is not None
        else (f"{total_emi / income * 100:.0f}%" if income else None),
        "emi_status": aff.get("status"),
        "debt_free_year": max(closes) if closes else None,
        "liquidity": [{"label": label, "value": _money(liq[k])} for k, label in (
            ("eligible_assets", "Eligible liquid assets"),
            ("emergency_reserve_required", "Emergency reserve kept"),
            ("near_term_reserve", "Near-term goal reserve"),
            ("safe_capacity", "Safe to prepay today"),
        ) if liq.get(k) is not None],
        "loans": loans,
    }


# ---------------------------------------------------------------- goals

_SOURCE_LABELS = {
    "sip_from_surplus": "Monthly SIP",
    "sip_from_partial_surplus": "Monthly SIP",
    "freed_sip": "Redirected instalments",
    "ssy_funds": "Sukanya Samriddhi",
    "esop_funds": "Vested ESOPs",
    "rsu_funds": "RSUs",
    "future_values_retirement_investments": "Existing retirement savings",
}


def _goal_kind(name: str) -> str:
    low = name.lower()
    if "retire" in low:
        return "retirement"
    stage = _education_stage(name)
    if stage:
        return stage
    if "marriage" in low or "wedding" in low:
        return "marriage"
    return "other"


def _goal_sources(goal: dict) -> list[dict]:
    out = []
    for src in goal.get("sourced_from") or []:
        amount = _number(src.get("amount"))
        if amount:
            key = str(src.get("source") or "")
            out.append({"label": _SOURCE_LABELS.get(key, key.replace("_", " ").capitalize() or "Existing savings"),
                        "amount": amount, "detail": "Grown to the goal year"})
    for src in goal.get("funded_from") or []:
        kind = str(src.get("type") or "")
        if kind in ("in_past",):
            continue
        amount = next((_number(src[k]) for k in ("fv_contribution", "amount_used", "amount") if _number(src.get(k))), 0.0)
        if not amount:
            continue
        detail = None
        if src.get("monthly"):
            span = f"{src.get('from_year')}–{src.get('to_year')}" if src.get("from_year") else ""
            detail = " · ".join(x for x in (f"{_rupees(src['monthly'])} / month", span, str(src.get("rate") or "")) if x)
        elif src.get("source"):
            detail = str(src["source"])
        out.append({"label": _SOURCE_LABELS.get(kind, kind.replace("_", " ").capitalize()), "amount": amount, "detail": detail})
    return out


def _goal_details(final_state: dict, review_on: date) -> list[dict]:
    """Every planned goal with its target, funding sources and status, in priority order."""
    ranks = {str(g.get("goal_name")): g.get("priority_rank") for g in final_state.get("sorted_goals") or [] if isinstance(g, dict)}
    out = []
    for i, g in enumerate(_goals(final_state)):
        raw = str(g.get("goal_name") or "Goal")
        target, needed, gap = _number(g.get("target_corpus")), _number(g.get("corpus_needed")), max(0.0, _number(g.get("corpus_gap")))
        sources = _goal_sources(g)
        total = target or needed or 1
        covered = max(0.0, total - gap)
        status = next((f.get("type") for f in g.get("filter") or [] if isinstance(f, dict)), None)
        notes = g.get("note")
        note = notes.get("text") if isinstance(notes, dict) else " ".join(str(n) for n in notes or [] if n)
        year = _year_of(g.get("target_year"))
        sip = sum(_number(s.get("monthly")) for s in g.get("funded_from") or []
                  if str(s.get("type")) in ("sip_from_surplus", "sip_from_partial_surplus")
                  and (_year_of(s.get("from_year")) or 0) <= review_on.year)
        out.append({
            "key": f"goal-{i}",
            "raw": raw,
            "name": _display_goal_name(raw),
            "kind": _goal_kind(raw),
            "rank": ranks.get(raw) or i + 1,
            "year": str(year) if year else None,
            "years_away": (year - review_on.year) if year else None,
            "target": _money(target),
            "gap": _money(gap) if gap >= 1 else None,
            "funded_pct": max(0, min(100, round(covered / total * 100))),
            "status": status,
            "note": note or None,
            "sip_today": _rupees(sip) if sip else None,
            "sources": [{"label": s["label"], "value": _money(s["amount"]), "amount": round(s["amount"]),
                         "detail": s["detail"]} for s in sources],
        })
    out.sort(key=lambda g: (g["rank"] is None, g["rank"] or 0))
    return out


# ------------------------------------------------------------- policies

def _policies(final_state: dict) -> dict:
    """Policies by kind (life, health, ULIP, endowment) plus the cover-gap figures."""
    cd = final_state.get("client_data") or {}
    inv = cd.get("investment_details") or {}
    cats: dict[str, list[dict]] = {"life": [], "health": [], "ulip": [], "endowment": []}
    for p in cd.get("life_insurance") or []:
        if isinstance(p, dict) and (p.get("company_name") or _number(p.get("coverage_value"))):
            cats["life"].append({"name": str(p.get("company_name") or "Life cover"),
                                 "cover": _money(p.get("coverage_value")) if _number(p.get("coverage_value")) else None,
                                 "facts": []})
    for p in cd.get("medical_insurance") or []:
        if isinstance(p, dict) and (p.get("company_name") or _number(p.get("coverage_value"))):
            cats["health"].append({"name": str(p.get("company_name") or "Health cover"),
                                   "cover": _money(p.get("coverage_value")) if _number(p.get("coverage_value")) else None,
                                   "facts": [{"label": "Provided by", "value": str(p.get("policy_type") or "Self")}]})

    def policy_facts(p: dict, term_key: str) -> list[dict]:
        facts = [
            ("Annual premium", _rupees(p["annual_premium"]) if _number(p.get("annual_premium")) else None),
            ("Started", str(_year_of(p.get("commencement_date")) or "") or None),
            ("Premiums for", f"{p['premium_payment_term']} years" if _number(p.get("premium_payment_term")) else None),
            ("Policy term", f"{p[term_key]} years" if _number(p.get(term_key)) else None),
            ("Maturity value", (_money(p["maturity_value"]) + (f" in {p['maturity_year']}" if p.get("maturity_year") else ""))
             if _number(p.get("maturity_value")) else None),
            ("Linked goal", str(p.get("linked_goal") or "") or None),
        ]
        return [{"label": k, "value": v} for k, v in facts if v]

    seen = set()
    for p in (inv.get("ulips") or []) + ((inv.get("retirement_investments") or {}).get("ulip") or []):
        key = (p.get("policy_name"), p.get("commencement_date"))
        if not isinstance(p, dict) or key in seen:
            continue
        seen.add(key)
        cats["ulip"].append({"name": str(p.get("policy_name") or "ULIP"), "cover": None, "facts": policy_facts(p, "policy_term")})
    for p in inv.get("lic_policies") or []:
        if isinstance(p, dict):
            cats["endowment"].append({"name": str(p.get("policy_name") or "Endowment policy"), "cover": None,
                                      "facts": policy_facts(p, "policy_period")})

    premiums = sum(_number(p.get("annual_premium")) for p in (inv.get("lic_policies") or []))
    premiums += sum(_number(q.get("annual_premium")) for q in {(q.get("policy_name"), q.get("commencement_date")): q
                                                           for q in (inv.get("ulips") or [])}.values())
    term = final_state.get("term_insurance_summary") or {}
    existing, needed = _number(term.get("existing_cover")), _number(term.get("total_term_required"))
    life_cover = existing or sum(_number(p.get("coverage_value")) for p in cd.get("life_insurance") or [])
    health_cover = sum(_number(p.get("coverage_value")) for p in cd.get("medical_insurance") or [])
    need_parts = [("Family's future expenses", _number(term.get("pv_of_expenses")), 1),
                  ("Children's education", _number(term.get("kids_education_cost")), 1),
                  ("Loans to clear", _number(term.get("current_liabilities")), 1),
                  ("Liquid assets already held", _number(term.get("liquidable_assets")), -1),
                  ("Existing life cover", existing, -1)]
    labels = {"life": "Life insurance", "health": "Health insurance", "ulip": "ULIPs", "endowment": "Endowment policies"}
    return {
        "life_cover": _money(life_cover) if life_cover else None,
        "health_cover": _money(health_cover) if health_cover else None,
        "annual_premiums": _rupees(premiums) if premiums else None,
        "cover_needed": _money(existing + max(0.0, needed)) if term else None,
        "cover_gap": _money(max(0.0, needed)) if term else None,
        "gap_amount": round(max(0.0, needed)),
        "need_parts": [{"label": l, "value": _money(v), "sign": sg} for l, v, sg in need_parts if v],
        "categories": [{"key": k, "label": labels[k], "items": v} for k, v in cats.items() if v],
    }


# ------------------------------------------------------------- cash flow

def _cashflow_journey(final_state: dict, review_on: date) -> dict | None:
    """Year by year to retirement: monthly income, spending, EMIs and SIPs, with what changes."""
    from .adapter import _retirement_year
    start = review_on.year
    ry = _retirement_year(final_state, review_on)
    if not ry or ry < start:
        return None
    cd = final_state.get("client_data") or {}
    fin = ((cd.get("investment_details") or {}).get("financial_summary") or [{}])[0] or {}
    income = _number(fin.get("monthly_salary")) + _number(fin.get("other_income(rental/interest/other)"))
    expenses = (_number(fin.get("monthly_expenses_excl_emis")) + _number(fin.get("miscellaneous_kids_education_expenses_monthly"))
                + _number(fin.get("annual_vacation_expenses")) / 12)
    existing_sips = sum(_number(m.get("sip_amount")) for m in (cd.get("investment_details") or {}).get("mutual_funds") or [])
    age0 = (cd.get("client_data") or {}).get("client_age")

    plans = {str(p.get("type")): p for p in (final_state.get("optimal_loan_allocation") or {}).get("per_loan") or []}
    loans = []
    for l in final_state.get("liabilities") or cd.get("liabilities") or []:
        if not isinstance(l, dict) or not _number(l.get("emi_amount")):
            continue
        p = plans.get(str(l.get("type")), {})
        end = _year_of(p.get("accelerated_close_date")) or _year_of(p.get("baseline_close_date"))
        if not end:
            m = _months_to_close(_number(l.get("outstanding_balance")), _number(l.get("interest_rate")), _number(l.get("emi_amount")))
            end = (review_on.year * 12 + review_on.month - 1 + m) // 12 if m else ry
        loans.append({"name": str(l.get("type") or "Loan").capitalize(), "emi": _number(l.get("emi_amount")), "end": min(end, ry)})

    goals = _goals(final_state)
    streams = []
    for g in goals:
        name = _display_goal_name(g.get("goal_name"))
        for s in g.get("funded_from") or []:
            if _number(s.get("monthly")) and s.get("from_year"):
                streams.append({"goal": name, "monthly": _number(s["monthly"]), "from": int(s["from_year"]),
                                "to": int(s.get("to_year") or ry), "freed": s.get("type") == "freed_sip"})

    annuity = _number((final_state.get("retirement_annuity") or {}).get("achievable_monthly_annuity"))
    years = []
    for y in range(start, ry + 1):
        emis = sum(l["emi"] for l in loans if y < l["end"])
        sips = existing_sips + sum(s["monthly"] for s in streams if s["from"] <= y < s["to"])
        events = []
        if y == start:
            events.append({"kind": "start", "text": "Plan starts"})
        for l in loans:
            if l["end"] == y and y < ry:
                events.append({"kind": "loan", "text": f"{l['name']} closes", "sub": f"+{_rupees(l['emi'])} / month freed"})
        for s in streams:
            if s["freed"] and s["from"] == y and y > start:
                events.append({"kind": "redirect", "text": f"{_rupees(s['monthly'])} / month to {s['goal']}"})
        for g in goals:
            if _year_of(g.get("target_year")) == y and "retire" not in str(g.get("goal_name", "")).lower():
                events.append({"kind": "goal", "text": _display_goal_name(g.get("goal_name")),
                               "sub": f"{_money(g.get('target_corpus'))} paid out"})
        if y == ry:
            events.append({"kind": "retire", "text": "Retirement",
                           "sub": f"{_money(annuity)} / month income" if annuity else None})
        retired = y == ry
        years.append({
            "year": y,
            "age": age0 + (y - start) if isinstance(age0, int) else None,
            "retired": retired,
            "income": round(annuity if retired else income),
            "expenses": None if retired else round(expenses),
            "emis": None if retired else round(emis),
            "sips": None if retired else round(sips),
            "surplus": None if retired else round(income - expenses - emis - sips),
            "events": events,
        })
    return {"start": start, "retirement_year": ry, "years": years}



def _optional(build, *args):
    """A screen-only block: if it fails, log it and leave it out rather than fail the whole preview."""
    try:
        return build(*args)
    except Exception:  # noqa: BLE001
        logging.getLogger(__name__).exception("deck preview: %s failed", build.__name__)
        return None


def deck_preview(final_state: dict, review_on: date | None = None) -> dict:
    """The client deck as display-ready strings: slides 1-5 by name, every page in "slides"."""
    raw = adapt(final_state, review_on=review_on).to_values()
    include = raw.pop("include", None) or {}
    lists = {k: [i for i in v if isinstance(i, dict) and is_included(i)]
             for k, v in raw.items() if isinstance(v, list)}
    scalars = {k: v for k, v in raw.items() if not isinstance(v, list)}
    samples = _samples()
    scalars, lists = format_numbers(scalars, lists, samples)
    v = derive(scalars, lists, samples)
    slides = _pages(v, lists, include, samples)
    t = lambda key: _text(v, key)  # noqa: E731

    rows = []
    for i in range(1, int(v.get("_assets_rows") or 0) + 1):
        label = t(f"alloc_{i}_label")
        if label:
            rows.append({"label": label, "value": t(f"alloc_{i}_value"), "share": t(f"alloc_{i}_pct")})

    return {
        "cover": {
            "client_display_name": t("client_display_name"),
            "review_date": t("review_date"),
        },
        "personal": {
            "client_name": t("client_name"),
            "client_dob": t("client_dob"),
            "client_age": t("client_age"),
            "retirement_age": t("retirement_age"),
            "retirement_year": t("retirement_year"),
            "spouse_name": t("spouse_name"),
            "spouse_dob": t("spouse_dob"),
            "children": [
                {"name": str(c.get("child_name") or ""), "age": c.get("child_age")}
                for c in ((final_state.get("client_data") or {}).get("client_data") or {}).get("children") or []
                if isinstance(c, dict) and c.get("child_name")
            ],
            "years_to_retirement": t("years_to_retirement"),
            "risk_appetite": t("risk_appetite"),
            "goals": [{"name": str(g.get("name") or ""), "years": str(g.get("years") or "")}
                      for g in lists.get("summary_goal") or []],
            "goals_by_priority": _goals_by_priority(final_state),
            "goal_order_source": final_state.get("goal_order_source"),
            **_family(final_state, review_on or date.today()),
        },
        "cashflow": {
            "gross_monthly_income": t("gross_monthly_income"),
            "monthly_expenses": t("monthly_expenses"),
            "expenses_pct": t("expenses_pct"),
            "monthly_emis": t("monthly_emis"),
            "emis_pct": t("emis_pct"),
            "emi_note": t("emi_note"),
            "monthly_savings": t("monthly_savings"),
            "savings_pct": t("savings_pct"),
            "prepayment_pct": t("prepayment_pct"),
            "monthly_surplus": t("monthly_surplus"),
            "comment": t("cashflow_comment"),
        },
        "position": {
            "total_assets": t("total_assets"),
            "total_liabilities": t("total_liabilities"),
            "net_worth": t("net_worth"),
        },
        "assets": _optional(_asset_mix, final_state),
        "liabilities": _optional(_liabilities, final_state, review_on or date.today()),
        "goals": _optional(_goal_details, final_state, review_on or date.today()),
        "policies": _optional(_policies, final_state),
        "journey": _optional(_cashflow_journey, final_state, review_on or date.today()),
        "allocation": {
            "rows": rows,
            "comment": t("allocation_comment"),
        },
        "slides": slides,
    }

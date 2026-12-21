"""
Loan Prepayment Engine (plan 0011) - pure, deterministic maths.

Implements Armstrong_Capital_Loan_Prepayment_Engine_Final_Logic.docx (spec §1-§14).
No LangGraph, no LLM, no I/O, no printing: everything here is a pure function of its inputs so the
spec can be tested line by line. The LangGraph node `plan_prepayments` is a thin adapter around
`run_prepayment_engine`.

Conventions
- Money is a float in rupees. Rates are decimals (0.085 = 8.5% a year).
- Months are ints. Month 0 is today. The first scheduled EMI falls in month 1. A prepayment in
  month m is applied after that month's EMI (a month-0 prepayment is applied today, before any EMI).
- A loan's `close_month` is therefore the number of EMIs paid.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date
from typing import Callable, Optional

from Financial_Planning.Loan_Prepayment import config as C

STRATEGY_NONE = "no_extra_payment"
PENALTY_KEY = "time_left_to_come_out_of_penalty_period(months)"


# --------------------------------------------------------------------- dates

def month_date(today: date, m: int) -> date:
    """Calendar date of month m: today for m = 0, else the first of the month m months ahead."""
    if m <= 0:
        return today
    idx = today.year * 12 + (today.month - 1) + int(m)
    return date(idx // 12, idx % 12 + 1, 1)


def _year_at(today: date, m: int) -> int:
    return month_date(today, m).year


def _inr(x: float) -> str:
    return f"₹{x:,.0f}"


def closure_funding_gap(state, closure):
    """Only claim a retirement payoff when the selected goal covers the loan."""
    owed = float(closure.get("balance_at_retirement") or 0)
    name = "loan closure: " + str(closure.get("loan_type") or "Loan").lower()
    goals = (state.get("optimal_goal_allocation") or {}).get("goals") or []
    matches = [g for g in goals if str(g.get("goal_name", "")).strip().lower() == name
               and (g.get("loan_closure") or {}).get("loan_index", closure.get("loan_index"))
               == closure.get("loan_index")]
    if len(matches) != 1 or matches[0].get("corpus_gap") is None:
        return owed
    goal = matches[0]
    funded = max(0, float(goal.get("target_corpus") or 0) - float(goal["corpus_gap"]))
    return max(0, round(owed - funded))


def is_loan_closure_goal(goal: dict) -> bool:
    """Loan-closure goals (K1) are left out of goal reserves and the goal-impact comparison.

    `goal_type` is set by add_goals but does not survive goal_prioritization / plan_goals,
    so the goal name is checked as well.
    """
    if not isinstance(goal, dict):
        return False
    if goal.get("goal_type") == "loan_closure":
        return True
    return str(goal.get("goal_name") or "").strip().lower().startswith("loan closure")


# -------------------------------------------------------------- 1. inputs

def normalise_rate(x) -> Optional[float]:
    """None or empty -> None. A value above 1 is a percentage (8.5 -> 0.085)."""
    if x is None or x == "":
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    if math.isnan(v):
        return None
    return v / 100.0 if v > 1 else v


def _num(x) -> Optional[float]:
    if x is None or x == "":
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(v) else v


def validate_loan(loan: dict) -> tuple[dict, list[str], bool]:
    """Spec §2: never invent principal, rate or EMI. Returns (clean, missing, provisional).

    A loan whose core fields are missing (`clean['core_missing']`) is not a prepayment candidate.
    """
    loan = loan or {}
    missing: list[str] = []
    provisional = False

    principal = _num(loan.get("outstanding_balance"))
    emi = _num(loan.get("emi_amount"))
    rate = normalise_rate(loan.get("interest_rate"))

    core_missing = False
    if principal is None or principal <= 0:
        missing.append("outstanding_balance")
        core_missing = True
    if emi is None or emi <= 0:
        missing.append("emi_amount")
        core_missing = True
    if rate is None or rate < 0:
        missing.append("interest_rate")
        core_missing = True
        rate = None
    elif rate == 0:
        missing.append("interest_rate is 0 — verify")
        provisional = True

    non_amortising = False
    if not core_missing and rate and emi <= principal * rate / 12.0:
        missing.append("EMI does not cover interest — verify inputs")
        provisional = True
        non_amortising = True

    treatment = loan.get("prepayment_treatment")
    if treatment not in ("reduce_tenure", "reduce_emi", "either"):
        treatment = None

    min_prepay = _num(loan.get("min_prepayment_amount"))
    max_per_year = _num(loan.get("max_prepayments_per_year"))
    max_per_year = int(max_per_year) if max_per_year is not None and max_per_year >= 0 else None

    earliest = 0
    if loan.get("is_under_penalty_period"):
        earliest = max(0, int(math.ceil(_num(loan.get(PENALTY_KEY)) or 0)))

    clean = {
        "type": str(loan.get("type") or "Loan"),
        "principal": principal if principal and principal > 0 else None,
        "rate": rate,
        "emi": emi if emi and emi > 0 else None,
        "treatment": treatment,
        "min_prepayment": min_prepay,
        "max_per_year": max_per_year,
        "earliest_month": earliest,
        "penalty_months": loan.get(PENALTY_KEY),
        "core_missing": core_missing,
        "non_amortising": non_amortising,
    }
    return clean, missing, provisional or core_missing


# ------------------------------------------------------- 2. amortisation

def emi_for(P: float, r_m: float, n: int) -> float:
    """Spec §9: EMI = P·r(1+r)^n / ((1+r)^n − 1); P/n at zero interest."""
    if n <= 0:
        return float(P)
    if abs(r_m) < 1e-12:
        return P / n
    f = (1.0 + r_m) ** n
    return P * r_m * f / (f - 1.0)


def principal_supported_by_emi(emi: float, r_m: float, n: int) -> float:
    """Present value of n instalments of `emi`: emi·(1−(1+r)^−n)/r; emi·n at zero interest."""
    if n <= 0 or emi <= 0:
        return 0.0
    if abs(r_m) < 1e-12:
        return emi * n
    return emi * (1.0 - (1.0 + r_m) ** (-n)) / r_m


def balance_after(P0: float, r_m: float, emi: float, k: int) -> float:
    """Spec §9 closed form: balance after k EMIs (never below zero)."""
    if abs(r_m) < 1e-12:
        return max(0.0, P0 - k * emi)
    f = (1.0 + r_m) ** k
    return max(0.0, P0 * f - emi * (f - 1.0) / r_m)


@dataclass
class Schedule:
    """Month-by-month amortisation. Index m = month m (index 0 = today, no EMI)."""

    balance: list = field(default_factory=list)     # closing balance of the month
    interest: list = field(default_factory=list)
    outflow: list = field(default_factory=list)     # EMI + prepayment
    emi_paid: list = field(default_factory=list)
    prepaid: list = field(default_factory=list)
    close_month: Optional[int] = None               # None -> not closed within max_months
    total_interest: float = 0.0
    final_emi: float = 0.0
    emi_changes: list = field(default_factory=list)  # (month, old_emi, new_emi) under reduce_emi

    @property
    def closed(self) -> bool:
        return self.close_month is not None


def _tenure_months(P: float, r_m: float, emi: float, max_months: int) -> Optional[int]:
    """Number of instalments (last one partial) to clear P at `emi`; None if it never clears."""
    bal, m = P, 0
    while bal > 0.01 and m < max_months:
        intr = bal * r_m
        if emi <= intr + 1e-9:
            return None
        bal -= min(emi - intr, bal)
        m += 1
    return m if bal <= 0.01 else None


def _simulate(P: float, annual_rate: float, emi: float,
              payment_fn: Callable[[int, float], float],
              treatment: str = "reduce_tenure",
              max_months: int = C.MAX_MONTHS,
              tenure_months: Optional[int] = None) -> Schedule:
    """Core O(n) loop. `payment_fn(month, balance_after_emi)` returns the extra principal to pay."""
    r_m = annual_rate / 12.0
    bal = float(P)
    cur_emi = float(emi)
    s = Schedule(balance=[bal], interest=[0.0], outflow=[0.0], emi_paid=[0.0], prepaid=[0.0])
    if treatment == "reduce_emi" and tenure_months is None:
        tenure_months = _tenure_months(bal, r_m, cur_emi, max_months)

    def apply(m: int) -> None:
        nonlocal bal, cur_emi
        if bal <= 0.01:
            return
        amt = payment_fn(m, bal) or 0.0
        if amt <= 0:
            return
        amt = min(float(amt), bal)
        bal -= amt
        if bal < 0.01:
            bal = 0.0
        s.prepaid[m] += amt
        s.outflow[m] += amt
        s.balance[m] = bal
        if treatment == "reduce_emi" and bal > 0 and tenure_months:
            n_left = tenure_months - m          # months left in the pre-payment tenure
            if n_left >= 1:
                new_emi = emi_for(bal, r_m, n_left)
                if new_emi < cur_emi - 1e-6:
                    s.emi_changes.append((m, cur_emi, new_emi))
                    cur_emi = new_emi

    apply(0)
    m = 0
    while bal > 0.01 and m < max_months:
        intr = bal * r_m
        if cur_emi <= intr + 1e-9:            # non-amortising: stop, leave close_month None
            break
        m += 1
        principal = min(cur_emi - intr, bal)  # last instalment is partial
        bal -= principal
        if bal < 0.01:
            bal = 0.0
        s.balance.append(bal)
        s.interest.append(intr)
        s.emi_paid.append(intr + principal)
        s.outflow.append(intr + principal)
        s.prepaid.append(0.0)
        apply(m)

    if bal <= 0.01:
        s.close_month = m
    s.total_interest = sum(s.interest)
    s.final_emi = cur_emi
    return s


def amortise(P: float, annual_rate: float, emi: float, start_month: int = 0,
             payments: Optional[dict] = None, treatment: str = "reduce_tenure",
             max_months: int = C.MAX_MONTHS) -> Schedule:
    """Spec §9 reducing-balance amortisation with optional extra principal payments.

    `payments` maps month -> extra principal, applied after that month's EMI and capped at the
    balance. `treatment='reduce_tenure'` keeps the EMI and shortens the loan; `'reduce_emi'`
    keeps the original tenure and recomputes the EMI after each payment. `start_month` shifts
    the keys of `payments` (loan month m looks up `payments[m + start_month]`).
    """
    pay = payments or {}
    return _simulate(P, annual_rate, emi, lambda m, _bal: pay.get(m + start_month, 0.0),
                     treatment=treatment, max_months=max_months)


# ------------------------------------------------ 3. affordability, score

def household_affordability(income: float, essential: float, total_emis: float) -> dict:
    """Spec §3 EMI ratio and band."""
    income = float(income or 0)
    essential = float(essential or 0)
    total_emis = float(total_emis or 0)
    if income <= 0:
        return {"emi_ratio": None, "status": "distressed", "e_score": 100,
                "notes": ["income zero/negative — affordability unresolved",
                          "No additional payment is considered until income is verified."]}
    ratio = total_emis / income
    if essential + total_emis > income + C.EPS:
        return {"emi_ratio": ratio, "status": "high_stress", "e_score": 100,
                "notes": ["Essential expenses plus scheduled EMIs exceed income — treated as high stress.",
                          "Aggressive lump sums are blocked; only a limited EMI-reducing payment is considered.",
                          "Shortening tenure does not reduce the EMI ratio."]}
    if ratio < C.EMI_RATIO_CAUTION - C.EPS:
        return {"emi_ratio": ratio, "status": "normal", "e_score": 20,
                "notes": ["Evaluate eligible surplus after emergency and goal reserves."]}
    if ratio <= C.EMI_RATIO_HIGH + C.EPS:
        return {"emi_ratio": ratio, "status": "caution", "e_score": 60,
                "notes": ["Verify stable surplus; avoid payments that materially weaken liquidity or goal funding.",
                          "Payments are capped at 25–50% of safe capacity."]}
    return {"emi_ratio": ratio, "status": "high_stress", "e_score": 100,
            "notes": ["Aggressive lump sums are blocked; only a limited EMI-reducing payment is considered.",
                      "Shortening tenure does not reduce the EMI ratio."]}


def stress_score(income: float, essential: float, total_emis: float) -> int:
    """Spec §4 component S from the post-EMI surplus ratio (config.S_BANDS)."""
    income = float(income or 0)
    if income <= 0:
        return 100
    ratio = (income - float(essential or 0) - float(total_emis or 0)) / income
    if ratio < -C.EPS:
        return 100
    for threshold, score in C.S_BANDS:
        if ratio >= threshold - C.EPS:
            return score
    return 100


def _band(value: float, edges: tuple, scores: tuple) -> int:
    """edges are inclusive upper bounds; scores has one more entry than edges."""
    for edge, score in zip(edges, scores):
        if value <= edge + C.EPS:
            return score
    return scores[-1]


def cost_score(rate: float) -> int:
    """C: below 6% = 20; 6–8% = 40; >8–10% = 60; >10–12% = 80; >12% = 100."""
    if rate < 0.06 - C.EPS:
        return 20
    return _band(rate, (0.08, 0.10, 0.12), (40, 60, 80, 100))


def interest_ratio_score(k_pct: float) -> int:
    """K: remaining interest / principal ×100. <5 = 20; 5–10 = 40; >10–20 = 60; >20–40 = 80; >40 = 100."""
    if k_pct < 5 - C.EPS:
        return 20
    return _band(k_pct, (10, 20, 40), (40, 60, 80, 100))


def tenure_score(years: float) -> int:
    """T: up to 1 year = 20; >1–3 = 40; >3–5 = 60; >5–10 = 80; >10 = 100."""
    return _band(years, (1, 3, 5, 10), (20, 40, 60, 80, 100))


_COMPONENT_NAMES = {"C": "borrowing cost", "E": "household EMI burden", "K": "remaining interest",
                    "T": "remaining tenure", "S": "financial stress"}
_WEIGHTS = {"C": 0.35, "E": 0.20, "K": 0.15, "T": 0.15, "S": 0.15}


def priority_score(loan: dict, schedule: Schedule, e_score: int, s_score: int) -> dict:
    """Spec §4: 0.35C + 0.20E + 0.15K + 0.15T + 0.15S. Ranks loans; never authorises a payment."""
    P = float(loan["principal"])
    comps = {
        "C": cost_score(float(loan["rate"])),
        "E": int(e_score),
        "K": interest_ratio_score(schedule.total_interest / P * 100.0 if P > 0 else 0.0),
        "T": tenure_score((schedule.close_month if schedule.close_month is not None else C.MAX_MONTHS) / 12.0),
        "S": int(s_score),
    }
    score = round(sum(_WEIGHTS[k] * v for k, v in comps.items()), 1)
    top = sorted(comps, key=lambda k: (-_WEIGHTS[k] * comps[k], k))[:2]
    explanation = (f"Score {score}/100, driven mainly by {_COMPONENT_NAMES[top[0]]} ({top[0]}={comps[top[0]]}) "
                   f"and {_COMPONENT_NAMES[top[1]]} ({top[1]}={comps[top[1]]}). The score ranks loans only.")
    return {"score": score, "components": comps, "explanation": explanation}


# ------------------------------------------------- 4. return comparison

_RETURN_KEYS = {"fixed_deposits": ("interest_rate", ("principal_amount", "current_value")),
                "mutual_funds": ("expected_annual_return", ("current_value",))}


def comparable_return(liquid_assets) -> tuple[float, str]:
    """Value-weighted return over liquid assets that carry a rate; else the default planning rate."""
    weight = total = 0.0
    for item in liquid_assets or []:
        if not isinstance(item, dict) or not item:
            continue
        kind = next(iter(item))
        data = item[kind]
        if kind not in _RETURN_KEYS or not isinstance(data, dict):
            continue
        rate_key, value_keys = _RETURN_KEYS[kind]
        rate = normalise_rate(data.get(rate_key))
        value = next((v for v in (_num(data.get(k)) for k in value_keys) if v and v > 0), None)
        if rate is None or rate <= 0 or value is None:
            continue
        weight += value
        total += value * rate
    if weight <= 0:
        return C.DEFAULT_RETURN, "default_planning_rate"
    return total / weight, "weighted_liquid_assets"


def rate_vs_return(loan_rate: float, inv_return: float, source: str) -> dict:
    """Spec §7: D = loan rate − comparable return, with the ±1pp bands (inclusive = inconclusive)."""
    D = loan_rate - inv_return
    if D > C.D_FAVOURED + C.EPS:
        band = "favoured"
    elif D < C.D_UNFAVOURED - C.EPS:
        band = "retain_investment"
    else:
        band = "inconclusive"
    return {"loan_rate": loan_rate, "comparable_return": inv_return, "inv_return": inv_return,
            "return_source": source, "D": D, "band": band,
            "status": "assumed" if source == "default_planning_rate" else "complete"}


# ------------------------------------------------------ 5. liquidity

def reserve_at(m: int, essential_now: float, existing_emergency: float, near_term_goals, today: date) -> dict:
    """Spec §5 reserves at month m.

    Convention: the existing emergency fund is NOT part of the liquid pool, so only the reserve
    shortfall (`additional`) is deducted from eligible assets.
    """
    required = C.EMERGENCY_MONTHS * float(essential_now or 0) * (1.0 + C.INFLATION_RATE) ** (m / 12.0)
    additional = max(0.0, required - float(existing_emergency or 0))
    year = _year_at(today, m)
    near_term = 0.0
    for g in near_term_goals or []:
        if is_loan_closure_goal(g):
            continue
        gap = _num(g.get("corpus_gap")) or 0.0
        target = _num(g.get("target_year"))
        if gap > 0 and target is not None and year <= target <= year + C.NEAR_TERM_GOAL_YEARS:
            near_term += gap
    return {"required": required, "additional": additional, "near_term": near_term, "committed": 0.0}


def safe_capacity_from(eligible: float, reserve: dict) -> float:
    """Spec §5: max(0, eligible − additional emergency reserve − near-term goal reserves − committed)."""
    return max(0.0, eligible - reserve["additional"] - reserve["near_term"] - reserve.get("committed", 0.0))


def candidate_amount(pct: float, capacity: float, balance: float, floor: float) -> Optional[float]:
    """One spec §8 search point: min(pct × safe capacity, balance), rounded down to ROUND_TO
    unless it closes the loan; None when below the minimum."""
    raw = min(pct * capacity, balance)
    if raw <= 0:
        return None
    if raw >= balance - 0.005:
        amount = balance
    else:
        amount = math.floor(raw / C.ROUND_TO + 1e-9) * C.ROUND_TO
    if amount <= 0 or amount < floor - 1e-9:
        return None
    return float(amount)


def payment_floor(min_prepayment: Optional[float]) -> float:
    """Lender minimum when known, else the practical floor."""
    return float(min_prepayment) if min_prepayment is not None else float(C.MIN_PRACTICAL_PAYMENT)


def candidate_amounts(capacity: float, balance: float, pcts=C.CANDIDATE_PCTS,
                      min_prepayment: Optional[float] = None) -> list[float]:
    """Spec §8: 25/50/75/100% of safe capacity, capped at principal, deduplicated, minimum-filtered."""
    floor = payment_floor(min_prepayment)
    out = {a for a in (candidate_amount(p, capacity, balance, floor) for p in pcts) if a is not None}
    return sorted(out)


class CashProjection:
    """Spec §10: future eligible cash, month by month, over the detail window.

    cash[0] = opening; cash[m] = cash[m−1]·(1+growth) + monthly_net + freed SIPs active in m,
    floored at 0. Two buckets are tracked: `pool` (today's liquid pool and its growth) and
    `savings` (accumulated monthly net). Withdrawals draw the pool first. A deficit month
    (negative net) eats savings, then the pool.
    """

    def __init__(self, opening: float, monthly_net: float, freed_sip_schedule: Optional[dict],
                 annual_growth: float, today: date, reserve_fn: Callable[[int], dict],
                 horizon: int = C.DETAIL_WINDOW_MONTHS):
        self.horizon = int(horizon)
        self.opening = max(0.0, float(opening or 0))
        self.monthly_net = float(monthly_net or 0)
        self.g = float(annual_growth or 0) / 12.0
        self.today = today
        sched = {}
        for yr, amt in (freed_sip_schedule or {}).items():
            try:
                sched[int(yr)] = sched.get(int(yr), 0.0) + float(amt or 0)
            except (TypeError, ValueError):
                continue
        self.flow = [0.0] * (self.horizon + 1)
        for m in range(1, self.horizon + 1):
            y = _year_at(today, m)
            self.flow[m] = self.monthly_net + sum(a for yr, a in sched.items() if yr <= y)
        self.reserves = [reserve_fn(m) for m in range(self.horizon + 1)]
        self.withdrawals: dict[int, float] = {}
        self.pool = [0.0] * (self.horizon + 1)
        self.sav = [0.0] * (self.horizon + 1)
        self.split = [(0.0, 0.0)] * (self.horizon + 1)   # (from pool, from savings) per month
        self._recompute(0)

    def copy(self) -> "CashProjection":
        c = CashProjection.__new__(CashProjection)
        c.horizon, c.opening, c.monthly_net, c.g, c.today = self.horizon, self.opening, self.monthly_net, self.g, self.today
        c.flow, c.reserves = self.flow, self.reserves        # read-only, shared
        c.withdrawals = dict(self.withdrawals)
        c.pool, c.sav, c.split = list(self.pool), list(self.sav), list(self.split)
        return c

    def _recompute(self, start: int) -> None:
        g1 = 1.0 + self.g
        for m in range(max(0, start), self.horizon + 1):
            if m == 0:
                p, s = self.opening, 0.0
            else:
                p = self.pool[m - 1] * g1
                s = self.sav[m - 1] * g1 + self.flow[m]
                if s < 0:
                    p += s
                    s = 0.0
                if p < 0:
                    p = 0.0
            w = self.withdrawals.get(m, 0.0)
            fp = fs = 0.0
            if w:
                fp = min(p, w)
                p -= fp
                fs = min(s, w - fp)
                s -= fs
            self.pool[m], self.sav[m], self.split[m] = p, s, (fp, fs)

    def cash(self, m: int) -> float:
        return self.pool[m] + self.sav[m]

    def headroom(self, m: int) -> float:
        r = self.reserves[m]
        return self.cash(m) - r["additional"] - r["near_term"] - r["committed"]

    def safe_capacity(self, m: int) -> float:
        """Spec §5 safe capacity at month m. A payment may not push an already committed later
        payment (another loan's schedule) below its reserves."""
        avail = self.headroom(m)
        if not self.withdrawals or max(self.withdrawals) <= m:
            return max(0.0, avail)
        for k in self.withdrawals:
            if k > m:
                avail = min(avail, self.headroom(k) / (1.0 + self.g) ** (k - m))
        return max(0.0, avail)

    def withdraw(self, m: int, amount: float) -> dict:
        before = self.split[m]
        self.withdrawals[m] = self.withdrawals.get(m, 0.0) + float(amount)
        self._recompute(m)
        after = self.split[m]
        return {"pool": after[0] - before[0], "savings": after[1] - before[1]}


# ------------------------------------------------- 6. per-loan search

def _treatments_for(loan: dict) -> tuple[list[str], bool]:
    t = loan.get("treatment")
    if t in ("reduce_tenure", "reduce_emi"):
        return [t], False
    if t == "either":
        return ["reduce_tenure", "reduce_emi"], False
    return ["reduce_tenure", "reduce_emi"], True     # unknown: simulate both, flag for verification


def _no_payment_result(reason: str) -> dict:
    return {"strategy": STRATEGY_NONE, "treatment": None, "reason": reason, "payments": [], "skipped": [],
            "trail": [], "economic_benefit": 0.0, "pv_interest_avoided": 0.0, "pv_growth_forgone": 0.0,
            "interest_saved": 0.0, "n_payments": 0, "total_paid": 0.0, "min_residual_liquidity": None,
            "high_stress": None}


def evaluate_loan(loan: dict, baseline: Schedule, cash: CashProjection, afford: dict, rvr: dict,
                  other_emis: float, income: float, today: date, provisional: bool = False) -> dict:
    """Search the spec §10 schedules for one loan and pick one by the spec §11 rules.

    Economic benefit (spec §11), discounting monthly at the comparable investment return d:

        economic_benefit    = Σ (baseline outflow − scenario outflow) / (1+d)^m
        pv_interest_avoided = Σ (baseline interest − scenario interest) / (1+d)^m
        pv_growth_forgone   = pv_interest_avoided − economic_benefit

    Identity: outflow = interest + principal, so the difference between the two sums is the
    present-value cost of paying principal earlier than scheduled at the opportunity rate —
    the investment growth the prepaid money would otherwise have earned.

    Returns the chosen trial plus `alternatives`. `cash` is never mutated; every trial runs on a
    copy and each payment is withdrawn from that copy, so later payments only see what is left
    (spec §1: future payments are funded by funds projected for that date).
    """
    P, rate, emi = float(loan["principal"]), float(loan["rate"]), float(loan["emi"])
    r_m = rate / 12.0
    n_base = baseline.close_month
    treatments, unverified = _treatments_for(loan)
    floor = payment_floor(loan.get("min_prepayment"))
    earliest = int(loan.get("earliest_month") or 0)
    max_per_year = loan.get("max_per_year")
    status = afford["status"]
    caution_limited = status == "caution" or rvr["band"] == "inconclusive"

    base_row = {"strategy": STRATEGY_NONE, "treatment": None, "n_payments": 0, "total_paid": 0.0,
                "interest_saved": 0.0, "economic_benefit": 0.0}

    def finish(result: dict, alternatives: list) -> dict:
        result["treatment_unverified"] = unverified
        result["alternatives"] = alternatives + [base_row]
        return result

    if provisional or n_base is None:
        return finish(_no_payment_result("insufficient_inputs"), [])
    if status == "distressed":
        return finish(_no_payment_result("affordability_unresolved"), [])
    if max_per_year == 0:
        return finish(_no_payment_result("lender_rules_block_prepayment"), [])

    d = rvr["inv_return"] / 12.0
    disc = [(1.0 + d) ** -m for m in range(n_base + 1)]
    last_month = min(cash.horizon, n_base - 1)      # no point paying in the closing month

    def run(strategy: str, treatment: str, decide: Callable) -> Optional[dict]:
        """One trial. decide(m, bal, capacity) -> (amount, reason, pct) | 'skip' | None."""
        tcash = cash.copy()
        payments, trail, skipped = [], [], []

        def payment_fn(m: int, bal: float) -> float:
            if m > last_month or m < earliest:
                return 0.0
            cap = tcash.safe_capacity(m)
            decision = decide(m, bal, cap)
            if decision is None:
                return 0.0
            if decision == "skip":
                skipped.append(m)
                return 0.0
            amount, reason, pct = decision
            if max_per_year is not None and sum(1 for p in payments if m - p["month"] < 12) >= max_per_year:
                skipped.append(m)
                return 0.0
            before = tcash.cash(m)
            res = tcash.reserves[m]
            tcash.withdraw(m, amount)
            payments.append({"month": m, "amount": amount, "reason": reason, "pct": pct,
                             "principal_before": bal, "principal_after": max(0.0, bal - amount)})
            trail.append({"month": m, "eligible_assets": before, "emergency_reserve": res["required"],
                          "additional_reserve": res["additional"], "near_term_reserve": res["near_term"],
                          "safe_capacity": cap, "payment": amount, "residual_liquidity": tcash.cash(m)})
            return amount

        sched = _simulate(P, rate, emi, payment_fn, treatment=treatment, tenure_months=n_base)
        if not payments or sched.close_month is None:
            return None
        if strategy == "hybrid" and (len(payments) < 2 or payments[0]["month"] != 0):
            return None                      # same as an immediate / recurring trial
        if strategy == "recurring" and len(payments) == 1:
            strategy = "deferred"            # a single later payment is a deferred schedule

        benefit = pv_int = 0.0
        n_s = len(sched.outflow)
        for m in range(n_base + 1):
            f = disc[m]
            benefit += (baseline.outflow[m] - (sched.outflow[m] if m < n_s else 0.0)) * f
            pv_int += (baseline.interest[m] - (sched.interest[m] if m < n_s else 0.0)) * f
        return {"strategy": strategy, "treatment": treatment, "reason": "", "payments": payments,
                "skipped": skipped, "trail": trail, "economic_benefit": benefit,
                "pv_interest_avoided": pv_int, "pv_growth_forgone": pv_int - benefit,
                "interest_saved": max(0.0, baseline.total_interest - sched.total_interest),
                "n_payments": len(payments), "total_paid": sum(p["amount"] for p in payments),
                "min_residual_liquidity": min(t["residual_liquidity"] for t in trail),
                "close_month": sched.close_month, "scenario_interest": sched.total_interest,
                "final_emi": sched.final_emi, "emi_changes": list(sched.emi_changes),
                "high_stress": None}

    def alt_row(t: dict) -> dict:
        return {k: t[k] for k in ("strategy", "treatment", "n_payments", "total_paid",
                                  "interest_saved", "economic_benefit")}

    def top_alternatives(trials: list) -> list:
        ranked = sorted(trials, key=lambda t: -t["economic_benefit"])
        return [alt_row(t) for t in ranked[:C.ALTERNATIVES_SHOWN]]

    # ---- high stress: only a limited single payment that reduces the EMI (spec §3, §8)
    if status == "high_stress":
        if "reduce_emi" not in treatments or not income or income <= 0:
            return finish(_no_payment_result("high_stress_lump_sum_blocked"), [])
        target_emi = max(0.0, C.EMI_RATIO_HIGH * income - other_emis)
        ratio_before = (other_emis + emi) / income
        trials = []
        info_by_month: dict[int, dict] = {}

        def hs_decide(m0: int):
            def decide(m, bal, cap):
                if m != m0:
                    return None
                supported = principal_supported_by_emi(target_emi, r_m, n_base - m)
                target = max(0.0, bal - supported)
                info_by_month[m0] = {"target_emi": target_emi, "target_prepayment": target}
                if target <= 0 or cap <= 0:
                    return None
                if target <= cap:            # round up so the ratio actually reaches 50%
                    amount = min(math.ceil(target / C.ROUND_TO - 1e-9) * C.ROUND_TO, cap, bal)
                else:                        # capacity is short: do not force an unaffordable payment
                    amount = min(math.floor(cap / C.ROUND_TO + 1e-9) * C.ROUND_TO, bal)
                if amount <= 0 or amount < floor - 1e-9:
                    return None
                when = "today" if m == 0 else f"in {month_date(today, m):%b %Y}"
                return (float(amount),
                        f"Limited payment {when} to bring the household EMI ratio towards 50%: "
                        f"target prepayment {_inr(target)}, safe capacity {_inr(cap)}", None)
            return decide

        for m0 in range(earliest, last_month + 1):
            t = run("immediate" if m0 == 0 else "deferred", "reduce_emi", hs_decide(m0))
            if t is None or t["final_emi"] >= emi - 1e-6:
                continue
            ratio_after = (other_emis + t["final_emi"]) / income
            if ratio_after >= ratio_before - 1e-9:
                continue
            t["high_stress"] = {**info_by_month.get(m0, {}), "emi_ratio_before": ratio_before,
                                "emi_ratio_after": ratio_after}
            trials.append(t)
        if not trials:
            return finish(_no_payment_result("high_stress_lump_sum_blocked"), [])
        # earliest payment that brings the ratio to 50%; if none can, the lowest ratio reachable
        def hs_key(t):
            ratio, month = t["high_stress"]["emi_ratio_after"], t["payments"][0]["month"]
            if ratio <= C.EMI_RATIO_HIGH + 1e-6:
                return (0, month, 0.0)
            return (1, round(ratio, 4), month)
        chosen = min(trials, key=hs_key)
        chosen["reason"] = "cash_flow_improvement"
        return finish(chosen, top_alternatives(trials))

    # ---- D-band gate (spec §7)
    if rvr["band"] == "retain_investment":
        return finish(_no_payment_result("investment_return_exceeds_loan_rate"), [])

    pcts = C.CAUTION_PCTS if caution_limited else C.CANDIDATE_PCTS
    band_note = " — caution band" if caution_limited else ""

    def reduced_note(amount: float, pct: Optional[float]) -> str:
        if pct is not None and pct < 1.0 - 1e-9:
            return f". Reduced to {_inr(amount)} (capped at {pct:.0%} of safe capacity{band_note})"
        return ""

    def at_month(m0: int, pct: float, label: str):
        def decide(m, bal, cap):
            if m != m0:
                return None
            amount = candidate_amount(pct, cap, bal, floor)
            if amount is None:
                return None
            if label == "immediate":
                reason = f"Immediate: safe capacity {_inr(cap)} available today"
            else:
                reason = f"Deferred: capacity builds from projected savings by {month_date(today, m):%b %Y}"
            return amount, reason + reduced_note(amount, pct), pct
        return decide

    def recurring(cadence: int, pct: float, first: int, immediate_pct: Optional[float] = None):
        def decide(m, bal, cap):
            if m == 0 and immediate_pct is not None:
                amount = candidate_amount(immediate_pct, cap, bal, floor)
                if amount is None:
                    return None
                return (amount, f"Immediate: safe capacity {_inr(cap)} available today"
                        + reduced_note(amount, immediate_pct), immediate_pct)
            if m < first or (m - first) % cadence:
                return None
            amount = candidate_amount(pct, cap, bal, floor)
            if amount is None:
                return "skip"
            return amount, f"Recurring review: capacity {_inr(cap)} after reserves" + reduced_note(amount, pct), pct
        return decide

    trials: list[dict] = []
    first_review = max(1, earliest)
    immediate_ok = earliest == 0 and last_month >= 0
    # distinct immediate search points (several percentages can round to the same amount)
    cap0 = cash.safe_capacity(0) if immediate_ok else 0.0
    immediate_pcts, seen = [], set()
    for p in pcts:
        a = candidate_amount(p, cap0, P, floor)
        if a is not None and a not in seen:
            seen.add(a)
            immediate_pcts.append(p)

    for treatment in treatments:
        for p in immediate_pcts:
            trials.append(run("immediate", treatment, at_month(0, p, "immediate")))
        for m0 in range(first_review, last_month + 1):
            for p in C.DEFERRED_PCTS:
                if p in pcts:
                    trials.append(run("deferred", treatment, at_month(m0, p, "deferred")))
        for cadence in C.RECURRING_CADENCES:
            for p in pcts:
                trials.append(run("recurring", treatment, recurring(cadence, p, first_review)))
                for ip in immediate_pcts:
                    trials.append(run("hybrid", treatment, recurring(cadence, p, first_review, ip)))
    trials = [t for t in trials if t is not None]

    if not trials:
        return finish(_no_payment_result("no_safe_capacity"), [])
    alternatives = top_alternatives(trials)
    best = max(t["economic_benefit"] for t in trials)
    if best <= 0:
        return finish(_no_payment_result("no_positive_economic_benefit"), alternatives)

    # spec §11: similar benefit -> prefer liquidity, then fewer payments, then a smaller total
    tolerance = max(C.SIMILAR_ABS, C.SIMILAR_REL * abs(best))
    if best <= tolerance:        # the no-payment baseline is itself "similar" and keeps all liquidity
        return finish(_no_payment_result("no_material_economic_benefit"), alternatives)
    similar = [t for t in trials if t["economic_benefit"] >= best - tolerance]
    chosen = min(similar, key=lambda t: (-t["min_residual_liquidity"], t["n_payments"], t["total_paid"],
                                         -t["economic_benefit"]))
    chosen["reason"] = ("highest_economic_benefit" if chosen["economic_benefit"] >= best - 1e-6
                        else "similar_benefit_more_liquidity")
    return finish(chosen, alternatives)


# ------------------------------------------------------ 7. orchestration

_LIMITATIONS = [
    "goal shortfalls are evaluated for the whole schedule, not per payment",
    "standard reducing-balance amortisation, not lender schedule",
    "projected income and returns are assumptions, not guarantees",
    "freed EMIs go to goals first; the engine's own cash projection only counts an EMI as free "
    "from the loan's natural closing year when goals have not used it",
    "payment dates are searched over a rolling 120-month window; the schedule must be re-run monthly",
]


def _iso(d: Optional[date]) -> Optional[str]:
    return d.isoformat() if d else None


def _add_year(d: dict, year: int, amount: float) -> None:
    if amount > 0.005:
        d[year] = d.get(year, 0.0) + float(amount)


def run_prepayment_engine(inputs: dict) -> dict:
    """Run the whole engine. `inputs` keys: liabilities, income, essential_expenses,
    existing_emergency_fund, ending_liquid_pool, ending_monthly_surplus, ending_freed_sip_schedule,
    goals, liquid_assets, today, guard_reason. Returns the structure in plan 0011 §Contract."""
    today: date = inputs.get("today") or date.today()
    liabilities = [l for l in (inputs.get("liabilities") or []) if isinstance(l, dict)]
    income = float(inputs.get("income") or 0)
    essential = float(inputs.get("essential_expenses") or 0)
    emergency = float(inputs.get("existing_emergency_fund") or 0)
    pool = float(inputs.get("ending_liquid_pool") or 0)
    surplus = float(inputs.get("ending_monthly_surplus") or 0)
    freed_sips = inputs.get("ending_freed_sip_schedule") or {}
    goals = [g for g in (inputs.get("goals") or []) if isinstance(g, dict)]
    guard_reason = inputs.get("guard_reason")

    # 1. validate + baseline
    loans = []
    for i, raw in enumerate(liabilities):
        clean, missing, provisional = validate_loan(raw)
        base = None
        if not clean["core_missing"]:
            base = amortise(clean["principal"], clean["rate"], clean["emi"])
        loans.append({"index": i, "clean": clean, "missing": missing, "provisional": provisional,
                      "baseline": base})

    # 2. household affordability (all loans' EMIs)
    total_emis = sum((_num(l.get("emi_amount")) or 0.0) for l in liabilities)
    afford = household_affordability(income, essential, total_emis)
    s_score = stress_score(income, essential, total_emis)
    afford["s_score"] = s_score

    # 3. priority score + ranking
    for L in loans:
        L["priority"] = None
        if L["baseline"] is not None:
            L["priority"] = priority_score(L["clean"], L["baseline"], afford["e_score"], s_score)
    ranked = sorted(loans, key=lambda L: (
        0 if L["priority"] else 1,
        -(L["priority"]["score"] if L["priority"] else 0.0),
        -(L["clean"]["rate"] or 0.0),
        -(L["clean"]["principal"] or 0.0),
        L["index"]))

    # 4. shared cash projection + return comparison
    inv_return, return_source = comparable_return(inputs.get("liquid_assets"))
    # Standalone callers historically supply a pre-EMI budget.
    net_budget = inputs.get("surplus_after_emis", False)
    monthly_net = surplus if net_budget else surplus - total_emis
    budget_basis = "post-goal surplus after EMIs" if net_budget else "post-goal surplus less EMIs"
    cash = CashProjection(pool, monthly_net, freed_sips, inv_return, today,
                          lambda m: reserve_at(m, essential, emergency, goals, today))
    r0 = cash.reserves[0]
    liquidity_today = {"eligible_assets": cash.cash(0), "emergency_reserve_required": r0["required"],
                       "existing_emergency_fund": emergency, "additional_reserve": r0["additional"],
                       "near_term_reserve": r0["near_term"], "safe_capacity": cash.safe_capacity(0)}

    # 5-6. evaluate in rank order against the shared cash
    per_loan_by_index: dict[int, dict] = {}
    # The planner models SIPs in full 12-month blocks. Keep the standalone
    # engine's calendar-year output for callers using calendar schedules.
    def release_year(month):
        return today.year + (month + 11) // 12 if inputs.get("whole_year_sips") else _year_at(today, month)

    freed_timeline: dict[int, float] = {}
    for L in ranked:
        clean, base = L["clean"], L["baseline"]
        rvr = rate_vs_return(clean["rate"], inv_return, return_source) if clean["rate"] is not None else None
        if base is None:
            choice = {**_no_payment_result("insufficient_inputs"), "treatment_unverified": clean["treatment"] is None,
                      "alternatives": []}
        elif guard_reason:
            choice = {**_no_payment_result(str(guard_reason)), "treatment_unverified": clean["treatment"] is None,
                      "alternatives": []}
        else:
            other_emis = max(0.0, total_emis - clean["emi"])
            choice = evaluate_loan(clean, base, cash, afford, rvr, other_emis, income, today,
                                   provisional=L["provisional"])
            for p in choice["payments"]:                 # commit to the shared projection
                cash.withdraw(p["month"], p["amount"])

        paid = choice["strategy"] != STRATEGY_NONE
        emi, P = clean["emi"], clean["principal"]
        base_close = base.close_month if base is not None else None
        new_close = choice.get("close_month", base_close) if paid else base_close
        revised_emi = choice.get("final_emi", emi) if paid else emi
        scenario_interest = choice.get("scenario_interest") if paid else (base.total_interest if base else None)

        # 7. freed cash flow (spec §14: only count an EMI as freed when it actually reduces/ends)
        freed: dict[int, float] = {}
        if base is not None and new_close is not None:
            if paid and choice["treatment"] == "reduce_emi":
                for (m, old, new) in choice.get("emi_changes", []):
                    _add_year(freed, release_year(m), old - new)
                _add_year(freed, release_year(new_close), revised_emi)
            else:
                _add_year(freed, release_year(new_close), emi)
        for yr, amt in freed.items():
            _add_year(freed_timeline, yr, amt)

        schedule = [{"date": _iso(month_date(today, p["month"])), "month": p["month"], "amount": p["amount"],
                     "treatment": choice["treatment"], "reason": p["reason"],
                     "principal_before": p["principal_before"], "principal_after": p["principal_after"]}
                    for p in choice["payments"]]
        if choice["strategy"] in ("recurring", "hybrid"):
            schedule += [{"date": _iso(month_date(today, m)), "month": m, "amount": 0.0,
                          "treatment": choice["treatment"],
                          "reason": "skipped — safe capacity below minimum"}
                         for m in choice["skipped"][:C.SKIPPED_REVIEWS_SHOWN]]
            schedule.sort(key=lambda e: e["month"])
        liquidity = [{"date": _iso(month_date(today, t["month"])), **{k: v for k, v in t.items() if k != "month"}}
                     for t in choice["trail"]]

        per_loan_by_index[L["index"]] = {
            "type": clean["type"],
            "status": "provisional" if L["provisional"] else "ok",
            "missing_inputs": list(L["missing"]),
            "priority": L["priority"],
            "rate_vs_return": ({k: v for k, v in rvr.items() if k != "inv_return"} if rvr else None),
            "strategy": choice["strategy"],
            "treatment": choice["treatment"],
            "treatment_unverified": bool(choice.get("treatment_unverified")),
            "reason": choice["reason"],
            "schedule": schedule,
            "outcome": {
                "principal_before": P,
                "principal_after_payments": (choice["payments"][-1]["principal_after"] if choice["payments"] else P),
                "emi_before": emi,
                "revised_emi": revised_emi,
                "baseline_close_date": _iso(month_date(today, base_close)) if base_close is not None else None,
                "new_close_date": _iso(month_date(today, new_close)) if new_close is not None else None,
                "baseline_months": base_close,
                "new_months": new_close,
                "baseline_interest": base.total_interest if base is not None else None,
                "scenario_interest": scenario_interest,
                "interest_saved": choice["interest_saved"],
                "total_prepaid": choice["total_paid"],
            },
            "liquidity": liquidity,
            "comparison": {"economic_benefit": choice["economic_benefit"],
                           "pv_interest_avoided": choice["pv_interest_avoided"],
                           "pv_growth_forgone": choice["pv_growth_forgone"],
                           "alternatives": choice["alternatives"]},
            "high_stress": choice.get("high_stress"),
            "freed_by_year": freed,
            "earliest_permitted_month": clean["earliest_month"],
            "penalty_expires_in_months": clean["penalty_months"],
        }

    per_loan = [per_loan_by_index[i] for i in sorted(per_loan_by_index)]

    # 8. totals. The pool draw is expressed in today's rupees (discounted at the pool's own growth
    #    rate) because plan_goals deducts it from today's liquid pool.
    g1 = 1.0 + cash.g
    pool_today = sum(fp / g1 ** m for m, (fp, _fs) in enumerate(cash.split))
    pool_nominal = sum(fp for fp, _fs in cash.split)
    savings_drawn = sum(fs for _fp, fs in cash.split)
    totals = {
        "allocated_lump_sum": min(pool_today, cash.opening),
        "allocated_lump_sum_nominal": pool_nominal,
        "allocated_monthly_surplus": max(0.0, monthly_net) if savings_drawn > 0.005 else 0.0,
        "savings_drawn_nominal": savings_drawn,
        "total_prepaid": sum(p["outcome"]["total_prepaid"] for p in per_loan),
        "total_interest_saved": sum(p["outcome"]["interest_saved"] for p in per_loan),
        "total_economic_benefit": sum(p["comparison"]["economic_benefit"] for p in per_loan),
    }

    # audit trail (spec §13)
    missing_inputs: list[str] = []
    for p in per_loan:
        for item in p["missing_inputs"]:
            missing_inputs.append(f"{p['type']}: {item}")
    for L in loans:
        c = L["clean"]
        if c["treatment"] is None:
            missing_inputs.append(f"{c['type']}: lender prepayment treatment (reduce EMI / tenure) — verify with lender")
        if c["min_prepayment"] is None:
            missing_inputs.append(f"{c['type']}: lender minimum prepayment amount")
        if c["max_per_year"] is None:
            missing_inputs.append(f"{c['type']}: lender prepayment frequency restriction")
    missing_inputs += ["spouse income (joint household) not captured",
                       "overdue / missed repayment status not captured",
                       "per-asset availability / pledged status not captured",
                       "lender's actual amortisation schedule not captured"]
    if return_source == "default_planning_rate":
        missing_inputs.append("approved return assumption for liquid assets (default planning rate used)")

    assumptions = [
        f"Essential expenses = monthly expenses excl. EMIs + kids/misc monthly expenses ({_inr(essential)}); vacation excluded.",
        f"Emergency reserve = {C.EMERGENCY_MONTHS} × essential expenses, inflated at {C.INFLATION_RATE:.0%} a year for future dates.",
        "The existing emergency fund is not part of the liquid pool, so only the reserve shortfall is deducted "
        "from eligible assets (one consistent convention, spec §5).",
        "Eligible assets = liquid pool left after goal funding (ending_liquid_pool); goal-linked money is never reused.",
        f"Monthly prepayment capacity = {budget_basis} = {_inr(monthly_net)}.",
        f"Comparable return {inv_return:.2%} ({return_source}); also used as the discount rate and cash growth rate.",
        f"Goals due within {C.NEAR_TERM_GOAL_YEARS} years with an unfunded gap are reserved; loan-closure goals are excluded.",
        "Income = monthly salary + other income; spouse income is not captured.",
        "No overdue or missed repayments are assumed.",
        "All liquid-pool assets are treated as available; fixed deposits are treated as breakable.",
        "Lender minimum defaults to a practical floor of "
        f"{_inr(C.MIN_PRACTICAL_PAYMENT)}; frequency is unrestricted unless supplied.",
        "Where the lender's treatment is unknown both 'reduce tenure' and 'reduce EMI' are simulated and the "
        "result is flagged treatment_unverified.",
        "Penalty periods are treated as the earliest permitted payment month; penalties are not costed.",
        "Taxes, prepayment penalties and the fixed/floating distinction are excluded (spec).",
    ]
    if guard_reason:
        assumptions.append(f"Goal safeguard active ({guard_reason}): no additional payment is evaluated.")

    next_idx = today.year * 12 + today.month          # first of next month
    return {
        "ranking": [L["clean"]["type"] for L in ranked],
        "affordability": afford,
        "per_loan": per_loan,
        "freed_timeline": {k: float(v) for k, v in sorted(freed_timeline.items())},
        "totals": totals,
        "liquidity_today": liquidity_today,
        "goals": {"before": [], "after": []},
        "goal_safeguard_rejection": None,
        "recommended_strategy": ("prepay" if any(p["strategy"] != STRATEGY_NONE for p in per_loan)
                                 else STRATEGY_NONE),
        "review": {
            "frequency": "monthly",
            "next_review_date": date(next_idx // 12, next_idx % 12 + 1, 1).isoformat(),
            "triggers": list(C.REVIEW_TRIGGERS),
            "stop_rule": "stop additional payments once the loan closes",
        },
        "audit": {
            "assumptions": assumptions,
            "data_sources": {
                "loans": "client_data.liabilities",
                "income_and_expenses": "investment_details.financial_summary[0]",
                "eligible_assets": "goal_funding[-1].ending_liquid_pool",
                "monthly_savings": budget_basis if net_budget else "goal_funding[-1].ending_monthly_surplus − total EMIs",
                "freed_sips": "ending_freed_sip_schedule" if freed_sips else "No future releases reserved for prepayment",
                "goals": "goal_funding[-1].goals",
                "comparable_return": return_source,
                "remaining_tenure": "derived from principal, rate and EMI",
                "valuation_date": today.isoformat(),
            },
            "missing_inputs": missing_inputs,
            "limitations": list(_LIMITATIONS),
            "advisor_approval_status": "pending_advisor_review",
        },
    }

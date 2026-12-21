"""Plan 0011: the deterministic loan prepayment engine, tested against the Armstrong Capital
spec (Armstrong_Capital_Loan_Prepayment_Engine_Final_Logic.docx). Pure functions; no workflow."""

import random
import time
from datetime import date

import pytest

from Financial_Planning.Loan_Prepayment import config as C
from Financial_Planning.Loan_Prepayment.engine import (
    CashProjection,
    amortise,
    balance_after,
    candidate_amounts,
    comparable_return,
    cost_score,
    emi_for,
    household_affordability,
    interest_ratio_score,
    normalise_rate,
    principal_supported_by_emi,
    priority_score,
    rate_vs_return,
    reserve_at,
    run_prepayment_engine,
    safe_capacity_from,
    stress_score,
    tenure_score,
    validate_loan,
)

TODAY = date(2026, 11, 15)
EMI_20L = emi_for(2_000_000, 0.10 / 12, 120)


def loan(kind="Home loan", balance=2_000_000, rate=0.10, emi=None, **extra):
    emi = emi if emi is not None else round(emi_for(balance, rate / 12, 120), 2)
    return {"type": kind, "outstanding_balance": balance, "interest_rate": rate, "emi_amount": emi, **extra}


def household(**overrides):
    """A healthy household: EMI ratio ~11%, emergency fund in place, default 8% return."""
    base = {
        "liabilities": [loan()],
        "income": 250_000,
        "essential_expenses": 80_000,
        "existing_emergency_fund": 480_000,
        "ending_liquid_pool": 600_000,
        "ending_monthly_surplus": 60_000,
        "ending_freed_sip_schedule": {},
        "goals": [],
        "liquid_assets": [],
        "today": TODAY,
        "guard_reason": None,
    }
    base.update(overrides)
    return base


def test_net_and_legacy_surplus_produce_same_prepayments():
    legacy = household()
    net = legacy["ending_monthly_surplus"] - legacy["liabilities"][0]["emi_amount"]
    result = run_prepayment_engine(household(ending_monthly_surplus=net, surplus_after_emis=True))
    reference = run_prepayment_engine(legacy)
    assert result["per_loan"] == reference["per_loan"]
    assert result["freed_timeline"] == reference["freed_timeline"]


def payments_of(per_loan):
    return [e for e in per_loan["schedule"] if e["amount"] > 0]


# --------------------------------------------------------- spec §9 formulas

def test_emi_formula_matches_spec_illustration():
    assert EMI_20L == pytest.approx(26430, abs=1)


def test_zero_rate_emi_and_balance():
    assert emi_for(120_000, 0.0, 12) == pytest.approx(10_000)
    assert balance_after(120_000, 0.0, 10_000, 5) == pytest.approx(70_000)
    s = amortise(120_000, 0.0, 10_000)
    assert s.close_month == 12 and s.total_interest == 0
    assert principal_supported_by_emi(10_000, 0.0, 12) == pytest.approx(120_000)


def test_amortisation_matches_closed_form_balance_and_closes_exactly():
    s = amortise(2_000_000, 0.10, EMI_20L)
    assert s.close_month == 120
    for k in (1, 12, 60, 119):
        assert s.balance[k] == pytest.approx(balance_after(2_000_000, 0.10 / 12, EMI_20L, k), abs=0.5)
    assert s.balance[-1] == 0
    assert s.total_interest == pytest.approx(EMI_20L * 120 - 2_000_000, abs=5)
    assert principal_supported_by_emi(EMI_20L, 0.10 / 12, 120) == pytest.approx(2_000_000, abs=1)


def test_final_instalment_is_partial_not_overpaid():
    s = amortise(500_000, 0.095, 15_000)           # not a whole number of EMIs
    assert s.emi_paid[-1] < 15_000
    assert sum(s.emi_paid) == pytest.approx(500_000 + s.total_interest, abs=0.5)


def test_both_treatments():
    base = amortise(2_000_000, 0.10, EMI_20L)
    tenure = amortise(2_000_000, 0.10, EMI_20L, payments={0: 200_000}, treatment="reduce_tenure")
    cut = amortise(2_000_000, 0.10, EMI_20L, payments={0: 200_000}, treatment="reduce_emi")
    # keep the EMI, shorten the loan
    assert tenure.close_month < base.close_month
    assert tenure.final_emi == pytest.approx(EMI_20L)
    # keep the tenure, reduce the EMI
    assert cut.close_month == base.close_month
    assert cut.final_emi == pytest.approx(emi_for(1_800_000, 0.10 / 12, 120), abs=0.01)
    assert cut.emi_changes and cut.emi_changes[0][0] == 0
    # both save interest; shortening tenure saves more
    assert base.total_interest > cut.total_interest > tenure.total_interest
    # a payment is capped at the balance and nothing is paid after closure
    closed = amortise(100_000, 0.10, 10_000, payments={3: 5_000_000, 8: 50_000})
    assert closed.close_month == 3 and len(closed.balance) == 4
    assert closed.prepaid[3] == pytest.approx(closed.balance[2] * (1 + 0.10 / 12) - 10_000, abs=0.5)


def test_normalise_rate():
    assert normalise_rate(None) is None and normalise_rate("") is None and normalise_rate("abc") is None
    assert normalise_rate(8.5) == pytest.approx(0.085)
    assert normalise_rate(0.085) == pytest.approx(0.085)
    assert normalise_rate(0) == 0


# ------------------------------------------------------ spec §3 / §4 bands

@pytest.mark.parametrize("rate, score", [
    (0.0599, 20), (0.06, 40), (0.08, 40), (0.0801, 60), (0.10, 60), (0.1001, 80), (0.12, 80), (0.1201, 100),
])
def test_borrowing_cost_band_edges(rate, score):
    assert cost_score(rate) == score


@pytest.mark.parametrize("k, score", [(4.99, 20), (5, 40), (10, 40), (10.01, 60), (20, 60), (20.01, 80),
                                      (40, 80), (40.01, 100)])
def test_interest_ratio_band_edges(k, score):
    assert interest_ratio_score(k) == score


@pytest.mark.parametrize("years, score", [(1, 20), (1.01, 40), (3, 40), (3.01, 60), (5, 60), (5.01, 80),
                                          (10, 80), (10.01, 100)])
def test_tenure_band_edges(years, score):
    assert tenure_score(years) == score


@pytest.mark.parametrize("emis, status, e_score", [
    (29_999, "normal", 20), (30_000, "caution", 60), (50_000, "caution", 60), (50_001, "high_stress", 100),
])
def test_emi_ratio_band_edges(emis, status, e_score):
    out = household_affordability(100_000, 10_000, emis)
    assert (out["status"], out["e_score"]) == (status, e_score)
    assert out["emi_ratio"] == pytest.approx(emis / 100_000)


def test_expenses_plus_emis_above_income_is_high_stress_whatever_the_ratio():
    out = household_affordability(100_000, 80_000, 25_000)
    assert out["emi_ratio"] == pytest.approx(0.25) and out["status"] == "high_stress" and out["e_score"] == 100


def test_zero_or_negative_income_is_distressed_without_a_ratio():
    for income in (0, -5_000):
        out = household_affordability(income, 50_000, 20_000)
        assert out["status"] == "distressed" and out["emi_ratio"] is None and out["e_score"] == 100
        assert stress_score(income, 50_000, 20_000) == 100


@pytest.mark.parametrize("surplus, score", [(20_000, 0), (19_999, 25), (10_000, 25), (9_999, 50), (5_000, 50),
                                            (4_999, 75), (0, 75), (-1, 100)])
def test_stress_bands(surplus, score):
    assert stress_score(100_000, 50_000, 50_000 - surplus) == score


def test_priority_score_formula():
    clean, missing, provisional = validate_loan(loan())
    assert not missing and not provisional
    base = amortise(clean["principal"], clean["rate"], clean["emi"])
    out = priority_score(clean, base, e_score=20, s_score=25)
    # 10% -> C 60; interest/principal ~58.6% -> K 100; 10 years -> T 80
    assert out["components"] == {"C": 60, "E": 20, "K": 100, "T": 80, "S": 25}
    assert out["score"] == round(0.35 * 60 + 0.20 * 20 + 0.15 * 100 + 0.15 * 80 + 0.15 * 25, 1)   # 55.8
    assert 0 <= out["score"] <= 100 and "borrowing cost" in out["explanation"]


# ----------------------------------------------------------------- spec §7

@pytest.mark.parametrize("loan_rate, inv, band", [
    (0.09, 0.08, "inconclusive"),          # exactly +1pp
    (0.07, 0.08, "inconclusive"),          # exactly -1pp
    (0.08, 0.08, "inconclusive"),
    (0.0901, 0.08, "favoured"),
    (0.0699, 0.08, "retain_investment"),
])
def test_rate_vs_return_bands(loan_rate, inv, band):
    assert rate_vs_return(loan_rate, inv, "weighted_liquid_assets")["band"] == band


def test_comparable_return_is_value_weighted_and_defaults_to_planning_rate():
    assert comparable_return([]) == (C.DEFAULT_RETURN, "default_planning_rate")
    assert comparable_return([{"direct_equity": {"portfolio_value": 500_000}}])[1] == "default_planning_rate"
    rate, source = comparable_return([
        {"fixed_deposits": {"principal_amount": 300_000, "interest_rate": 7}},       # percent form
        {"mutual_funds": {"current_value": 100_000, "expected_annual_return": 0.12}},
        {"mutual_funds": {"current_value": 900_000}},                                 # no rate: left out
    ])
    assert source == "weighted_liquid_assets"
    assert rate == pytest.approx((300_000 * 0.07 + 100_000 * 0.12) / 400_000)
    assert rate_vs_return(0.10, C.DEFAULT_RETURN, "default_planning_rate")["status"] == "assumed"


# ------------------------------------------------- spec §5, §8, §12 example

def test_spec_section_12_worked_example():
    goals = [{"goal_name": "Car", "target_year": 2027, "corpus_gap": 120_000},
             {"goal_name": "House", "target_year": 2035, "corpus_gap": 9_000_000},              # not near-term
             {"goal_name": "Loan Closure: Home loan", "target_year": 2027, "corpus_gap": 2_000_000}]  # excluded
    reserve = reserve_at(0, 80_000, 0, goals, TODAY)
    assert reserve["required"] == pytest.approx(480_000)
    assert reserve["additional"] == pytest.approx(480_000)
    assert reserve["near_term"] == pytest.approx(120_000)
    capacity = safe_capacity_from(800_000, reserve)
    assert capacity == pytest.approx(200_000)
    assert candidate_amounts(capacity, 2_000_000) == [50_000, 100_000, 150_000, 200_000]

    out = run_prepayment_engine(household(existing_emergency_fund=0, ending_liquid_pool=800_000, goals=goals))
    today = out["liquidity_today"]
    assert today["eligible_assets"] == pytest.approx(800_000)
    assert today["emergency_reserve_required"] == pytest.approx(480_000)
    assert today["near_term_reserve"] == pytest.approx(120_000)
    assert today["safe_capacity"] == pytest.approx(200_000)
    assert out["per_loan"][0]["outcome"]["emi_before"] == pytest.approx(26430, abs=1)
    assert out["per_loan"][0]["outcome"]["baseline_months"] == 120


def test_existing_emergency_fund_is_deducted_once():
    full = reserve_at(0, 80_000, 480_000, [], TODAY)
    part = reserve_at(0, 80_000, 300_000, [], TODAY)
    assert full["additional"] == 0 and part["additional"] == pytest.approx(180_000)
    assert safe_capacity_from(500_000, full) == pytest.approx(500_000)
    # essential expenses are projected forward with inflation
    assert reserve_at(12, 80_000, 0, [], TODAY)["required"] == pytest.approx(480_000 * (1 + C.INFLATION_RATE))


def test_candidates_are_capped_deduplicated_and_filtered_by_minimum():
    # capped at principal: every percentage closes the loan -> one candidate
    assert candidate_amounts(4_000_000, 100_000) == [100_000]
    # rounded down to Rs 1,000; below the practical floor is dropped
    assert candidate_amounts(30_000, 1_000_000) == [15_000, 22_000, 30_000]
    # lender minimum replaces the practical floor
    assert candidate_amounts(30_000, 1_000_000, min_prepayment=25_000) == [30_000]
    assert candidate_amounts(30_000, 1_000_000, min_prepayment=0) == [7_000, 15_000, 22_000, 30_000]
    assert candidate_amounts(0, 1_000_000) == []
    assert candidate_amounts(200_000, 2_000_000, pcts=C.CAUTION_PCTS) == [50_000, 100_000]


def test_deferred_payment_waits_for_projected_savings():
    """Spec §12: no safe surplus today, projected savings create one in month 4."""
    goals = [{"goal_name": "Car", "target_year": 2028, "corpus_gap": 120_000}]
    inputs = household(existing_emergency_fund=0, ending_liquid_pool=450_000, goals=goals,
                       ending_monthly_surplus=50_000 + round(EMI_20L, 2))       # monthly net = 50,000
    cash = CashProjection(450_000, 50_000, {}, C.DEFAULT_RETURN, TODAY,
                          lambda m: reserve_at(m, 80_000, 0, goals, TODAY))
    floor = C.MIN_PRACTICAL_PAYMENT
    assert cash.safe_capacity(0) == 0
    assert all(cash.safe_capacity(m) < floor for m in range(0, 4))
    assert cash.safe_capacity(4) >= floor

    out = run_prepayment_engine(inputs)
    p = out["per_loan"][0]
    assert out["liquidity_today"]["safe_capacity"] == 0
    assert p["strategy"] in {"deferred", "recurring"}
    pays = payments_of(p)
    assert pays and min(e["month"] for e in pays) >= 4
    assert all(e["month"] != 0 for e in pays)
    for row in p["liquidity"]:                       # reserves are never breached at a payment date
        assert row["payment"] <= row["safe_capacity"] + 1e-6
        assert row["residual_liquidity"] >= row["additional_reserve"] + row["near_term_reserve"] - 1e-6
    assert p["outcome"]["interest_saved"] > 0


def test_future_payments_use_only_what_is_left_after_earlier_ones():
    cash = CashProjection(1_000_000, 20_000, {2028: 10_000}, 0.08, TODAY,
                          lambda m: reserve_at(m, 50_000, 300_000, [], TODAY))
    before = [cash.cash(m) for m in (0, 6, 24)]
    trial = cash.copy()
    split = trial.withdraw(0, 400_000)
    assert split == {"pool": pytest.approx(400_000), "savings": 0}
    assert trial.cash(0) == pytest.approx(600_000)
    assert trial.cash(6) < before[1] - 400_000            # the withdrawn money also stops growing
    assert [cash.cash(m) for m in (0, 6, 24)] == before   # the original projection is untouched
    # freed SIPs start in January of their year (month 14 = Jan 2028)
    assert cash.flow[13] == pytest.approx(20_000) and cash.flow[14] == pytest.approx(30_000)
    # a payment may not push a later committed payment below its reserves
    cash.withdraw(12, cash.safe_capacity(12))
    assert cash.safe_capacity(0) < 1_000                  # everything spare is already committed to month 12


# ------------------------------------------------------------- safeguards

def test_income_zero_is_distressed_and_blocks_payment():
    out = run_prepayment_engine(household(income=0))
    assert out["affordability"]["status"] == "distressed"
    p = out["per_loan"][0]
    assert p["strategy"] == "no_extra_payment" and p["reason"] == "affordability_unresolved"
    assert payments_of(p) == [] and out["totals"]["allocated_lump_sum"] == 0


def high_stress_household(**overrides):
    big = loan(balance=4_000_000, rate=0.09, emi=55_000)
    base = dict(liabilities=[big], income=100_000, essential_expenses=30_000, existing_emergency_fund=180_000,
                ending_liquid_pool=2_000_000, ending_monthly_surplus=60_000)
    base.update(overrides)
    return household(**base)


def test_high_stress_allows_only_a_limited_emi_reducing_payment():
    out = run_prepayment_engine(high_stress_household())
    assert out["affordability"]["status"] == "high_stress"
    assert out["affordability"]["emi_ratio"] == pytest.approx(0.55)
    p = out["per_loan"][0]
    assert p["strategy"] in {"immediate", "deferred"}             # never recurring / hybrid
    assert p["treatment"] == "reduce_emi"
    assert len(payments_of(p)) == 1
    hs = p["high_stress"]
    assert hs["emi_ratio_before"] == pytest.approx(0.55)
    assert hs["emi_ratio_after"] <= 0.50 + 1e-9
    assert hs["target_emi"] == pytest.approx(50_000)
    assert p["outcome"]["revised_emi"] <= 50_000 + 1e-6
    assert p["outcome"]["new_months"] == p["outcome"]["baseline_months"]      # tenure unchanged
    assert p["reason"] == "cash_flow_improvement"
    # the payment is the targeted amount, not the whole safe capacity
    assert payments_of(p)[0]["amount"] < out["liquidity_today"]["safe_capacity"]
    # the freed cash flow is the EMI reduction, not the old EMI (spec §14)
    assert min(p["freed_by_year"].values()) == pytest.approx(55_000 - p["outcome"]["revised_emi"], abs=1)


def test_high_stress_with_short_capacity_still_lowers_the_ratio_or_pays_nothing():
    out = run_prepayment_engine(high_stress_household(ending_liquid_pool=150_000, ending_monthly_surplus=55_000))
    p = out["per_loan"][0]
    if p["strategy"] != "no_extra_payment":
        assert p["treatment"] == "reduce_emi" and len(payments_of(p)) == 1
        assert p["high_stress"]["emi_ratio_after"] < p["high_stress"]["emi_ratio_before"]
    else:
        assert p["reason"] == "high_stress_lump_sum_blocked"


def test_high_stress_is_blocked_when_the_lender_only_shortens_tenure():
    out = run_prepayment_engine(high_stress_household(
        liabilities=[loan(balance=4_000_000, rate=0.09, emi=55_000, prepayment_treatment="reduce_tenure")]))
    p = out["per_loan"][0]
    assert p["strategy"] == "no_extra_payment" and p["reason"] == "high_stress_lump_sum_blocked"


def test_investment_return_above_loan_rate_means_no_prepayment():
    out = run_prepayment_engine(household(
        liabilities=[loan(rate=0.07)],
        liquid_assets=[{"fixed_deposits": {"principal_amount": 600_000, "interest_rate": 0.10}}]))
    p = out["per_loan"][0]
    assert p["rate_vs_return"]["band"] == "retain_investment"
    assert p["rate_vs_return"]["D"] == pytest.approx(-0.03)
    assert p["strategy"] == "no_extra_payment"
    assert p["reason"] in {"no_positive_economic_benefit", "investment_return_exceeds_loan_rate"}


def test_missing_rate_is_provisional_and_never_invented():
    out = run_prepayment_engine(household(liabilities=[loan(), loan("Car loan", 500_000, None, emi=15_000)]))
    car = next(p for p in out["per_loan"] if p["type"] == "Car loan")
    assert car["status"] == "provisional" and "interest_rate" in car["missing_inputs"]
    assert car["strategy"] == "no_extra_payment" and car["reason"] == "insufficient_inputs"
    assert car["priority"] is None and car["outcome"]["baseline_months"] is None
    assert any("Car loan: interest_rate" in m for m in out["audit"]["missing_inputs"])
    assert out["ranking"][-1] == "Car loan"
    # its EMI still counts towards household affordability
    assert out["affordability"]["emi_ratio"] == pytest.approx((loan()["emi_amount"] + 15_000) / 250_000)


def test_zero_rate_and_non_amortising_loans_are_provisional():
    _, missing, provisional = validate_loan(loan(rate=0, emi=10_000))
    assert provisional and "interest_rate is 0 — verify" in missing
    _, missing, provisional = validate_loan(loan(balance=1_000_000, rate=0.12, emi=9_000))
    assert provisional and "EMI does not cover interest — verify inputs" in missing
    out = run_prepayment_engine(household(liabilities=[loan(balance=1_000_000, rate=0.12, emi=9_000)]))
    assert out["per_loan"][0]["strategy"] == "no_extra_payment"


def test_penalty_period_is_the_earliest_payment_month():
    key = "time_left_to_come_out_of_penalty_period(months)"
    out = run_prepayment_engine(household(
        liabilities=[loan(rate=0.12, is_under_penalty_period=True, **{key: 6})], ending_liquid_pool=900_000))
    p = out["per_loan"][0]
    pays = payments_of(p)
    assert pays, "a loan under penalty can still be prepaid once the period ends (B9)"
    assert min(e["month"] for e in pays) >= 6
    assert p["strategy"] != "immediate" and p["earliest_permitted_month"] == 6


def test_caution_band_caps_candidates_at_half_of_capacity():
    out = run_prepayment_engine(household(income=80_000, essential_expenses=20_000, existing_emergency_fund=120_000,
                                          liabilities=[loan(rate=0.12)]))
    assert out["affordability"]["status"] == "caution"
    assert out["per_loan"][0]["liquidity"], "expected at least one payment in the caution band"
    assert all(row["payment"] <= 0.5 * row["safe_capacity"] + 1e-6 for row in out["per_loan"][0]["liquidity"])


def test_goal_guard_reason_blocks_every_loan_but_keeps_the_output_complete():
    out = run_prepayment_engine(household(guard_reason="post_retirement_goal_unfunded"))
    p = out["per_loan"][0]
    assert p["strategy"] == "no_extra_payment" and p["reason"] == "post_retirement_goal_unfunded"
    assert p["priority"]["score"] > 0 and p["outcome"]["baseline_months"] == 120
    assert out["freed_timeline"] == {2036: pytest.approx(loan()["emi_amount"])}
    assert out["recommended_strategy"] == "no_extra_payment"


def test_lender_treatment_is_respected_and_flagged_when_unknown():
    known = run_prepayment_engine(household(liabilities=[loan(rate=0.12, prepayment_treatment="reduce_emi")]))
    p = known["per_loan"][0]
    assert p["treatment"] == "reduce_emi" and p["treatment_unverified"] is False
    assert p["outcome"]["revised_emi"] < p["outcome"]["emi_before"]
    unknown = run_prepayment_engine(household(liabilities=[loan(rate=0.12)]))
    assert unknown["per_loan"][0]["treatment_unverified"] is True
    assert any("prepayment treatment" in m for m in unknown["audit"]["missing_inputs"])


def test_frequency_restriction_is_respected():
    out = run_prepayment_engine(household(liabilities=[loan(rate=0.12, max_prepayments_per_year=1)],
                                          ending_monthly_surplus=120_000))
    months = sorted(e["month"] for e in payments_of(out["per_loan"][0]))
    assert months and all(b - a >= 12 for a, b in zip(months, months[1:]))


def test_output_contract_and_audit_trail():
    out = run_prepayment_engine(household(liabilities=[loan(rate=0.12), loan("Car loan", 500_000, 0.095, emi=15_000)]))
    assert set(out) >= {"ranking", "affordability", "per_loan", "freed_timeline", "totals", "goals",
                        "goal_safeguard_rejection", "review", "audit", "liquidity_today"}
    assert sorted(out["ranking"]) == ["Car loan", "Home loan"]
    for p in out["per_loan"]:
        assert set(p) >= {"type", "status", "missing_inputs", "priority", "rate_vs_return", "strategy", "treatment",
                          "treatment_unverified", "reason", "schedule", "outcome", "liquidity", "comparison",
                          "high_stress"}
        assert set(p["outcome"]) >= {"principal_before", "principal_after_payments", "emi_before", "revised_emi",
                                     "baseline_close_date", "new_close_date", "baseline_months", "new_months",
                                     "baseline_interest", "scenario_interest", "interest_saved"}
        assert p["comparison"]["alternatives"][-1]["strategy"] == "no_extra_payment"
        assert len(p["comparison"]["alternatives"]) <= C.ALTERNATIVES_SHOWN + 1
        for entry in p["schedule"]:
            assert entry["reason"] and date.fromisoformat(entry["date"]) >= TODAY
    audit = out["audit"]
    assert audit["advisor_approval_status"] == "pending_advisor_review"
    for text in ("goal shortfalls are evaluated for the whole schedule, not per payment",
                 "standard reducing-balance amortisation, not lender schedule",
                 "projected income and returns are assumptions, not guarantees"):
        assert text in audit["limitations"]
    assert audit["assumptions"] and audit["data_sources"] and audit["missing_inputs"]
    assert out["review"]["frequency"] == "monthly" and out["review"]["next_review_date"] == "2026-12-01"
    assert out["review"]["stop_rule"] == "stop additional payments once the loan closes"
    assert out["totals"]["allocated_lump_sum"] <= 600_000 + 1e-6      # never more than today's pool


def test_shared_cash_is_not_spent_twice_across_loans():
    one = run_prepayment_engine(household(liabilities=[loan(rate=0.12)], ending_monthly_surplus=0))
    two = run_prepayment_engine(household(liabilities=[loan(rate=0.12), loan("Second loan", rate=0.12)],
                                          ending_monthly_surplus=0))
    paid_now = sum(e["amount"] for p in two["per_loan"] for e in payments_of(p) if e["month"] == 0)
    assert paid_now <= two["liquidity_today"]["safe_capacity"] + 1e-6
    assert two["totals"]["allocated_lump_sum"] <= 600_000 + 1e-6
    assert one["totals"]["allocated_lump_sum"] <= 600_000 + 1e-6


# -------------------------------------------------------------- invariants

def _random_household(rng):
    loans = []
    for i in range(rng.randint(1, 3)):
        balance = rng.choice([200_000, 500_000, 1_200_000, 3_000_000, 6_000_000])
        rate = rng.choice([0.07, 0.085, 0.09, 0.105, 0.12, 0.14, 0.16])
        months = rng.choice([18, 36, 60, 120, 180, 240])
        extra = {}
        roll = rng.random()
        if roll < 0.2:
            extra["prepayment_treatment"] = rng.choice(["reduce_tenure", "reduce_emi", "either"])
        if rng.random() < 0.15:
            extra["is_under_penalty_period"] = True
            extra["time_left_to_come_out_of_penalty_period(months)"] = rng.choice([3, 6, 12])
        if rng.random() < 0.15:
            extra["min_prepayment_amount"] = rng.choice([0, 25_000, 50_000])
        if rng.random() < 0.1:
            extra["max_prepayments_per_year"] = rng.choice([1, 2, 4])
        loans.append(loan(f"Loan {i + 1}", balance, rate, emi=round(emi_for(balance, rate / 12, months), 2), **extra))
    income = rng.choice([60_000, 120_000, 200_000, 350_000, 600_000])
    essential = round(income * rng.choice([0.2, 0.35, 0.5]))
    emis = sum(l["emi_amount"] for l in loans)
    goals = [{"goal_name": f"Goal {j}", "target_year": 2026 + rng.randint(0, 12),
              "corpus_gap": rng.choice([0, 0, 150_000, 800_000])} for j in range(rng.randint(0, 3))]
    assets = rng.choice([[], [{"fixed_deposits": {"principal_amount": 500_000, "interest_rate": 0.07}}],
                         [{"mutual_funds": {"current_value": 800_000, "expected_annual_return": 0.12}}]])
    return household(
        liabilities=loans, income=income, essential_expenses=essential,
        existing_emergency_fund=rng.choice([0, 3 * essential, 6 * essential]),
        ending_liquid_pool=rng.choice([0, 100_000, 600_000, 2_500_000, 8_000_000]),
        ending_monthly_surplus=round(emis + income * rng.choice([-0.05, 0.0, 0.1, 0.3])),
        ending_freed_sip_schedule=rng.choice([{}, {2029: 15_000}, {2027: 8_000, 2032: 20_000}]),
        goals=goals, liquid_assets=assets)


def test_invariants_over_random_households():
    rng = random.Random(11)
    strategies = set()
    for case in range(50):
        inputs = _random_household(rng)
        out = run_prepayment_engine(inputs)
        pool = inputs["ending_liquid_pool"]
        assert out["totals"]["allocated_lump_sum"] <= pool + 1e-6, case
        for p in out["per_loan"]:
            ctx = (case, p["type"], p["strategy"])
            strategies.add(p["strategy"])
            o = p["outcome"]
            pays = payments_of(p)
            assert (p["strategy"] == "no_extra_payment") == (not pays), ctx
            assert o["interest_saved"] >= -1e-6, ctx
            assert o["new_months"] <= o["baseline_months"], ctx
            assert date.fromisoformat(o["new_close_date"]) <= date.fromisoformat(o["baseline_close_date"]), ctx
            assert len(p["liquidity"]) == len(pays), ctx
            # reserves protected at every payment; payments never exceed the safe capacity used
            for row in p["liquidity"]:
                assert row["payment"] <= row["safe_capacity"] + 1e-6, ctx
                assert row["residual_liquidity"] >= row["additional_reserve"] + row["near_term_reserve"] - 1e-6, ctx
            assert sum(e["amount"] for e in pays) <= sum(r["safe_capacity"] for r in p["liquidity"]) + 1e-6, ctx
            assert sum(e["amount"] for e in pays) <= o["principal_before"] + 1e-6, ctx
            # no payment after closure, none before the lender allows it
            for e in pays:
                assert p["earliest_permitted_month"] <= e["month"] <= o["new_months"], ctx
                assert e["principal_after"] >= -1e-6, ctx
            # the chosen schedule has the best benefit, except the similar-band tie-break / high-stress case
            if pays and p["high_stress"] is None:
                best = max(a["economic_benefit"] for a in p["comparison"]["alternatives"])
                tolerance = max(C.SIMILAR_ABS, C.SIMILAR_REL * abs(best))
                assert p["comparison"]["economic_benefit"] > 0, ctx
                assert p["comparison"]["economic_benefit"] >= best - tolerance - 1e-6, ctx
                assert p["comparison"]["pv_growth_forgone"] == pytest.approx(
                    p["comparison"]["pv_interest_avoided"] - p["comparison"]["economic_benefit"]), ctx
            if p["high_stress"] is not None:
                assert p["treatment"] == "reduce_emi" and len(pays) == 1, ctx
                assert p["high_stress"]["emi_ratio_after"] < p["high_stress"]["emi_ratio_before"], ctx
        if out["affordability"]["status"] in ("high_stress", "distressed"):
            assert all(p["strategy"] in ("no_extra_payment", "immediate", "deferred") for p in out["per_loan"]), case
    assert len(strategies) >= 3, strategies       # the sample exercises several strategies


def test_engine_is_deterministic():
    inputs = _random_household(random.Random(3))
    assert run_prepayment_engine(inputs) == run_prepayment_engine(inputs)


def test_runtime_for_three_loans():
    inputs = household(
        liabilities=[loan("Home loan", 6_000_000, 0.09, emi=round(emi_for(6_000_000, 0.09 / 12, 240), 2)),
                     loan("Car loan", 800_000, 0.105, emi=round(emi_for(800_000, 0.105 / 12, 60), 2)),
                     loan("Personal loan", 400_000, 0.14, emi=round(emi_for(400_000, 0.14 / 12, 36), 2))],
        income=400_000, ending_liquid_pool=2_000_000, ending_monthly_surplus=180_000)
    start = time.perf_counter()
    out = run_prepayment_engine(inputs)
    elapsed = time.perf_counter() - start
    print(f"\nrun_prepayment_engine, 3 loans: {elapsed:.3f}s")
    assert len(out["per_loan"]) == 3
    assert elapsed < 10

"""Transform tests for the Airtable -> Postgres importer (no database needed)."""
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from import_airtable import parse_date, parse_rate, transform  # noqa: E402

# A made-up client shaped like an Airtable CSV row (all values are strings).
SAMPLE = {
    "Name": "Mr. Test Client", "dob": "1/1/1987", "spouse_name": "Test Spouse",
    "desired_retirement_age": "55", "direct_equity_current_value": "1350000.0",
    "mutual_fund_current_value": "1280000.0", "current_salary": "220000",
    "current_monthly_expsenses": "90000", "current_annual_vaction_expenses": "100000",
    "self_occupied_property_value": "5500000.0", "other_real_estate_investments_current_value": "30000000",
    "land_investments_current_value": "6500000", "pf_current_value": "1800000.0",
    "pf_employer_monthly_contribution": "6000", "no_fd": "1", "FD_1_invested_amount": "700000",
    "FD_1_rate_of_intrest": "6.50%", "no_home_loan": "1", "home_loan_1_emi": "25000.0",
    "home_loan_1_rate_of_intrest": "9%", "home_loan_1_outstanding_amount": "1050000",
    "is_car_loan": "Yes", "car_loan_emi": "21000", "car_loan_outstanding_amount": "126000",
    "car_loan_rate_intrest": "13", "is_kids": "1", "child_1_dob": "4/5/2021", "child_1_name": "Kid",
    "child_1_ssy_current_amount": "336000", "child_1_ssy_commencement_date": "5/1/2023",
    "child_1_ssy_contribution": "150000", "child_1_graduation_stream": "B.Tech",
    "child_1_graduation_destination": "Domestic", "child_1_post_graduation_stream": "M.Tech",
    "child_1_post_graduation_destination": "Domestic", "spouse_investment_pf_current_value": "2700000",
    "capital_required_for_home_purchase": "4000000", "target_year_home_purchase": "2035",
    # blanks, as a CSV export has them
    "PAN": "", "FD_2_bank_name": "", "is_bonds": "",
}


def t(**overrides):
    return transform({**SAMPLE, **overrides}, "recTEST", "mdy")


def test_full_sample_maps_to_expected_rows():
    out = t()
    assert out.key == "recTEST"
    assert out.client["salutation"] == "Mr." and out.client["full_name"] == "Test Client"
    assert out.client["date_of_birth"] == date(1987, 1, 1)
    assert out.client["desired_retirement_age"] == 55
    assert out.cashflow["monthly_salary"] == Decimal("220000.00")
    assert out.cashflow["cash_at_bank"] is None          # not provided stays NULL, not 0
    assert out.spouse == {"full_name": "Test Spouse", "date_of_birth": None}
    assert out.row_counts() == {
        "children": 1, "child_education_plans": 2, "child_savings_schemes": 1, "market_holdings": 2,
        "retirement_accounts": 2, "fixed_income_holdings": 1, "real_estate": 3, "loans": 2,
        "rsu_grants": 0, "rsu_vestings": 0, "financial_goals": 1, "insurance_policies": 0,
    }
    assert out.client["extra"] == {}


def test_rates_become_fractions():
    out = t()
    assert out.fixed_income_holdings[0]["interest_rate"] == Decimal("0.065000")
    rates = {loan["loan_type"]: loan["interest_rate"] for loan in out.loans}
    assert rates == {"home": Decimal("0.090000"), "car": Decimal("0.130000")}
    assert parse_rate("0.075") == Decimal("0.075000")


def test_home_loan_links_to_self_occupied_property():
    home = next(loan for loan in t().loans if loan["loan_type"] == "home")
    assert home["_property_key"] == "self_occupied"


def test_spouse_pf_is_a_spouse_owned_epf_row():
    rows = [(a["owner"], a["account_type"], a["current_value"]) for a in t().retirement_accounts]
    assert ("spouse", "epf", Decimal("2700000.00")) in rows


def test_child_dates_and_education():
    child = t().children[0]
    assert child["row"]["date_of_birth"] == date(2021, 4, 5)
    assert [(e["level"], e["stream"], e["destination"]) for e in child["education"]] == [
        ("ug", "B.Tech", "Domestic"), ("pg", "M.Tech", "Domestic")]
    assert child["ssy"][0]["commencement_date"] == date(2023, 5, 1)


def test_ambiguous_dates_are_warned_and_follow_slash_order():
    assert any("ambiguous" in w for w in t().warnings)
    dmy = transform(SAMPLE, "recTEST", "dmy")
    assert dmy.children[0]["row"]["date_of_birth"] == date(2021, 5, 4)


@pytest.mark.parametrize("raw,expected", [
    ("2026-03-31", (date(2026, 3, 31), 2026)),
    ("2022", (None, 2022)),
    ("25/12/2020", (date(2020, 12, 25), 2020)),     # unambiguous: day > 12
    ("12/25/2020", (date(2020, 12, 25), 2020)),
])
def test_parse_date_forms(raw, expected):
    parsed = parse_date(raw, None)
    assert (parsed.value, parsed.year) == expected


def test_ambiguous_date_without_order_is_rejected():
    with pytest.raises(ValueError):
        parse_date("4/5/2021", None)


def test_fd_slots_use_real_airtable_spellings():
    out = t(no_fd="3", FD_2_invested_amount="200000", FD2_rate_of_intrest="7%",
            FD_3_Bank_name="SBI", FD_3_amount_invested="300000", FD_3_rate_of_intrest="7.5",
            FD_3_Maturity_date="2027-06-30")
    fds = out.fixed_income_holdings
    assert [f["principal_amount"] for f in fds] == [Decimal("700000.00"), Decimal("200000.00"), Decimal("300000.00")]
    assert fds[1]["interest_rate"] == Decimal("0.070000")
    assert fds[2]["institution_name"] == "SBI" and fds[2]["maturity_date"] == date(2027, 6, 30)


def test_loan_with_values_but_no_flag_is_imported_with_warning():
    out = t(is_car_loan="", car_loan_emi="21186", car_loan_outstanding_amount="")
    car = next(loan for loan in out.loans if loan["loan_type"] == "car")
    assert car["emi_amount"] == Decimal("21186.00")
    assert any("is_car_loan is not Yes" in w for w in out.warnings)


def test_ulip_without_flag_is_imported_with_warning():
    out = t(ulip_policy_1_name="Some ULIP", ulip_policy_1_commenecement_date="2025",
            ulip_policy_1_premium="180000", ulip_policy_1_ppt="12")
    ulip = next(p for p in out.insurance_policies if p["category"] == "ulip")
    assert ulip["commencement_year"] == 2025 and ulip["commencement_date"] is None
    assert any("is_ulips is not ticked" in w for w in out.warnings)


def test_nps_accumulated_column_becomes_nps_account():
    out = t(**{"NPS accumulated till date": "133000"})
    nps = next(a for a in out.retirement_accounts if a["account_type"] == "nps")
    assert nps["current_value"] == Decimal("133000.00")


def test_goals_selection_and_custom_name():
    out = t(other_financial_goals="Car,Other goal", capital_required_car="1500000", target_year_car="2030",
            capital_required_other_goal="1500000", target_year_other_goal="2028",
            other_goal_name="Salon Investment")
    goals = {g["goal_name"]: (g["goal_type"], g["is_selected"]) for g in out.financial_goals}
    assert goals == {
        "Home Purchase - Residential": ("home_purchase", False),   # has values but not ticked
        "Car": ("car", True),
        "Salon Investment": ("other", True),
    }


def test_goal_named_retirement_is_not_imported_but_kept():
    out = t(capital_required_other_goal="100", target_year_other_goal="2040", other_goal_name="Retirement")
    assert all(g["goal_name"] != "Retirement" for g in out.financial_goals)
    assert out.client["extra"]["other_goal_name"] == "Retirement"


def test_nameless_child_details_are_kept_in_extra():
    out = t(child_2_graduation_stream="B.Com")
    assert len(out.children) == 1
    assert out.client["extra"] == {"child_2_graduation_stream": "B.Com"}


def test_unknown_fields_are_kept_in_extra_and_flags_are_dropped():
    out = t(**{"No of Shares": "40", "brand_new_field": "x", "is_ulips": "1", "No of companies": "2"})
    assert out.client["extra"] == {"No of Shares": "40", "brand_new_field": "x"}


def test_intake_form_helper_answers_are_not_kept():
    out = t(has_kids="yes", marital_status="married", has_fd="yes", no_ulips=True,
            property_kinds=["self_occupied", "land"], child_1_has_ssy="yes", child_1_plan_pg="yes",
            is_kids="1")   # the intake form stores the child count here, as Airtable does
    assert out.client["extra"] == {}
    assert len(out.children) == 1


def test_rsu_grant_with_vestings():
    out = t(rsu_company_1="Acme", rsu_ticker_1="acme", rsu_duration_1="2",
            rsu_1_year_1="2027", rsu_1_vesting_1="25", rsu_1_no_shares_1="100",
            rsu_1_year_2="2028", rsu_1_vesting_2="25", rsu_1_no_shares_2="100")
    grant = out.rsu_grants[0]
    assert grant["row"]["ticker"] == "ACME"
    assert [(v["vest_year"], v["no_shares"]) for v in grant["vestings"]] == [(2027, 100), (2028, 100)]


def test_api_style_values_are_accepted():
    out = transform({"Name": "Ms. Api Client", "dob": "1990-02-03", "mutual_fund_current_value": 500000,
                     "FD_1_invested_amount": 100000, "FD_1_rate_of_intrest": 0.07,
                     "other_financial_goals": ["Car"], "capital_required_car": 900000,
                     "target_year_car": 2029, "is_car_loan": True}, "recAPI", None)
    assert out.client["date_of_birth"] == date(1990, 2, 3)
    assert out.fixed_income_holdings[0]["interest_rate"] == Decimal("0.070000")
    assert out.financial_goals[0]["is_selected"] is True
    assert out.warnings == []


def test_bad_values_warn_instead_of_failing():
    out = t(current_salary="lots", desired_retirement_age="120", FD_1_rate_of_intrest="250%")
    assert out.cashflow["monthly_salary"] is None
    assert out.client["desired_retirement_age"] is None
    assert out.fixed_income_holdings[0]["interest_rate"] is None
    assert len([w for w in out.warnings if "left empty" in w]) == 3


def test_marriage_goal_is_linked_to_its_child():
    out = t(child_1_marriage_target_amount="2500000", child_1_marriage_target_year="2045")
    goal = next(g for g in out.financial_goals if g["goal_type"] == "marriage")
    assert (goal["goal_name"], goal["target_year"], goal["_child_order"]) == ("Kid Marriage", 2045, 1)
    assert not [w for w in out.warnings if "marriage" in w.lower()]


def test_marriage_goal_without_a_year_is_kept_in_extra():
    out = t(child_1_marriage_target_amount="2500000")
    assert all(g["goal_type"] != "marriage" for g in out.financial_goals)
    assert out.client["extra"]["child_1_marriage_target_amount"] == "2500000"


def test_form_loans_after_the_first_and_helper_answers():
    out = t(is_car_loan="Yes", car_loan_emi="10000", car_loan_2_emi="7000", car_loan_2_outstanding_amount="300000",
            car_loan_2_rate_intrest="9", home_loan_4_emi="5000", no_car_loan="2", retirement_kinds=["EPF"],
            employer_stock=["ESOPs"], goal_1_name="Car", goal_1_amount=1, goal_1_year=2030, vacation_recurring="Yes")
    cars = [(loan["emi_amount"], loan["outstanding_balance"]) for loan in out.loans if loan["loan_type"] == "car"]
    assert (7000, 300000) in cars and len(cars) == 2
    assert any(loan["loan_type"] == "home" and loan["emi_amount"] == 5000 for loan in out.loans)
    assert out.client["extra"] == {"vacation_recurring": "Yes"}
    assert not [w for w in out.warnings if "unmapped" in w]

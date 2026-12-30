"""Plan 0019: the Postgres store gives the mapper the same input Airtable did.

Needs a throwaway Postgres database whose name contains "test":
    TEST_DATABASE_URL=postgresql://user@localhost:5432/fp_test python -m pytest backend-airtable/tests/test_postgres_store.py
The schema is dropped and recreated in it. Skipped when the variable is unset.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "backend-airtable"), str(ROOT / "backend" / "db"), str(ROOT)]

URL = os.getenv("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")

# Made-up client, values as the Airtable API returns them (ISO dates, numbers).
SAMPLE = {
    "Name": "Ms. Store Test", "dob": "1985-06-15", "spouse_name": "Partner", "desired_retirement_age": 58,
    "current_salary": 200000, "current_monthly_expsenses": 80000, "cash_at_bank": 500000,
    "emergency_fund": 200000, "mutual_fund_current_value": 1500000, "current_sip_going_on": 25000,
    "direct_equity_current_value": 400000, "self_occupied_property_value": 9000000,
    "land_investments_current_value": 2000000, "pf_current_value": 1200000,
    "pf_employer_monthly_contribution": 9000, "ppf_current_value": 300000, "ppf_contribution": 150000,
    "pension_scheme_name": "NPS", "pension_scheme_current_value": 250000, "pension_scheme_contribution": 5000,
    "no_fd": 2, "FD_1_bank_name": "HDFC", "FD_1_invested_amount": 500000, "FD_1_rate_of_intrest": "7%",
    "FD_1_maturity_date": "2027-03-31", "FD_2_bank_name": "SBI", "FD_2_invested_amount": 250000,
    "FD_2_rate_of_intrest": 6.8, "no_home_loan": 1, "home_loan_1_emi": 40000,
    "home_loan_1_rate_of_intrest": "8.5%", "home_loan_1_outstanding_amount": 3500000, "is_car_loan": "Yes",
    "car_loan_emi": 15000, "car_loan_outstanding_amount": 300000, "car_loan_rate_intrest": 9.5,
    "life_Insurance_company_name": "Some Life", "life_insurance_coverage_value": 10000000,
    "medical_insurance_employer_name": "Employer Health", "medical_insurance_employer_coverage_value": 500000,
    "no_lic_policies": 1, "lic_policy_1_name": "LIC Endowment", "lic_policy_1_commencement_date": "2015",
    "lic_policy_1_premium": 20000, "lic_policy_1_ppt": 15, "lic_policy_1_policy_period": 20,
    "lic_policy_1_maturity_value": 600000, "is_ulips": "Yes", "ulip_policy_1_name": "Some ULIP",
    "ulip_policy_1_commenecement_date": "2020", "ulip_policy_1_premium": 100000, "ulip_policy_1_ppt": 10,
    "is_kids": 1, "child_1_name": "First", "child_1_dob": "2012-08-09", "child_1_gender": "Female",
    "child_1_ssy_current_amount": 400000, "child_1_ssy_commencement_date": "2013-01-01",
    "child_1_ssy_contribution": 150000, "child_1_graduation_stream": "MBBS",
    "child_1_graduation_destination": "Domestic", "child_2_name": "Second", "child_2_dob": "2016-02-01",
    "child_2_graduation_stream": "B.Tech", "child_2_graduation_destination": "International",
    "spouse_investment_mutual_fund_value": 300000, "spouse_investment_pf_current_value": 800000,
    "other_financial_goals": ["Car", "Other goal"], "capital_required_car": 1200000, "target_year_car": 2029,
    "capital_required_other_goal": 2000000, "target_year_other_goal": 2032, "other_goal_name": "Sabbatical",
    "Is_esop(s)": "RSU(S)", "No of companies": 1, "rsu_company_1": "Acme", "rsu_ticker_1": "ACME",
    "rsu_duration_1": 2, "rsu_1_year_1": "2027", "rsu_1_vesting_1": 25, "rsu_1_no_shares_1": 40,
    "rsu_1_year_2": "2028", "rsu_1_vesting_2": 25, "rsu_1_no_shares_2": 40,
}


@pytest.fixture(scope="module")
def store():
    import psycopg

    assert "test" in URL.rsplit("/", 1)[-1], "TEST_DATABASE_URL must name a throwaway *test* database"
    with psycopg.connect(URL, autocommit=True) as conn:
        conn.execute("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public")
        conn.execute((ROOT / "backend" / "db" / "schema.sql").read_text(encoding="utf-8"))
    os.environ["DATABASE_URL"] = URL
    import postgres_store
    return postgres_store


@pytest.fixture(scope="module")
def record_id(store):
    import psycopg
    from import_airtable import load, transform

    with psycopg.connect(URL, autocommit=True) as conn:
        load(conn, transform(SAMPLE, "recSTORE", None), replace=False, pan_key=None)
    return next(c["record_id"] for c in store.list_clients() if c["name"] == "Ms. Store Test")


def _mapped(fields):
    from main import airtable_record_to_client_data

    payload = airtable_record_to_client_data(fields)
    for row in payload["education_planning"]:
        row.pop("airtable_slot", None)
    for child in payload["client_data"]["children"]:
        child.pop("airtable_slot", None)
    return payload


def test_list_clients_has_code_and_display_name(store, record_id):
    clients = store.list_clients()
    assert [(c["name"], c["client_code"]) for c in clients] == [("Ms. Store Test", "AC-000001")]


def test_mapper_output_matches_airtable_input(store, record_id):
    assert _mapped(store.get_fields(record_id)) == _mapped(SAMPLE)


def test_patch_spouse_and_education(store, record_id):
    store.patch_fields(record_id, {
        "spouse_dob": "1987-03-04", "spouse_investment_direct_equity_value": 150000.0,
        "spouse_investment_fd_bond_invested_amount": 100000.0, "spouse_investment_fd_bond_rate_intrest": 7.25,
        "child_2_graduation_destination": "Domestic", "child_2_post_graduation_destination": "International",
        "child_1_graduation_stream": "B.Tech", "child_1_post_graduation_stream": "MBA",
    })
    f = store.get_fields(record_id)
    assert f["spouse_dob"] == "1987-03-04" and f["spouse_name"] == "Partner"
    assert f["spouse_investment_direct_equity_value"] == 150000.0
    assert f["spouse_investment_fd_bond_rate_intrest"] == pytest.approx(0.0725)
    assert f["child_2_graduation_destination"] == "Domestic"
    assert f["child_2_post_graduation_destination"] == "International"
    assert f["child_1_graduation_stream"] == "B.Tech"          # was MBBS
    assert f["child_1_post_graduation_stream"] == "MBA"        # PG row created by the stream edit
    assert f["child_1_graduation_destination"] == "Domestic"   # untouched


def test_patch_clearing_values_removes_rows(store, record_id):
    store.patch_fields(record_id, {"spouse_investment_mutual_fund_value": None,
                                   "spouse_investment_fd_bond_invested_amount": None,
                                   "spouse_investment_fd_bond_rate_intrest": None,
                                   "spouse_investment_fd_bond_maturity_date": ""})
    f = store.get_fields(record_id)
    assert "spouse_investment_mutual_fund_value" not in f
    assert "spouse_investment_fd_bond_invested_amount" not in f


def test_patch_errors(store, record_id):
    with pytest.raises(ValueError, match="no child 3"):
        store.patch_fields(record_id, {"child_3_graduation_destination": "Domestic"})
    with pytest.raises(ValueError):
        store.patch_fields(record_id, {"spouse_investment_pf_current_value": -5.0})
    with pytest.raises(ValueError, match="expected a date"):
        store.patch_fields(record_id, {"spouse_dob": "4/5/1987"})
    with pytest.raises(store.ClientNotFound):
        store.get_fields("00000000-0000-0000-0000-000000000000")
    with pytest.raises(store.ClientNotFound):
        store.get_fields("recNotAUuid")


def test_patch_is_audited_as_dashboard(store, record_id):
    import psycopg

    with psycopg.connect(URL) as conn:
        actors = {r[0] for r in conn.execute("SELECT DISTINCT changed_by FROM audit_log")}
    assert actors == {"airtable-import", "dashboard"}


def test_api_routes_in_postgres_mode(store, record_id, monkeypatch):
    from fastapi.testclient import TestClient
    import main

    monkeypatch.setattr(main, "CLIENT_STORE", "postgres")
    api = TestClient(main.app)
    assert api.get("/health").json()["client_store"] == "postgres"
    assert api.get("/clients").json()["clients"][0]["record_id"] == record_id
    detail = api.get(f"/clients/{record_id}").json()
    assert detail["client_data"]["client_data"]["name"] == "Ms. Store Test"
    r = api.patch(f"/clients/{record_id}", json={"fields": {"spouse_name": "Renamed"}})
    assert r.status_code == 200 and r.json()["client_data"]["client_data"]["spouse_name"] == "Renamed"
    assert api.get("/clients/00000000-0000-0000-0000-000000000000").status_code == 404

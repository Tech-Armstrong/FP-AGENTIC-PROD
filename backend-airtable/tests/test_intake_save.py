"""Plan 0020: saving the intake form to Postgres. Needs TEST_DATABASE_URL (see test_postgres_store.py)."""
from __future__ import annotations

import uuid
from datetime import date

import pytest

from test_postgres_store import SAMPLE, URL, pytestmark, store  # noqa: F401

FORM = {**SAMPLE, "Name": "Ms. Form Test", "child_1_marriage_target_amount": 2500000, "child_1_marriage_target_year": 2045,
        "child_1_plan_marriage": "Yes", "no_other_goals": "2", "other_goal_name_2": "Boat",
        "capital_required_other_goal_2": 900000, "target_year_other_goal_2": 2033}
FORM.pop("cash_at_bank", None)


def sql(query, *args):
    import psycopg

    with psycopg.connect(URL, autocommit=True) as conn:
        cur = conn.execute(query, args)
        return cur.fetchall() if cur.description else None


@pytest.fixture()
def client(store):  # noqa: F811
    return store.create_client(dict(FORM), uuid.uuid4())


def goals(client):
    return sql("SELECT g.goal_type, g.goal_name, k.full_name FROM financial_goals g "
               "LEFT JOIN children k ON k.id = g.child_id WHERE g.client_id = %s ORDER BY g.goal_name",
               client["record_id"])


def test_create_saves_marriage_and_several_custom_goals(store, client):  # noqa: F811
    assert client["status"] == "created" and client["client_code"].startswith("AC-")
    assert goals(client) == [("other", "Boat", None), ("car", "Car", None), ("marriage", "First Marriage", "First"),
                             ("other", "Sabbatical", None)]
    f = store.get_fields(client["record_id"])
    assert (f["child_1_marriage_target_amount"], f["child_1_marriage_target_year"]) == (2500000.0, 2045)
    assert store.fields_version(f) == client["version"]


def test_same_submission_key_creates_one_client(store):  # noqa: F811
    key = uuid.uuid4()
    first, second = store.create_client(dict(FORM), key), store.create_client(dict(FORM), key)
    assert second["status"] == "already_saved" and second["record_id"] == first["record_id"]


def test_update_replaces_answers_and_keeps_what_the_form_does_not_ask(store, client):  # noqa: F811
    rid = client["record_id"]
    sql("UPDATE client_cashflow SET cash_at_bank = 777000 WHERE client_id = %s", rid)
    sql("""UPDATE clients SET extra = '{"note": "keep"}' WHERE id = %s""", rid)
    sql("INSERT INTO financial_goals (client_id, goal_type, goal_name, capital_required_today, target_year) "
        "VALUES (%s, 'other', 'Past goal', 1000, %s)", rid, date.today().year - 1)
    version = store.fields_version(store.get_fields(rid))
    out = store.replace_client(rid, {**FORM, "current_salary": 1, "child_1_marriage_target_year": 2047}, version)
    f = store.get_fields(rid)
    assert out["status"] == "updated" and out["client_code"] == client["client_code"]
    assert (f["current_salary"], f["child_1_marriage_target_year"], f["cash_at_bank"]) == (1.0, 2047, 777000.0)
    assert sql("SELECT extra->>'note' FROM clients WHERE id = %s", rid) == [("keep",)]
    assert "Past goal" in [g[1] for g in goals(client)]
    assert sql("SELECT count(*) FROM audit_log WHERE changed_by = 'intake-form' AND row_pk = %s", rid)[0][0] > 0


def test_stale_form_is_refused(store, client):  # noqa: F811
    store.patch_fields(client["record_id"], {"spouse_name": "Changed elsewhere"})
    with pytest.raises(store.SaveConflict, match="changed after"):
        store.replace_client(client["record_id"], dict(FORM), client["version"])
    assert store.get_fields(client["record_id"])["spouse_name"] == "Changed elsewhere"


@pytest.mark.parametrize("add", [
    "INSERT INTO children (client_id, display_order, full_name) VALUES (%(id)s, 3, 'C'), (%(id)s, 4, 'D')",
    "INSERT INTO loans (client_id, loan_type, emi_amount) VALUES (%(id)s, 'other', 5000)",
])
def test_details_the_form_cannot_show_block_the_save(store, client, add):  # noqa: F811
    import psycopg

    with psycopg.connect(URL, autocommit=True) as conn:
        conn.execute(add, {"id": client["record_id"]})
    before = sql("SELECT count(*) FROM loans WHERE client_id = %s", client["record_id"])
    version = store.fields_version(store.get_fields(client["record_id"]))
    with pytest.raises(store.SaveConflict, match="cannot show"):
        store.replace_client(client["record_id"], dict(FORM), version)
    assert sql("SELECT count(*) FROM loans WHERE client_id = %s", client["record_id"]) == before


def test_api(store, monkeypatch):  # noqa: F811
    from fastapi.testclient import TestClient
    import main

    api = TestClient(main.app)
    body = {"source": "client", "submission_key": str(uuid.uuid4()), "fields": FORM}
    assert api.post("/clients", json=body).status_code == 501      # Airtable mode
    monkeypatch.setattr(main, "CLIENT_STORE", "postgres")
    r = api.post("/clients", json=body)
    assert r.status_code == 201 and r.json() == {"status": "created", "warnings": []}   # no handle for the link
    r = api.post("/clients", json={**body, "source": "advisor", "submission_key": str(uuid.uuid4())})
    rid, version = r.json()["record_id"], r.json()["version"]
    detail = api.get(f"/clients/{rid}").json()
    assert detail["version"] == version
    assert {"goal_name": "First Marriage", "capital_required_today": 2500000.0, "target_year": 2045,
            "child_slot": 1} in detail["client_data"]["financial_goals"]
    assert api.put(f"/clients/{rid}", json={"fields": FORM, "base_version": "old"}).status_code == 409
    assert api.put(f"/clients/{rid}", json={"fields": FORM, "base_version": version}).status_code == 200
    assert api.post("/clients", json={**body, "submission_key": str(uuid.uuid4()), "fields": {}}).status_code == 422


def test_migration_matches_schema(store, client):  # noqa: F811
    from test_postgres_store import ROOT

    migration = (ROOT / "backend" / "db" / "migrations" / "0020_marriage_goals.sql").read_text(encoding="utf-8")
    sql(migration)
    sql(migration)
    with pytest.raises(Exception, match="marriage_child"):
        sql("INSERT INTO financial_goals (client_id, goal_type, goal_name, capital_required_today, target_year) "
            "VALUES (%s, 'marriage', 'X Marriage', 1, 2040)", client["record_id"])


def test_unlabelled_nps_account_does_not_block_a_save(store, client):  # noqa: F811
    rid = client["record_id"]
    sql("UPDATE retirement_accounts SET contribution_frequency = NULL, scheme_name = NULL "
        "WHERE client_id = %s AND account_type = 'nps'", rid)
    version = store.fields_version(store.get_fields(rid))
    assert store.replace_client(rid, dict(FORM), version)["status"] == "updated"


def test_removed_questions_keep_their_stored_answers(store, client):  # noqa: F811
    rid = client["record_id"]
    sql("DELETE FROM fixed_income_holdings WHERE client_id = %s AND instrument = 'bond'", rid)
    sql("UPDATE client_cashflow SET monthly_misc_kids_expenses = 12000 WHERE client_id = %s", rid)
    sql("INSERT INTO fixed_income_holdings (client_id, owner, instrument, institution_name, principal_amount, "
        "interest_rate, tenure_years) VALUES (%s, 'self', 'bond', 'NHAI', 500000, 0.07, 5)", rid)
    sql("UPDATE retirement_accounts SET maturity_year = 2045, maturity_date = NULL "
        "WHERE client_id = %s AND account_type = 'nps'", rid)
    asked = {k: v for k, v in FORM.items()
             if not k.startswith(("bond_", "is_bonds")) and k not in ("miscellaneous_expenses", "pension_scheme_maturity_date")}
    store.replace_client(rid, asked, store.fields_version(store.get_fields(rid)))
    f = store.get_fields(rid)
    assert (f["miscellaneous_expenses"], f["bond_name"], f["bond_invested_amount"]) == (12000.0, "NHAI", 500000.0)
    assert str(f["pension_scheme_maturity_date"]) == "2045"


def test_new_form_answers_reach_the_planner(store):  # noqa: F811
    from main import airtable_record_to_client_data

    form = {**FORM, "is_car_loan": "Yes", "car_loan_emi": 10000, "car_loan_2_emi": 7000,
            "car_loan_2_outstanding_amount": 300000, "car_loan_2_rate_intrest": 9, "is_personal_loan": "Yes",
            "personal_loan_emi": 1000, "personal_loan_3_emi": 3000, "Vaccation_Frequency": "Twice a year",
            "vacation_recurring": "Yes", "vested_esop(s)_value": 50000, "is_ulips": "Yes", "no_home_loan": "4",
            **{f"home_loan_{n}_emi": n * 1000 for n in range(1, 5)},
            **{f"ulip_policy_{n}_name": f"U{n}" for n in range(1, 6)}}
    saved = store.create_client(form, uuid.uuid4())
    fields = store.get_fields(saved["record_id"])
    data = airtable_record_to_client_data(fields)
    emis = lambda kind: sorted(x["emi_amount"] for x in data["liabilities"] if x["type"] == kind)  # noqa: E731
    assert (emis("Car loan"), emis("Personal loan")) == ([7000, 10000], [1000, 3000])
    assert emis("Home loan") == [1000, 2000, 3000, 4000]
    assert len(data["investment_details"]["ulips"]) == 5
    summary = data["investment_details"]["financial_summary"][0]
    assert (summary["vacation_frequency"], summary["vacation_recurring"]) == ("Twice a year", True)
    form.pop("vacation_recurring")   # unticked
    store.replace_client(saved["record_id"], form, saved["version"])     # ESOPs beside RSUs are fine now
    assert "vacation_recurring" not in store.get_fields(saved["record_id"])


def test_more_goals_than_the_form_shows_block_the_save(store, client):  # noqa: F811
    rid = client["record_id"]
    for i in range(3):
        sql("INSERT INTO financial_goals (client_id, goal_type, goal_name, capital_required_today, target_year) "
            "VALUES (%s, 'other', %s, 1000, 2035)", rid, f"Extra {i}")
    with pytest.raises(store.SaveConflict, match="more than 5 goals"):
        store.replace_client(rid, dict(FORM), store.fields_version(store.get_fields(rid)))

"""Postgres client store for the dashboard API (plan 0019).

Reads the normalised tables in backend/db/schema.sql and rebuilds the
Airtable-shaped `fields` dict, so airtable_record_to_client_data, the planning
workflow and the UI work unchanged. Writes the PATCH whitelist (spouse fields,
education destinations and streams) and whole intake-form submissions (plan 0020)
back to the tables.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import sys
import uuid
from datetime import date
from decimal import Decimal
from pathlib import Path

# The importer owns the "Airtable-shaped fields -> rows" mapping; form submissions reuse it.
_DB_DIR = str(Path(__file__).resolve().parents[1] / "backend" / "db")
if _DB_DIR not in sys.path:
    sys.path.append(_DB_DIR)

logger = logging.getLogger(__name__)

# Fixed slots the Airtable mapper reads. Rows beyond these are logged, not shown.
MAX_CHILDREN, MAX_FDS, MAX_LOANS_PER_KIND, MAX_LIC, MAX_ULIPS = 3, 3, 5, 3, 5

TYPED_GOALS = {
    "home_purchase": ("Home Purchase - Residential", "capital_required_for_home_purchase", "target_year_home_purchase"),
    "real_estate": ("Real Estate", "capital_required_real_estate", "target_year_real_estate"),
    "car": ("Car", "capital_required_car", "target_year_car"),
    "vacation": ("Vacation", "capital_required_vaccation", "target_year_vaccation"),
}
SPOUSE_HOLDINGS = {
    "spouse_investment_mutual_fund_value": "mutual_fund",
    "spouse_investment_direct_equity_value": "direct_equity",
    "spouse_investment_vestd_esop": "esop_vested",
    "spouse_investment_unvested_esop": "esop_unvested",
}
SELF_HOLDINGS = {
    "mutual_fund": "mutual_fund_current_value",
    "direct_equity": "direct_equity_current_value",
    "reit": "riet(s)_current_value",
    "pms_aif": "pms_aif_current_value",
    "esop_vested": "vested_esop(s)_value",
    "esop_unvested": "unvested_esop(s)_value",
}
# child_N_{graduation,post_graduation}_{destination,stream} (PATCH whitelist in education_fields.py)
EDUCATION_FIELD = re.compile(r"child_(\d+)_(graduation|post_graduation)_(destination|stream)")


class ClientNotFound(LookupError):
    pass


class StoreUnavailable(RuntimeError):
    pass


class SaveConflict(RuntimeError):
    """Saving would overwrite newer data, or drop details the form cannot show."""


def _connect():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise StoreUnavailable("DATABASE_URL is not set (needed when CLIENT_STORE=postgres)")
    try:
        import psycopg
        from psycopg.rows import dict_row
    except ModuleNotFoundError as exc:
        raise StoreUnavailable("psycopg is not installed: pip install -r backend/requirements.txt") from exc
    try:
        return psycopg.connect(url, connect_timeout=5, row_factory=dict_row)
    except psycopg.OperationalError as exc:
        raise StoreUnavailable(f"cannot connect to Postgres: {str(exc).strip()}") from exc


def _client_uuid(record_id: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(record_id))
    except ValueError:
        raise ClientNotFound(record_id) from None


def _plain(value):
    """Decimals and dates as the JSON types Airtable returns."""
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, date):
        return value.isoformat()
    return value


def _fraction(value) -> float | None:
    """Same rule as the mapper's _rate(): values above 1 are percentages."""
    if value in (None, ""):
        return None
    number = float(value)
    return round(number / 100, 6) if number > 1 else number


def _iso_date_or_none(key: str, value) -> date | None:
    if value in (None, ""):
        return None
    try:
        return date.fromisoformat(str(value).strip()[:10])
    except ValueError:
        raise ValueError(f"{key}: expected a date like 2030-03-31, got {value!r}") from None


# ── Reads ────────────────────────────────────────────────────────────────────

def list_clients() -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT id, client_code, concat_ws(' ', salutation, full_name) AS name "
            "FROM clients WHERE deleted_at IS NULL ORDER BY client_code").fetchall()
    return [{"record_id": str(r["id"]), "name": r["name"], "client_code": r["client_code"]} for r in rows]


def get_fields(record_id: str) -> dict:
    client_id = _client_uuid(record_id)
    with _connect() as conn:
        return _build_fields(conn, client_id)


def _rows(conn, sql: str, client_id) -> list[dict]:
    return conn.execute(sql, {"id": client_id}).fetchall()


def _build_fields(conn, client_id) -> dict:
    client = conn.execute(
        "SELECT c.*, CASE WHEN c.pan_ciphertext IS NOT NULL AND %(key)s::text IS NOT NULL "
        "THEN pgp_sym_decrypt(c.pan_ciphertext, %(key)s::text) END AS pan "
        "FROM clients c WHERE c.id = %(id)s AND c.deleted_at IS NULL",
        {"id": client_id, "key": os.getenv("PAN_ENCRYPTION_KEY") or None}).fetchone()
    if client is None:
        raise ClientNotFound(str(client_id))
    f: dict = {}
    code = client["client_code"]

    def put(key, value):
        if value is not None and value != "":
            f[key] = _plain(value)

    def overflow(what, rows, limit):
        if len(rows) > limit:
            logger.warning("%s: %d %s, only the first %d are shown", code, len(rows), what, limit)

    put("Name", " ".join(filter(None, (client["salutation"], client["full_name"]))))
    put("PAN", client["pan"])
    put("organization_name", client["organization_name"])
    put("dob", client["date_of_birth"])
    put("desired_retirement_age", client["desired_retirement_age"])

    cash = conn.execute("SELECT * FROM client_cashflow WHERE client_id = %(id)s", {"id": client_id}).fetchone() or {}
    for key, col in (("current_salary", "monthly_salary"), ("other_income", "monthly_other_income"),
                     ("current_monthly_expsenses", "monthly_expenses_excl_emi"),
                     ("miscellaneous_expenses", "monthly_misc_kids_expenses"),
                     ("current_annual_vaction_expenses", "annual_vacation_expenses"),
                     ("Vaccation_Frequency", "vacation_frequency"), ("emergency_fund", "emergency_fund"),
                     ("lumpsum_kept_aside", "lumpsum_kept_aside"), ("cash_at_bank", "cash_at_bank")):
        put(key, cash.get(col))

    put("vacation_recurring", client["extra"].get("vacation_recurring"))   # form only; it has no column

    spouse = conn.execute("SELECT * FROM spouses WHERE client_id = %(id)s", {"id": client_id}).fetchone()
    if spouse:
        put("spouse_name", spouse["full_name"])
        put("spouse_dob", spouse["date_of_birth"])

    # Children: slot N is the N-th child by display_order (patch_fields uses the same rule).
    children = _rows(conn, "SELECT * FROM children WHERE client_id = %(id)s ORDER BY display_order", client_id)
    overflow("children", children, MAX_CHILDREN)
    if children:
        f["is_kids"] = 1
    child_slots = {child["id"]: n for n, child in enumerate(children[:MAX_CHILDREN], start=1)}
    for n, child in enumerate(children[:MAX_CHILDREN], start=1):
        p = f"child_{n}_"
        put(f"{p}name", child["full_name"])
        put(f"{p}dob", child["date_of_birth"])
        put(f"{p}gender", child["gender"])
        for edu in conn.execute("SELECT * FROM child_education_plans WHERE child_id = %s", (child["id"],)):
            prefix = f"{p}graduation" if edu["level"] == "ug" else f"{p}post_graduation"
            put(f"{prefix}_stream", edu["stream"])
            put(f"{prefix}_destination", edu["destination"])
            put(f"{p}course_duration_{edu['level']}", edu["course_duration_years"])
        ssy = conn.execute("SELECT * FROM child_savings_schemes WHERE child_id = %s AND scheme_type = 'ssy' "
                           "ORDER BY commencement_date NULLS LAST LIMIT 1", (child["id"],)).fetchone()
        if ssy:
            put(f"{p}ssy_current_amount", ssy["current_value"])
            put(f"{p}ssy_commencement_date", ssy["commencement_date"])
            put(f"{p}ssy_contribution", ssy["annual_contribution"])

    for h in _rows(conn, "SELECT * FROM market_holdings WHERE client_id = %(id)s", client_id):
        if h["owner"] == "self":
            put(SELF_HOLDINGS[h["asset_class"]], h["current_value"])
            if h["asset_class"] == "mutual_fund":
                put("current_sip_going_on", h["monthly_sip"])
        else:
            key = {v: k for k, v in SPOUSE_HOLDINGS.items()}.get(h["asset_class"])
            if key:
                put(key, h["current_value"])
                if h["asset_class"] in SPOUSE_HOLDINGS.values():
                    f["is_spouse_investment"] = 1

    accounts = _rows(conn, "SELECT owner, account_type, scheme_name, maturity_date, maturity_year, "
                           "sum(current_value) OVER w AS value, sum(contribution_amount) OVER w AS contribution, "
                           "row_number() OVER (PARTITION BY owner, account_type ORDER BY id) AS rn "
                           "FROM retirement_accounts WHERE client_id = %(id)s "
                           "WINDOW w AS (PARTITION BY owner, account_type)", client_id)
    by_type = {(a["owner"], a["account_type"]): a for a in accounts if a["rn"] == 1}
    if a := by_type.get(("self", "epf")):
        put("pf_current_value", a["value"])
        put("pf_employer_monthly_contribution", a["contribution"])
    if a := by_type.get(("self", "ppf")):
        put("ppf_current_value", a["value"])
        put("ppf_contribution", a["contribution"])
    if a := by_type.get(("self", "nps")) or by_type.get(("self", "other_pension")):
        put("pension_scheme_name", "NPS" if a["account_type"] == "nps" else a["scheme_name"])
        put("pension_scheme_current_value", a["value"])
        put("pension_scheme_contribution", a["contribution"])
        put("pension_scheme_maturity_date", a["maturity_date"] or a["maturity_year"])
    if a := by_type.get(("spouse", "epf")):
        put("spouse_investment_pf_current_value", a["value"])
        put("spouse_investment_pf_contribution", a["contribution"])
        f["is_spouse_investment"] = 1

    fixed = _rows(conn, "SELECT * FROM fixed_income_holdings WHERE client_id = %(id)s ORDER BY display_order, id",
                  client_id)
    fds = [x for x in fixed if x["owner"] == "self" and x["instrument"] == "fd"]
    overflow("FDs", fds, MAX_FDS)
    if fds:
        f["no_fd"] = min(len(fds), MAX_FDS)
    for n, fd in enumerate(fds[:MAX_FDS], start=1):
        # The mapper's spellings (FD_{n}_...), not the original sheet's FD2_/FD_3_Bank_ variants.
        put(f"FD_{n}_bank_name", fd["institution_name"])
        put(f"FD_{n}_invested_amount", fd["principal_amount"])
        put(f"FD_{n}_rate_of_intrest", fd["interest_rate"])
        put(f"FD_{n}_maturity_date", fd["maturity_date"])
    bonds = [x for x in fixed if x["owner"] == "self" and x["instrument"] == "bond"]
    overflow("bonds", bonds, 1)
    if bonds:
        b = bonds[0]
        f["is_bonds"] = "Yes"
        put("bond_name", b["institution_name"])
        put("bond_invested_amount", b["principal_amount"])
        put("bond_rate_interest", b["interest_rate"])
        put("bond_tenure", b["tenure_years"])
        put("bond_amount_contribution", b["periodic_contribution"])
    spouse_fi = [x for x in fixed if x["owner"] == "spouse"]
    overflow("spouse FDs/bonds", spouse_fi, 1)
    if spouse_fi:
        s = spouse_fi[0]
        put("spouse_investment_fd_bond_invested_amount", s["principal_amount"])
        put("spouse_investment_fd_bond_rate_intrest", s["interest_rate"])
        put("spouse_investment_fd_bond_maturity_date", s["maturity_date"])
        f["is_spouse_investment"] = 1

    for e in _rows(conn, "SELECT property_kind, sum(current_value) AS value FROM real_estate "
                         "WHERE client_id = %(id)s GROUP BY property_kind", client_id):
        put({"self_occupied": "self_occupied_property_value", "rental": "rental_property_value",
             "other": "other_real_estate_investments_current_value",
             "land": "land_investments_current_value"}[e["property_kind"]], e["value"])

    loans = _rows(conn, "SELECT * FROM loans WHERE client_id = %(id)s ORDER BY display_order, id", client_id)
    homes = [x for x in loans if x["loan_type"] == "home"]
    overflow("home loans", homes, MAX_LOANS_PER_KIND)
    if homes:
        f["no_home_loan"] = min(len(homes), MAX_LOANS_PER_KIND)
    for n, loan in enumerate(homes[:MAX_LOANS_PER_KIND], start=1):
        put(f"home_loan_{n}_emi", loan["emi_amount"])
        put(f"home_loan_{n}_rate_of_intrest", loan["interest_rate"])
        put(f"home_loan_{n}_outstanding_amount", loan["outstanding_balance"])
    for loan_type, flag, emi, bal, rate in (
        ("car", "is_car_loan", "car_loan_emi", "car_loan_outstanding_amount", "car_loan_rate_intrest"),
        ("personal", "is_personal_loan", "personal_loan_emi", "personal_loan_oustanding_amount",
         "personal_loan_rate_intrest"),
    ):
        of_type = [x for x in loans if x["loan_type"] == loan_type]
        overflow(f"{loan_type} loans", of_type, MAX_LOANS_PER_KIND)
        if of_type:
            f[flag] = "Yes"
            put(emi, of_type[0]["emi_amount"])
            put(bal, of_type[0]["outstanding_balance"])
            put(rate, of_type[0]["interest_rate"])
        for n, loan in enumerate(of_type[1:MAX_LOANS_PER_KIND], start=2):
            put(f"{loan_type}_loan_{n}_emi", loan["emi_amount"])
            put(f"{loan_type}_loan_{n}_outstanding_amount", loan["outstanding_balance"])
            put(f"{loan_type}_loan_{n}_rate_intrest", loan["interest_rate"])
    overflow("other loans", [x for x in loans if x["loan_type"] == "other"], 0)

    goals = _rows(conn, "SELECT * FROM financial_goals WHERE client_id = %(id)s ORDER BY target_year, goal_name",
                  client_id)
    marriages = [g for g in goals if g["goal_type"] == "marriage"]
    for g in marriages:
        if slot := child_slots.get(g["child_id"]):
            put(f"child_{slot}_marriage_target_amount", g["capital_required_today"])
            put(f"child_{slot}_marriage_target_year", g["target_year"])
    selectable = [g for g in goals if g["goal_type"] != "marriage"]
    selected_labels, other_n = [], 0
    for g in selectable:
        typed = TYPED_GOALS.get(g["goal_type"])
        if typed and typed[1] not in f:
            label, amount_key, year_key = typed
            put(amount_key, g["capital_required_today"])
            put(year_key, g["target_year"])
        else:
            other_n += 1
            suffix = "" if other_n == 1 else f"_{other_n}"
            label = g["goal_name"]
            put(f"other_goal_name{suffix}", label)
            put(f"capital_required_other_goal{suffix}", g["capital_required_today"])
            put(f"target_year_other_goal{suffix}", g["target_year"])
        if g["is_selected"]:
            selected_labels.append(label)
    if len(selected_labels) < len(selectable):
        f["other_financial_goals"] = selected_labels   # only when something is unticked
    goal_names = {g["id"]: g["goal_name"] for g in goals}

    policies = _rows(conn, "SELECT * FROM insurance_policies WHERE client_id = %(id)s ORDER BY display_order, id",
                     client_id)

    def category(name, provided_by=None):
        return [p for p in policies if p["category"] == name and (provided_by is None or p["provided_by"] == provided_by)]

    def combine(rows, name_key, cover_key):
        if rows:
            put(name_key, ", ".join(p["insurer_name"] for p in rows if p["insurer_name"]) or None)
            covers = [p["cover_amount"] for p in rows if p["cover_amount"] is not None]
            put(cover_key, sum(covers) if covers else None)

    combine(category("term_life"), "life_Insurance_company_name", "life_insurance_coverage_value")
    for slot in ("employer", "self"):
        combine(category("health", slot), f"medical_insurance_{slot}_name",
                f"medical_insurance_{slot}_coverage_value")

    def linked(p):
        return goal_names.get(p["linked_goal_id"]) or p["linked_goal_label"]

    lic = category("traditional")
    overflow("LIC policies", lic, MAX_LIC)
    if lic:
        f["no_lic_policies"] = min(len(lic), MAX_LIC)
    for n, p in enumerate(lic[:MAX_LIC], start=1):
        k = f"lic_policy_{n}_"
        put(f"{k}name", p["policy_name"])
        put(f"{k}commencement_date", p["commencement_date"] or p["commencement_year"])
        put(f"{k}premium", p["annual_premium"])
        put(f"{k}ppt", p["premium_payment_term"])
        put(f"{k}policy_period", p["policy_term"])
        put(f"{k}maturity_value", p["maturity_value"])
        put(f"{k}linked_goal_name", linked(p))
    ulips = category("ulip")
    overflow("ULIPs", ulips, MAX_ULIPS)
    if ulips:
        f["is_ulips"] = "Yes"
    for n, p in enumerate(ulips[:MAX_ULIPS], start=1):
        k = f"ulip_policy_{n}_"
        put(f"{k}name", p["policy_name"])
        put(f"{k}commenecement_date", p["commencement_date"] or p["commencement_year"])
        put(f"{k}premium", p["annual_premium"])
        put(f"{k}ppt", p["premium_payment_term"])
        put(f"{k}term", p["policy_term"])
        put(f"{k}maturity_value", p["maturity_value"])
        put(f"{k}maturity_year", p["maturity_year"])
        put(f"{k}linked_goal_name", linked(p))

    grants = _rows(conn, "SELECT * FROM rsu_grants WHERE client_id = %(id)s ORDER BY display_order, id", client_id)
    if grants:
        f["Is_esop(s)"] = "RSU(S)"
        f["No of companies"] = len(grants)
    for n, grant in enumerate(grants, start=1):
        put(f"rsu_company_{n}", grant["company_name"])
        put(f"rsu_ticker_{n}", grant["ticker"])
        vestings = conn.execute("SELECT * FROM rsu_vestings WHERE grant_id = %s ORDER BY vest_year",
                                (grant["id"],)).fetchall()
        f[f"rsu_duration_{n}"] = len(vestings)
        for m, v in enumerate(vestings, start=1):
            put(f"rsu_{n}_year_{m}", str(v["vest_year"]))
            put(f"rsu_{n}_vesting_{m}", v["vesting"])
            put(f"rsu_{n}_no_shares_{m}", v["no_shares"])
    return f


# ── Writes (the PATCH whitelist) ─────────────────────────────────────────────

def patch_fields(record_id: str, fields: dict) -> None:
    """Apply validated PATCH fields (spouse + education destinations). ValueError -> 422."""
    import psycopg

    client_id = _client_uuid(record_id)
    try:
        _patch(client_id, fields)
    except (psycopg.errors.IntegrityError, psycopg.errors.DataError) as exc:
        # e.g. a negative amount: the database checks reject it.
        raise ValueError(str(exc).splitlines()[0]) from exc


def _patch(client_id, fields: dict) -> None:
    with _connect() as conn, conn.transaction():
        conn.execute("SELECT set_config('app.actor', 'dashboard', true)")
        if conn.execute("SELECT 1 FROM clients WHERE id = %s AND deleted_at IS NULL FOR UPDATE",
                        (client_id,)).fetchone() is None:
            raise ClientNotFound(str(client_id))

        spouse_cols = {}
        if "spouse_name" in fields:
            spouse_cols["full_name"] = (fields["spouse_name"] or "").strip() or None
        if "spouse_dob" in fields:
            spouse_cols["date_of_birth"] = _iso_date_or_none("spouse_dob", fields["spouse_dob"])
        if spouse_cols:
            cols = ", ".join(spouse_cols)
            updates = ", ".join(f"{c} = EXCLUDED.{c}" for c in spouse_cols)
            conn.execute(f"INSERT INTO spouses (client_id, {cols}) VALUES (%s{', %s' * len(spouse_cols)}) "
                         f"ON CONFLICT (client_id) DO UPDATE SET {updates}",
                         [client_id, *spouse_cols.values()])

        for key, asset_class in SPOUSE_HOLDINGS.items():
            if key not in fields:
                continue
            if fields[key] is None:
                conn.execute("DELETE FROM market_holdings WHERE client_id = %s AND owner = 'spouse' "
                             "AND asset_class = %s", (client_id, asset_class))
            else:
                conn.execute("INSERT INTO market_holdings (client_id, owner, asset_class, current_value) "
                             "VALUES (%s, 'spouse', %s, %s) ON CONFLICT (client_id, owner, asset_class) "
                             "DO UPDATE SET current_value = EXCLUDED.current_value",
                             (client_id, asset_class, fields[key]))

        _patch_single_row(
            conn, client_id, fields, table="retirement_accounts",
            where="owner = 'spouse' AND account_type = 'epf'",
            fixed={"owner": "spouse", "account_type": "epf", "contribution_frequency": "monthly"},
            columns={"spouse_investment_pf_current_value": ("current_value", lambda v: v),
                     "spouse_investment_pf_contribution": ("contribution_amount", lambda v: v)})
        _patch_single_row(
            conn, client_id, fields, table="fixed_income_holdings", where="owner = 'spouse'",
            fixed={"owner": "spouse", "instrument": "fd"},
            columns={"spouse_investment_fd_bond_invested_amount": ("principal_amount", lambda v: v),
                     "spouse_investment_fd_bond_rate_intrest": ("interest_rate", _fraction),
                     "spouse_investment_fd_bond_maturity_date": (
                         "maturity_date", lambda v: _iso_date_or_none("spouse_investment_fd_bond_maturity_date", v))})

        children = None
        for key, value in fields.items():
            if not (m := EDUCATION_FIELD.fullmatch(key)):
                continue
            if children is None:
                children = [r["id"] for r in conn.execute(
                    "SELECT id FROM children WHERE client_id = %s ORDER BY display_order", (client_id,))]
            slot = int(m[1])
            if slot > len(children):
                raise ValueError(f"{key}: this client has no child {slot}")
            level = "ug" if m[2] == "graduation" else "pg"
            column = m[3]   # "destination" or "stream"; the column name is fixed by the regex
            conn.execute(f"INSERT INTO child_education_plans (child_id, level, {column}) VALUES (%s, %s, %s) "
                         f"ON CONFLICT (child_id, level) DO UPDATE SET {column} = EXCLUDED.{column}",
                         (children[slot - 1], level, value))


def _patch_single_row(conn, client_id, fields, *, table, where, fixed, columns):
    """Upsert the one row a group of spouse fields lives in; delete it when everything is cleared."""
    given = {col: convert(fields[key]) for key, (col, convert) in columns.items() if key in fields}
    if not given:
        return
    row = conn.execute(f"SELECT id, {', '.join(c for c, _ in columns.values())} FROM {table} "
                       f"WHERE client_id = %s AND {where} ORDER BY id LIMIT 1", (client_id,)).fetchone()
    merged = {c: (row or {}).get(c) for c, _ in columns.values()} | given
    if all(v is None for v in merged.values()):
        if row:
            conn.execute(f"DELETE FROM {table} WHERE id = %s", (row["id"],))
        return
    if row:
        sets = ", ".join(f"{c} = %s" for c in given)
        conn.execute(f"UPDATE {table} SET {sets} WHERE id = %s", [*given.values(), row["id"]])
    else:
        cols = {**fixed, **merged, "client_id": client_id}
        conn.execute(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))})",
                     list(cols.values()))


# ── Writes (a whole intake-form submission, plan 0020) ───────────────────────

MAX_RSU_COMPANIES, MAX_RSU_YEARS, MAX_OTHER_GOALS = 3, 4, 5
# Stored for the client but not asked by the form: an edit keeps them.
NOT_ON_FORM = ("cash_at_bank", "miscellaneous_expenses", "is_bonds", "bond_name", "bond_invested_amount",
               "bond_rate_interest", "bond_tenure", "bond_amount_contribution")
_DETAIL_TABLES = ("client_cashflow", "spouses", "children", "child_education_plans", "child_savings_schemes",
                  "market_holdings", "retirement_accounts", "fixed_income_holdings", "real_estate", "loans",
                  "rsu_grants", "rsu_vestings", "financial_goals", "insurance_policies")
_ROW_BOOKKEEPING = {"id", "client_id", "child_id", "grant_id", "property_id", "linked_goal_id", "created_at",
                    "updated_at", "row_version", "display_order"}


def fields_version(fields: dict) -> str:
    """Fingerprint of a client's data. The form sends it back so a stale edit is refused."""
    return hashlib.sha256(json.dumps(fields, sort_keys=True, default=str).encode()).hexdigest()[:16]


def _transform(fields: dict):
    from import_airtable import transform

    t = transform(fields, "intake-form", None)
    if t.client["full_name"] == "Unknown":
        raise ValueError("Name is required")
    return t


def _saved(conn, client_id, status: str, warnings: list[str]) -> dict:
    code = conn.execute("SELECT client_code FROM clients WHERE id = %s", (client_id,)).fetchone()["client_code"]
    return {"record_id": str(client_id), "client_code": code, "status": status,
            "version": fields_version(_build_fields(conn, client_id)), "warnings": warnings}


def _write(fn):
    """Run one save; database checks that reject a value become ValueError (422)."""
    import psycopg

    try:
        with _connect() as conn, conn.transaction():
            conn.execute("SELECT set_config('app.actor', 'intake-form', true)")
            return fn(conn)
    except (psycopg.errors.IntegrityError, psycopg.errors.DataError) as exc:
        if getattr(exc.diag, "constraint_name", None) == "clients_pan_hmac_key":
            raise ValueError("Another client already has this PAN") from exc
        raise ValueError(str(exc).splitlines()[0]) from exc


def create_client(fields: dict, submission_key: uuid.UUID) -> dict:
    """Create a client from the form. Repeating a submission_key returns the first client."""
    from import_airtable import _insert, relationship_manager_id, store_pan, write_client_details

    t = _transform(fields)

    def save(conn):
        # Serialise double clicks: the second request waits, then finds the first one's client.
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (str(submission_key),))
        existing = conn.execute("SELECT id FROM clients WHERE submission_key = %s", (submission_key,)).fetchone()
        if existing:
            return _saved(conn, existing["id"], "already_saved", [])
        client = dict(t.client, submission_key=submission_key)
        if t.relationship_manager:
            client["relationship_manager_id"] = relationship_manager_id(conn, t.relationship_manager)
        client_id = _insert(conn, "clients", client, "id")
        store_pan(conn, client_id, t, os.getenv("PAN_ENCRYPTION_KEY") or None)
        write_client_details(conn, client_id, t)
        return _saved(conn, client_id, "created", t.warnings)

    return _write(save)


def replace_client(record_id: str, fields: dict, base_version: str) -> dict:
    """Save an edited form over an existing client. SaveConflict -> 409, nothing written."""
    from import_airtable import delete_client_details, relationship_manager_id, store_pan, write_client_details
    from psycopg.types.json import Jsonb

    client_id = _client_uuid(record_id)

    def save(conn):
        client = conn.execute("SELECT id, extra FROM clients WHERE id = %s AND deleted_at IS NULL FOR UPDATE",
                              (client_id,)).fetchone()
        if client is None:
            raise ClientNotFound(record_id)
        current = _build_fields(conn, client_id)
        if fields_version(current) != base_version:
            raise SaveConflict("This client was changed after you opened the form. "
                               "Choose Start over to load the latest details, then make your changes again.")
        hidden = _not_on_form(conn, client_id, current)
        if hidden:
            raise SaveConflict("Not saved: this client has details the form cannot show (" + ", ".join(hidden)
                               + "), and saving here would remove them.")

        merged = dict(fields)
        # The NPS maturity goes with the account, so it is kept only while the form still has one.
        nps = merged.get("pension_scheme_current_value") or merged.get("pension_scheme_contribution")
        for key in NOT_ON_FORM + (("pension_scheme_maturity_date",) if nps else ()):
            if key in current:
                merged.setdefault(key, current[key])
        t = _transform(merged)
        # Goals whose year has passed are left out of the plan, so the form never showed them.
        lapsed = conn.execute(
            "SELECT g.goal_type, g.goal_name, g.capital_required_today, g.target_year, g.recurrence, g.is_selected, "
            "g.priority_order, k.full_name AS child_name FROM financial_goals g LEFT JOIN children k ON k.id = g.child_id "
            "WHERE g.client_id = %s AND g.target_year < %s", (client_id, date.today().year)).fetchall()

        kept_extra = {k: v for k, v in client["extra"].items() if k != "vacation_recurring"}   # the form asks this
        row = dict(t.client, extra=Jsonb({**kept_extra, **t.client["extra"]}))
        if t.relationship_manager:
            row["relationship_manager_id"] = relationship_manager_id(conn, t.relationship_manager)
        conn.execute(f"UPDATE clients SET {', '.join(f'{k} = %s' for k in row)} WHERE id = %s",
                     [*row.values(), client_id])
        store_pan(conn, client_id, t, os.getenv("PAN_ENCRYPTION_KEY") or None)
        delete_client_details(conn, client_id)
        write_client_details(conn, client_id, t)
        for goal in lapsed:
            _restore_goal(conn, client_id, goal)
        return _saved(conn, client_id, "updated", t.warnings)

    return _write(save)


def _restore_goal(conn, client_id, goal: dict) -> None:
    from import_airtable import _insert

    goal = dict(goal)
    child_name = goal.pop("child_name")
    child_id = None
    if goal["goal_type"] == "marriage":
        child = conn.execute(
            "SELECT k.id FROM children k LEFT JOIN financial_goals g ON g.child_id = k.id "
            "WHERE k.client_id = %s AND k.full_name = %s AND g.id IS NULL LIMIT 1", (client_id, child_name)).fetchone()
        if child is None:   # the child was removed or renamed, or has a new marriage goal
            return
        child_id = child["id"]
    _insert(conn, "financial_goals", dict(goal, client_id=client_id, child_id=child_id))


def _detail_rows(conn, client_id) -> dict[str, list[str]]:
    """Every detail row's content, without ids and bookkeeping, for comparison."""
    parents = {"child_education_plans": ("child_id", "children"), "child_savings_schemes": ("child_id", "children"),
               "rsu_vestings": ("grant_id", "rsu_grants")}
    out = {}
    for table in _DETAIL_TABLES:
        where = "client_id = %s"
        if table in parents:
            key, parent = parents[table]
            where = f"{key} IN (SELECT id FROM {parent} WHERE client_id = %s)"
        rows = []
        for r in conn.execute(f"SELECT * FROM {table} WHERE {where}", (client_id,)):
            row = {k: v for k, v in r.items() if k not in _ROW_BOOKKEEPING and v is not None}
            if r.get("linked_goal_id"):
                row.pop("linked_goal_label", None)     # shown as the goal's own name
            if table == "retirement_accounts":         # an unlabelled account is read as the usual one
                row.setdefault("contribution_frequency", "annual" if r["account_type"] == "ppf" else "monthly")
                if r["account_type"] == "nps":
                    row.pop("scheme_name", None)
            if row.get("goal_type") not in (None, "marriage"):
                row.pop("goal_type")                   # a second car goal is shown as a custom goal
            if any(v != 0 for k, v in row.items() if k != "owner"):
                rows.append(json.dumps(row, sort_keys=True, default=str))
        out[table] = sorted(rows)
    return out


def _not_on_form(conn, client_id, current: dict) -> list[str]:
    """Names of details that saving the form would lose. Empty when everything can be shown.

    Rewrites the client from `current` in a savepoint, compares the rows, and rolls back.
    """
    import psycopg
    from financial_goals import read_financial_goals
    from import_airtable import delete_client_details, write_client_details

    hidden = []
    before = _detail_rows(conn, client_id)
    with conn.transaction() as probe:
        delete_client_details(conn, client_id)
        write_client_details(conn, client_id, _transform(current))
        after = _detail_rows(conn, client_id)
        for table in _DETAIL_TABLES:
            if before[table] != after[table]:
                hidden.append(table.replace("_", " "))
        raise psycopg.Rollback(probe)
    # The API can return these, but the form has fewer slots.
    slots = lambda rx: [int(m[1]) for k in current if (m := re.fullmatch(rx, k))]  # noqa: E731
    if max(slots(r"rsu_company_(\d+)"), default=0) > MAX_RSU_COMPANIES or \
            max(slots(r"rsu_\d+_year_(\d+)"), default=0) > MAX_RSU_YEARS:
        hidden.append("RSU grants")
    shown_goals = [g for g in read_financial_goals(current)[0] if not g.get("child_slot")]
    if len(shown_goals) > MAX_OTHER_GOALS:
        hidden.append(f"more than {MAX_OTHER_GOALS} goals")
    return hidden

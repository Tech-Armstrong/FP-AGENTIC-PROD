"""Import Airtable "Table 1" client records into the Postgres schema (schema.sql).

Sources:
  --api                       Airtable REST API (AIRTABLE_TOKEN / AIRTABLE_BASE_ID / AIRTABLE_TABLE)
  --csv PATH --slash-dates X  An Airtable CSV export. X is mdy (4/5/2021 = 5 Apr) or dmy (= 4 May).

Examples:
  python backend/db/import_airtable.py --csv export.csv --slash-dates mdy --dry-run
  python backend/db/import_airtable.py --api --database-url postgresql://user:pass@localhost:5432/fp_clients
  python backend/db/import_airtable.py --api --replace      # refresh clients imported earlier

Nothing is written to Airtable. Every non-empty Airtable field that is not mapped
to a column is kept in clients.extra, so the import loses no data.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# Airtable fields that only describe other fields (counts and yes/no flags).
# They are not stored: the rows themselves say the same thing.
DERIVED_FIELDS = frozenset({
    "is_kids", "no_fd", "is_bonds", "no_home_loan", "is_car_loan", "is_personal_loan",
    "no_lic_policies", "is_ulips", "is_spouse_investment", "No of companies", "Is_esop(s)",
    "other_financial_goals",
    # Intake form (/intake) helper answers that steer the form; the mapper ignores them too.
    "has_kids", "marital_status", "has_home_loan", "has_fd", "has_lic", "has_life_cover",
    "no_ulips", "property_kinds", "no_other_goals", "no_car_loan", "no_personal_loan",
    "retirement_kinds", "employer_stock",
})
DERIVED_PATTERNS = (re.compile(r"rsu_duration_\d+"), re.compile(r"child_\d+_(?:has_ssy|plan_pg|plan_marriage)"),
                    re.compile(r"goal_\d+_(?:name|amount|year)"))   # the form also fills the goal columns


# ── Value parsing ────────────────────────────────────────────────────────────

def _blank(value) -> bool:
    return value is None or (isinstance(value, str) and value.strip() in ("", "NA", "N/A"))


def parse_number(value) -> Decimal | None:
    if _blank(value) or isinstance(value, bool):
        return None
    try:
        number = Decimal(str(value).replace(",", "").replace("%", "").replace("₹", "").strip())
    except InvalidOperation:
        raise ValueError(f"not a number: {value!r}") from None
    if not number.is_finite():
        raise ValueError(f"not a number: {value!r}")
    return number


def parse_rate(value) -> Decimal | None:
    """Rates are stored as fractions. 9, "9%" and 0.09 all mean 9%."""
    number = parse_number(value)
    if number is None:
        return None
    if number > 1:
        number = number / 100
    if not 0 <= number <= 1:
        raise ValueError(f"rate out of range: {value!r}")
    return number.quantize(Decimal("0.000001"))


def parse_flag(value) -> bool:
    if isinstance(value, bool):
        return value
    return not _blank(value) and str(value).strip().lower() in ("yes", "true", "1", "y")


ISO_DATE = re.compile(r"(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?")
YEAR_ONLY = re.compile(r"(\d{4})(?:\.0)?")
SLASH_DATE = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})")


@dataclass
class ParsedDate:
    value: date | None = None
    year: int | None = None
    ambiguous: bool = False


def parse_date(value, slash_order: str | None) -> ParsedDate:
    """ISO dates, bare years ("2022") and slash dates. Raises ValueError if unreadable."""
    if _blank(value):
        return ParsedDate()
    text = str(value).strip()
    if m := ISO_DATE.fullmatch(text):
        d = date(int(m[1]), int(m[2]), int(m[3]))
        return ParsedDate(d, d.year)
    if m := YEAR_ONLY.fullmatch(text):
        return ParsedDate(None, int(m[1]))
    if m := SLASH_DATE.fullmatch(text):
        a, b, year = int(m[1]), int(m[2]), int(m[3])
        if a > 12 and b <= 12:
            order, ambiguous = "dmy", False
        elif b > 12 and a <= 12:
            order, ambiguous = "mdy", False
        else:
            if slash_order is None:
                raise ValueError(f"ambiguous date {text!r}: pass --slash-dates mdy or dmy")
            order, ambiguous = slash_order, a != b
        month, day = (a, b) if order == "mdy" else (b, a)
        d = date(year, month, day)
        return ParsedDate(d, year, ambiguous)
    raise ValueError(f"unreadable date: {value!r}")


SALUTATION = re.compile(r"(Mr|Ms|Mrs|Dr)\.?\s+(.+)", re.IGNORECASE)
PAN_FORMAT = re.compile(r"[A-Z]{5}[0-9]{4}[A-Z]")


# ── Transform: one Airtable record -> rows for every table ───────────────────

@dataclass
class Transformed:
    key: str
    client: dict
    cashflow: dict
    pan: str | None = None
    relationship_manager: str | None = None
    spouse: dict | None = None
    children: list[dict] = field(default_factory=list)          # {"row", "education": [...], "ssy": [...]}
    market_holdings: list[dict] = field(default_factory=list)
    retirement_accounts: list[dict] = field(default_factory=list)
    fixed_income_holdings: list[dict] = field(default_factory=list)
    real_estate: list[dict] = field(default_factory=list)       # each has "_key" for loan linking
    loans: list[dict] = field(default_factory=list)             # "_property_key" links to real_estate
    rsu_grants: list[dict] = field(default_factory=list)        # {"row", "vestings": [...]}
    financial_goals: list[dict] = field(default_factory=list)
    insurance_policies: list[dict] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def row_counts(self) -> dict[str, int]:
        return {
            "children": len(self.children),
            "child_education_plans": sum(len(c["education"]) for c in self.children),
            "child_savings_schemes": sum(len(c["ssy"]) for c in self.children),
            "market_holdings": len(self.market_holdings),
            "retirement_accounts": len(self.retirement_accounts),
            "fixed_income_holdings": len(self.fixed_income_holdings),
            "real_estate": len(self.real_estate),
            "loans": len(self.loans),
            "rsu_grants": len(self.rsu_grants),
            "rsu_vestings": sum(len(g["vestings"]) for g in self.rsu_grants),
            "financial_goals": len(self.financial_goals),
            "insurance_policies": len(self.insurance_policies),
        }


class _Reader:
    """Reads fields, records which ones were used and collects warnings."""

    def __init__(self, fields: dict, slash_order: str | None):
        self.fields = fields
        self.slash_order = slash_order
        self.used: set[str] = set()
        self.warnings: list[str] = []

    def raw(self, *keys):
        """First non-blank value among alternative spellings of a field."""
        for key in keys:
            self.used.add(key)
        for key in keys:
            if not _blank(self.fields.get(key)):
                return self.fields[key]
        return None

    def text(self, *keys) -> str | None:
        value = self.raw(*keys)
        if value is None:
            return None
        if isinstance(value, list):
            value = ", ".join(str(v) for v in value)
        return str(value).strip() or None

    def number(self, *keys) -> Decimal | None:
        try:
            return parse_number(self.raw(*keys))
        except ValueError as exc:
            self.warnings.append(f"{keys[0]}: {exc}; left empty")
            return None

    def money(self, *keys) -> Decimal | None:
        number = self.number(*keys)
        if number is not None and number < 0:
            self.warnings.append(f"{keys[0]}: negative amount {number}; left empty")
            return None
        return None if number is None else number.quantize(Decimal("0.01"))

    def integer(self, *keys, low: int | None = None, high: int | None = None) -> int | None:
        number = self.number(*keys)
        if number is None:
            return None
        if number != number.to_integral_value():
            self.warnings.append(f"{keys[0]}: expected a whole number, got {number}; left empty")
            return None
        value = int(number)
        if (low is not None and value < low) or (high is not None and value > high):
            self.warnings.append(f"{keys[0]}: {value} is outside {low}-{high}; left empty")
            return None
        return value

    def rate(self, *keys) -> Decimal | None:
        try:
            return parse_rate(self.raw(*keys))
        except ValueError as exc:
            self.warnings.append(f"{keys[0]}: {exc}; left empty")
            return None

    def date(self, *keys) -> ParsedDate:
        raw = self.raw(*keys)
        try:
            parsed = parse_date(raw, self.slash_order)
        except ValueError as exc:
            self.warnings.append(f"{keys[0]}: {exc}; left empty")
            return ParsedDate()
        if parsed.ambiguous:
            self.warnings.append(
                f"{keys[0]}: {raw!r} is ambiguous; read as {parsed.value.isoformat()} "
                f"(--slash-dates {self.slash_order})")
        return parsed

    def full_date(self, *keys) -> date | None:
        parsed = self.date(*keys)
        if parsed.value is None and parsed.year is not None:
            self.warnings.append(f"{keys[0]}: only a year ({parsed.year}) was given; left empty")
        return parsed.value

    def flag(self, key) -> bool:
        return parse_flag(self.raw(key))

    def slots(self, pattern: str) -> list[int]:
        """Slot numbers present in field names, e.g. pattern r"child_(\\d+)_name"."""
        rx = re.compile(pattern)
        return sorted({int(m[1]) for name in self.fields if (m := rx.fullmatch(name))})


def _any(*values) -> bool:
    return any(v not in (None, 0, Decimal(0), "") for v in values)


def _normalise_gender(r: _Reader, key: str) -> str | None:
    value = r.text(key)
    if value is None:
        return None
    mapped = {"male": "Male", "m": "Male", "female": "Female", "f": "Female", "other": "Other"}.get(value.lower())
    if mapped is None:
        r.warnings.append(f"{key}: unknown gender {value!r}; left empty")
    return mapped


def _normalise_destination(r: _Reader, key: str) -> str | None:
    value = r.text(key)
    if value is None:
        return None
    mapped = {"domestic": "Domestic", "india": "Domestic", "international": "International",
              "abroad": "International"}.get(value.lower())
    if mapped is None:
        r.warnings.append(f"{key}: unknown destination {value!r}; left empty")
    return mapped


GOAL_SLOTS = (
    ("home_purchase", "Home Purchase - Residential", "capital_required_for_home_purchase", "target_year_home_purchase"),
    ("real_estate", "Real Estate", "capital_required_real_estate", "target_year_real_estate"),
    ("car", "Car", "capital_required_car", "target_year_car"),
    # The base spells this "vaccation"; accept both spellings, never mix slots.
    ("vacation", "Vacation", "capital_required_vaccation", "target_year_vaccation"),
    ("vacation", "Vacation", "capital_required_vacation", "target_year_vacation"),
)


def transform(fields: dict, record_id: str | None, slash_order: str | None) -> Transformed:
    r = _Reader(fields, slash_order)

    # ── Client ───────────────────────────────────────────────────────────────
    name = r.text("Name") or "Unknown"
    salutation = None
    if m := SALUTATION.fullmatch(name):
        salutation = m[1].capitalize() + "."
        name = m[2].strip()
    client = {
        "salutation": salutation,
        "full_name": name,
        "date_of_birth": r.full_date("dob"),
        "organization_name": r.text("organization_name"),
        "desired_retirement_age": r.integer("desired_retirement_age", low=30, high=80),
    }
    out = Transformed(key=record_id or f"csv:{name.casefold()}", client=client, cashflow={})

    pan = r.text("PAN")
    if pan:
        pan = pan.upper().replace(" ", "")
        if not PAN_FORMAT.fullmatch(pan):
            r.warnings.append("PAN: does not look like a valid PAN (AAAAA9999A); stored as given")
        out.pan = pan
    out.relationship_manager = r.text("Relationship Manager Name")

    out.cashflow = {
        "monthly_salary": r.money("current_salary"),
        "monthly_other_income": r.money("other_income"),
        "monthly_expenses_excl_emi": r.money("current_monthly_expsenses"),
        "monthly_misc_kids_expenses": r.money("miscellaneous_expenses"),
        "annual_vacation_expenses": r.money("current_annual_vaction_expenses"),
        "vacation_frequency": r.text("Vaccation_Frequency"),
        "emergency_fund": r.money("emergency_fund"),
        "lumpsum_kept_aside": r.money("lumpsum_kept_aside"),
        "cash_at_bank": r.money("cash_at_bank"),
    }

    spouse_name, spouse_dob = r.text("spouse_name"), r.full_date("spouse_dob")
    if spouse_name or spouse_dob:
        out.spouse = {"full_name": spouse_name, "date_of_birth": spouse_dob}

    # ── Children ─────────────────────────────────────────────────────────────
    child_slots = sorted(set(r.slots(r"child_(\d+)_.+")) | {1, 2, 3})
    for n in child_slots:
        p = f"child_{n}_"
        child_name = r.text(f"{p}name")
        education = []
        for level, stream_key, dest_key, dur_key in (
            ("ug", f"{p}graduation_stream", f"{p}graduation_destination", f"{p}course_duration_ug"),
            ("pg", f"{p}post_graduation_stream", f"{p}post_graduation_destination", f"{p}course_duration_pg"),
        ):
            row = {
                "level": level,
                "stream": r.text(stream_key),
                "destination": _normalise_destination(r, dest_key),
                "course_duration_years": r.integer(dur_key, low=1, high=10),
            }
            if _any(row["stream"], row["destination"], row["course_duration_years"]):
                education.append(row)
        ssy = []
        ssy_row = {
            "scheme_type": "ssy",
            "current_value": r.money(f"{p}ssy_current_amount", f"{p}ssy_current_value"),
            "annual_contribution": r.money(f"{p}ssy_contribution"),
            "commencement_date": r.full_date(f"{p}ssy_commencement_date", f"{p}ssy_commenecement_date"),
        }
        if _any(ssy_row["current_value"], ssy_row["annual_contribution"], ssy_row["commencement_date"]):
            ssy.append(ssy_row)
        dob = r.full_date(f"{p}dob")
        gender = _normalise_gender(r, f"{p}gender")
        if not child_name:
            if education or ssy or dob or gender:
                r.warnings.append(f"child {n}: has details but no name; not imported (kept in extra)")
                r.used -= {k for k in fields if k.startswith(p)}
            continue
        out.children.append({
            "row": {"display_order": len(out.children) + 1, "full_name": child_name,
                    "date_of_birth": dob, "gender": gender},
            "education": education,
            "ssy": ssy,
        })
        # Marriage goal, linked to this child. The name matches what the planner looks for.
        cost_key, year_key = f"{p}marriage_target_amount", f"{p}marriage_target_year"
        cost, year = r.money(cost_key), r.integer(year_key, low=1900, high=2200)
        if cost and year is not None:
            out.financial_goals.append({
                "goal_type": "marriage", "goal_name": f"{child_name} Marriage", "capital_required_today": cost,
                "target_year": year, "is_selected": True, "_child_order": len(out.children)})
        elif _any(cost, year):
            r.warnings.append(f"goal '{child_name} Marriage': needs both a positive amount and a target year; "
                              f"not imported (kept in extra)")
            r.used -= {cost_key, year_key}

    # ── Market holdings (self + spouse) ──────────────────────────────────────
    sip = r.money("current_sip_going_on")
    for owner, asset_class, keys in (
        ("self", "mutual_fund", ("mutual_fund_current_value",)),
        ("self", "direct_equity", ("direct_equity_current_value",)),
        ("self", "reit", ("riet(s)_current_value",)),
        ("self", "pms_aif", ("pms_aif_current_value",)),
        ("self", "esop_vested", ("vested_esop(s)_value",)),
        ("self", "esop_unvested", ("unvested_esop(s)_value",)),
        ("spouse", "mutual_fund", ("spouse_investment_mutual_fund_value",)),
        ("spouse", "direct_equity", ("spouse_investment_direct_equity_value",)),
        ("spouse", "esop_vested", ("spouse_investment_vestd_esop",)),
        ("spouse", "esop_unvested", ("spouse_investment_unvested_esop",)),
    ):
        value = r.money(*keys)
        row_sip = sip if (owner, asset_class) == ("self", "mutual_fund") else None
        if _any(value, row_sip):
            out.market_holdings.append({"owner": owner, "asset_class": asset_class,
                                        "current_value": value or Decimal("0.00"), "monthly_sip": row_sip})

    # ── Retirement accounts ──────────────────────────────────────────────────
    def add_retirement(owner, account_type, value, contribution, frequency, **extra):
        if _any(value, contribution, *extra.values()):
            out.retirement_accounts.append({
                "owner": owner, "account_type": account_type, "current_value": value,
                "contribution_amount": contribution,
                "contribution_frequency": frequency if contribution is not None else None,
                "scheme_name": None, "maturity_date": None, "maturity_year": None, **extra})

    add_retirement("self", "epf", r.money("pf_current_value"), r.money("pf_employer_monthly_contribution"), "monthly")
    add_retirement("self", "ppf", r.money("ppf_current_value"), r.money("ppf_contribution"), "annual")
    scheme = r.text("pension_scheme_name")
    maturity = r.date("pension_scheme_maturity_date")
    add_retirement(
        "self", "nps" if scheme and "NPS" in scheme.upper() else "other_pension",
        r.money("pension_scheme_current_value"), r.money("pension_scheme_contribution"), "monthly",
        scheme_name=scheme, maturity_date=maturity.value, maturity_year=maturity.year)
    nps_value, nps_contribution = r.money("NPS accumulated till date"), r.money("Contribution ", "Contribution")
    if _any(nps_value, nps_contribution):
        existing = next((a for a in out.retirement_accounts if a["account_type"] == "nps"), None)
        note = ("NPS accumulated till date: imported as an NPS account "
                "(the current planner does not read this column)")
        if existing and existing["current_value"] in (None, 0):
            existing["current_value"] = nps_value
            existing["contribution_amount"] = existing["contribution_amount"] or nps_contribution
            r.warnings.append(note)
        elif not existing:
            add_retirement("self", "nps", nps_value, nps_contribution, None)
            r.warnings.append(note)
        else:
            r.warnings.append("NPS accumulated till date: an NPS value was already given; kept in extra")
            r.used -= {"NPS accumulated till date", "Contribution ", "Contribution"}
    add_retirement("spouse", "epf", r.money("spouse_investment_pf_current_value"),
                   r.money("spouse_investment_pf_contribution"), "monthly")

    # ── Fixed deposits and bonds ─────────────────────────────────────────────
    # Real Airtable spellings first, then the spellings the old mapper used.
    fd_slots = (
        (("FD_1_bank_name",), ("FD_1_invested_amount",), ("FD_1_rate_of_intrest",), ("FD_1_maturity_date",)),
        (("FD_2_bank_name",), ("FD_2_invested_amount",), ("FD2_rate_of_intrest", "FD_2_rate_of_intrest"),
         ("FD_2_maturity_date",)),
        (("FD_3_Bank_name", "FD_3_bank_name"), ("FD_3_amount_invested", "FD_3_invested_amount"),
         ("FD_3_rate_of_intrest",), ("FD_3_Maturity_date", "FD_3_maturity_date")),
    )
    for bank_keys, amount_keys, rate_keys, maturity_keys in fd_slots:
        row = {"owner": "self", "instrument": "fd", "institution_name": r.text(*bank_keys),
               "principal_amount": r.money(*amount_keys), "interest_rate": r.rate(*rate_keys),
               "maturity_date": r.full_date(*maturity_keys), "tenure_years": None, "periodic_contribution": None}
        if _any(row["institution_name"], row["principal_amount"]):
            row["display_order"] = len(out.fixed_income_holdings) + 1
            out.fixed_income_holdings.append(row)
    stated_fds = r.integer("no_fd")
    if stated_fds is not None and stated_fds != len(out.fixed_income_holdings):
        r.warnings.append(f"no_fd says {stated_fds} but {len(out.fixed_income_holdings)} FD(s) have details")
    bond = {"owner": "self", "instrument": "bond", "institution_name": r.text("bond_name"),
            "principal_amount": r.money("bond_invested_amount"), "interest_rate": r.rate("bond_rate_interest"),
            "maturity_date": None, "tenure_years": r.number("bond_tenure"),
            "periodic_contribution": r.money("bond_amount_contribution")}
    if _any(bond["institution_name"], bond["principal_amount"]):
        bond["display_order"] = len(out.fixed_income_holdings) + 1
        out.fixed_income_holdings.append(bond)
    spouse_fd = {"owner": "spouse", "instrument": "fd", "institution_name": None,
                 "principal_amount": r.money("spouse_investment_fd_bond_invested_amount"),
                 "interest_rate": r.rate("spouse_investment_fd_bond_rate_intrest"),
                 "maturity_date": r.full_date("spouse_investment_fd_bond_maturity_date"),
                 "tenure_years": None, "periodic_contribution": None}
    if _any(spouse_fd["principal_amount"]):
        spouse_fd["display_order"] = len(out.fixed_income_holdings) + 1
        out.fixed_income_holdings.append(spouse_fd)

    # ── Real estate ──────────────────────────────────────────────────────────
    for kind, label, key in (
        ("self_occupied", "Self-occupied property", "self_occupied_property_value"),
        ("rental", "Rental property", "rental_property_value"),
        ("other", "Other real estate", "other_real_estate_investments_current_value"),
        ("land", "Land", "land_investments_current_value"),
    ):
        value = r.money(key)
        if _any(value):
            out.real_estate.append({"_key": kind, "property_kind": kind, "property_name": label,
                                    "current_value": value})

    # ── Loans ────────────────────────────────────────────────────────────────
    has_home = any(p["_key"] == "self_occupied" for p in out.real_estate)
    for n in sorted(set(r.slots(r"home_loan_(\d+)_.+")) | {1, 2}):
        p = f"home_loan_{n}_"
        row = {"loan_type": "home", "emi_amount": r.money(f"{p}emi"),
               "interest_rate": r.rate(f"{p}rate_of_intrest"),
               "outstanding_balance": r.money(f"{p}outstanding_amount"),
               # The planner treats every home loan as secured on the self-occupied home.
               "_property_key": "self_occupied" if has_home else None}
        if _any(row["emi_amount"], row["outstanding_balance"]):
            out.loans.append(row)
    stated_home = r.integer("no_home_loan")
    home_count = sum(1 for loan in out.loans if loan["loan_type"] == "home")
    if stated_home is not None and stated_home != home_count:
        r.warnings.append(f"no_home_loan says {stated_home} but {home_count} home loan(s) have details")
    for loan_type, flag_key, emi_key, bal_key, rate_key in (
        ("car", "is_car_loan", "car_loan_emi", "car_loan_outstanding_amount", "car_loan_rate_intrest"),
        ("personal", "is_personal_loan", "personal_loan_emi", "personal_loan_oustanding_amount",
         "personal_loan_rate_intrest"),
        # The form numbers further loans of a kind from 2.
        *((kind, f"is_{kind}_loan", f"{kind}_loan_{n}_emi", f"{kind}_loan_{n}_outstanding_amount",
           f"{kind}_loan_{n}_rate_intrest")
          for kind in ("car", "personal")
          for n in r.slots(rf"{kind}_loan_(\d+)_(?:emi|outstanding_amount|rate_intrest)")),
    ):
        row = {"loan_type": loan_type, "emi_amount": r.money(emi_key), "interest_rate": r.rate(rate_key),
               "outstanding_balance": r.money(bal_key), "_property_key": None}
        if _any(row["emi_amount"], row["outstanding_balance"]):
            if not r.flag(flag_key):
                r.warnings.append(f"{loan_type} loan: has values but {flag_key} is not Yes; imported "
                                  f"(the current planner ignores this loan)")
            out.loans.append(row)
    for i, loan in enumerate(out.loans, start=1):
        loan["display_order"] = i

    # ── Goals ────────────────────────────────────────────────────────────────
    raw_selected = r.raw("other_financial_goals") or []
    labels = raw_selected if isinstance(raw_selected, list) else str(raw_selected).split(",")
    selected = {str(v).strip().casefold().replace("vaccation", "vacation") for v in labels} - {""}
    other_slots = [""] + [f"_{n}" for n in r.slots(r"(?:other_goal_name|capital_required_other_goal|"
                                                   r"target_year_other_goal)_(\d+)")]
    goal_specs = list(GOAL_SLOTS) + [
        ("other", None, f"capital_required_other_goal{s}", f"target_year_other_goal{s}", f"other_goal_name{s}")
        for s in other_slots]
    seen = {(" ".join(g["goal_name"].casefold().split()), g["target_year"], g["capital_required_today"])
            for g in out.financial_goals}   # the children's marriage goals
    for spec in goal_specs:
        goal_type, label, amount_key, year_key = spec[:4]
        title = r.text(spec[4]) if len(spec) > 4 else label
        if goal_type == "other":
            label = "Other Goal"
            title = title or "Other Goal"
        amount, year = r.money(amount_key), r.integer(year_key, low=1900, high=2200)
        if not _any(amount, year):
            if len(spec) > 4 and r.text(spec[4]):
                r.warnings.append(f"goal {title!r}: has a name but no amount or year; kept in extra")
                r.used.discard(spec[4])
            continue
        if not amount or year is None:
            r.warnings.append(f"goal {title!r}: needs both a positive amount and a target year; not imported "
                              f"(kept in extra)")
            r.used -= {amount_key, year_key} | ({spec[4]} if len(spec) > 4 else set())
            continue
        if title.strip().casefold() == "retirement":
            r.warnings.append("goal 'Retirement': a custom goal cannot be named Retirement; kept in extra")
            r.used -= {amount_key, year_key, spec[4]}
            continue
        dedupe = (" ".join(title.casefold().split()), year, amount)
        if dedupe in seen:
            r.warnings.append(f"goal {title!r} {year}: duplicate; imported once")
            continue
        seen.add(dedupe)
        is_selected = not selected or label.casefold() in selected or title.casefold() in selected
        if not is_selected:
            r.warnings.append(f"goal {title!r}: has an amount and year but is not ticked in other_financial_goals; "
                              f"imported with is_selected = false")
        out.financial_goals.append({"goal_type": goal_type, "goal_name": title, "capital_required_today": amount,
                                    "target_year": year, "is_selected": is_selected})
    type_labels = {t: lbl for t, lbl, *_ in GOAL_SLOTS} | {"other": "Other Goal"}
    matched = {g["goal_name"].casefold() for g in out.financial_goals} | {
        type_labels[g["goal_type"]].casefold() for g in out.financial_goals if g["goal_type"] in type_labels}
    for label in sorted(selected - matched):
        r.warnings.append(f"other_financial_goals: {label!r} is ticked but has no matching goal fields")

    # ── Insurance ────────────────────────────────────────────────────────────
    def add_policy(**row):
        values = [v for k, v in row.items() if k not in ("category", "provided_by")]
        if _any(*values):
            row.setdefault("owner", "self")
            row["display_order"] = sum(1 for p in out.insurance_policies if p["category"] == row["category"]) + 1
            out.insurance_policies.append(row)

    add_policy(category="term_life", insurer_name=r.text("life_Insurance_company_name"),
               cover_amount=r.money("life_insurance_coverage_value"))
    for slot in ("employer", "self"):
        add_policy(category="health", provided_by=slot, insurer_name=r.text(f"medical_insurance_{slot}_name"),
                   cover_amount=r.money(f"medical_insurance_{slot}_coverage_value"))
    for n in sorted(set(r.slots(r"lic_policy_(\d+)_.+")) | {1, 2, 3}):
        p = f"lic_policy_{n}_"
        start = r.date(f"{p}commencement_date")
        add_policy(category="traditional", policy_name=r.text(f"{p}name"),
                   commencement_year=start.year, commencement_date=start.value,
                   annual_premium=r.money(f"{p}premium", f"{p}premium_amount"),
                   premium_payment_term=r.integer(f"{p}ppt", low=0, high=100),
                   policy_term=r.integer(f"{p}policy_period", low=0, high=100),
                   maturity_value=r.money(f"{p}maturity_value"),
                   linked_goal_label=r.text(f"{p}linked_goal_name"))
    for n in sorted(set(r.slots(r"ulip_policy_(\d+)_.+")) | {1, 2}):
        p = f"ulip_policy_{n}_"
        start = r.date(f"{p}commenecement_date", f"{p}commencement_date")
        add_policy(category="ulip", policy_name=r.text(f"{p}name"),
                   commencement_year=start.year, commencement_date=start.value,
                   annual_premium=r.money(f"{p}premium"),
                   premium_payment_term=r.integer(f"{p}ppt", low=0, high=100),
                   policy_term=r.integer(f"{p}term", low=0, high=100),
                   maturity_value=r.money(f"{p}maturity_value"),
                   maturity_year=r.integer(f"{p}maturity_year", low=1900, high=2200),
                   linked_goal_label=r.text(f"{p}linked_goal_name"))
    if any(p["category"] == "ulip" for p in out.insurance_policies) and not r.flag("is_ulips"):
        r.warnings.append("ULIP: has details but is_ulips is not ticked; imported "
                          "(the current planner ignores this ULIP)")
    stated_lic = r.integer("no_lic_policies")
    lic_count = sum(1 for p in out.insurance_policies if p["category"] == "traditional")
    if stated_lic is not None and stated_lic != lic_count:
        r.warnings.append(f"no_lic_policies says {stated_lic} but {lic_count} LIC policy(ies) have details")

    # ── RSUs ─────────────────────────────────────────────────────────────────
    for n in sorted(set(r.slots(r"rsu_company_(\d+)")) | set(r.slots(r"rsu_(\d+)_.+"))):
        company = r.text(f"rsu_company_{n}")
        r.raw(f"rsu_duration_{n}")
        vestings, years = [], set()
        for m in sorted(set(r.slots(rf"rsu_{n}_(?:year|vesting|no_shares)_(\d+)"))):
            vest = {"vest_year": r.integer(f"rsu_{n}_year_{m}", low=1900, high=2200),
                    "vesting": r.number(f"rsu_{n}_vesting_{m}"),
                    "no_shares": r.integer(f"rsu_{n}_no_shares_{m}", low=0)}
            if not _any(vest["vesting"], vest["no_shares"]) and vest["vest_year"] is None:
                continue
            if vest["vest_year"] is None or vest["vest_year"] in years:
                r.warnings.append(f"RSU {n} tranche {m}: missing or repeated year; kept in extra")
                r.used -= {f"rsu_{n}_year_{m}", f"rsu_{n}_vesting_{m}", f"rsu_{n}_no_shares_{m}"}
                continue
            years.add(vest["vest_year"])
            vestings.append(vest)
        if not company:
            if vestings:
                r.warnings.append(f"RSU {n}: vesting details but no company name; kept in extra")
                r.used -= {k for k in fields if k.startswith(f"rsu_{n}_") or k == f"rsu_company_{n}"}
            continue
        ticker = r.text(f"rsu_ticker_{n}")
        out.rsu_grants.append({"row": {"owner": "self", "company_name": company,
                                       "ticker": ticker.upper() if ticker else None,
                                       "display_order": len(out.rsu_grants) + 1},
                               "vestings": vestings})

    # ── Whatever was not mapped goes to extra ────────────────────────────────
    extra = {}
    for key, value in fields.items():
        if key in r.used or key in DERIVED_FIELDS or any(p.fullmatch(key) for p in DERIVED_PATTERNS):
            continue
        if _blank(value) or value in (0, "0", [], False):
            continue
        extra[key] = value
    unmapped = sorted(set(extra) - {"vacation_recurring"})   # a form answer that lives in extra on purpose
    if unmapped:
        r.warnings.append("unmapped fields kept in clients.extra: " + ", ".join(unmapped))
    client["extra"] = extra
    out.warnings = r.warnings
    return out


# ── Sources ──────────────────────────────────────────────────────────────────

def read_csv(path: Path) -> list[tuple[str | None, dict]]:
    with path.open(encoding="utf-8-sig", newline="") as fh:
        return [(row.get("Record ID") or row.get("record_id") or None, row) for row in csv.DictReader(fh)]


def read_api(env: dict) -> list[tuple[str | None, dict]]:
    import requests

    base, table, token = env.get("AIRTABLE_BASE_ID"), env.get("AIRTABLE_TABLE") or "Table 1", env.get("AIRTABLE_TOKEN")
    if not (base and token):
        sys.exit("AIRTABLE_BASE_ID and AIRTABLE_TOKEN must be set (in .env or the environment).")
    url = f"https://api.airtable.com/v0/{base}/{table}"
    records, params = [], {"pageSize": 100}
    with requests.Session() as session:
        session.headers["Authorization"] = f"Bearer {token}"
        while True:
            resp = session.get(url, params=params, timeout=30)
            if resp.status_code == 429:
                sys.exit(f"Airtable refused the request (429): {resp.text[:300]}\n"
                         f"Use a CSV export instead: --csv PATH --slash-dates mdy|dmy")
            resp.raise_for_status()
            body = resp.json()
            records += [(rec["id"], rec.get("fields", {})) for rec in body.get("records", [])]
            if not body.get("offset"):
                return records
            params["offset"] = body["offset"]


# ── Loader ───────────────────────────────────────────────────────────────────

CLIENT_TABLES = ("insurance_policies", "loans", "financial_goals", "rsu_grants", "real_estate",
                 "fixed_income_holdings", "retirement_accounts", "market_holdings", "children",
                 "spouses", "client_cashflow")


def _insert(conn, table: str, row: dict, returning: str | None = None):
    from psycopg import sql
    from psycopg.rows import tuple_row
    from psycopg.types.json import Jsonb

    cols = [k for k in row if not k.startswith("_")]
    query = sql.SQL("INSERT INTO {} ({}) VALUES ({})").format(
        sql.Identifier(table), sql.SQL(", ").join(map(sql.Identifier, cols)),
        sql.SQL(", ").join(sql.Placeholder() * len(cols)))
    if returning:
        query += sql.SQL(" RETURNING {}").format(sql.Identifier(returning))
    with conn.cursor(row_factory=tuple_row) as cur:   # whatever row type the caller's connection uses
        cur.execute(query, [Jsonb(row[c]) if c == "extra" else row[c] for c in cols])
        return cur.fetchone()[0] if returning else None


def relationship_manager_id(conn, name: str):
    from psycopg.rows import tuple_row

    with conn.cursor(row_factory=tuple_row) as cur:
        rm = cur.execute("SELECT id FROM relationship_managers WHERE lower(full_name) = lower(%s)", (name,)).fetchone()
    return rm[0] if rm else _insert(conn, "relationship_managers", {"full_name": name}, "id")


def delete_client_details(conn, client_id) -> None:
    for table in CLIENT_TABLES:
        conn.execute(f"DELETE FROM {table} WHERE client_id = %s", (client_id,))


def store_pan(conn, client_id, t: Transformed, pan_key: str | None) -> None:
    if t.pan and pan_key:
        conn.execute(
            "UPDATE clients SET pan_ciphertext = pgp_sym_encrypt(%(pan)s, %(key)s), "
            "pan_hmac = hmac(%(pan)s, %(key)s, 'sha256'), pan_last4 = right(%(pan)s, 4) WHERE id = %(id)s",
            {"pan": t.pan, "key": pan_key, "id": client_id})
    elif t.pan:
        t.warnings.append("PAN: not stored because PAN_ENCRYPTION_KEY is not set")


def write_client_details(conn, client_id, t: Transformed) -> None:
    """Insert every detail row of one client (all tables except `clients`)."""
    _insert(conn, "client_cashflow", dict(t.cashflow, client_id=client_id))
    if t.spouse:
        _insert(conn, "spouses", dict(t.spouse, client_id=client_id))
    child_ids = {}
    for child in t.children:
        child_id = _insert(conn, "children", dict(child["row"], client_id=client_id), "id")
        child_ids[child["row"]["display_order"]] = child_id
        for row in child["education"]:
            _insert(conn, "child_education_plans", dict(row, child_id=child_id))
        for row in child["ssy"]:
            _insert(conn, "child_savings_schemes", dict(row, child_id=child_id))
    for table in ("market_holdings", "retirement_accounts", "fixed_income_holdings"):
        for row in getattr(t, table):
            _insert(conn, table, dict(row, client_id=client_id))
    property_ids = {row["_key"]: _insert(conn, "real_estate", dict(row, client_id=client_id), "id")
                    for row in t.real_estate}
    for row in t.loans:
        _insert(conn, "loans", dict(row, client_id=client_id, property_id=property_ids.get(row["_property_key"])))
    for grant in t.rsu_grants:
        grant_id = _insert(conn, "rsu_grants", dict(grant["row"], client_id=client_id), "id")
        for row in grant["vestings"]:
            _insert(conn, "rsu_vestings", dict(row, grant_id=grant_id))
    goal_ids = {}
    for row in t.financial_goals:
        goal_ids.setdefault(row["goal_name"].casefold(), _insert(
            conn, "financial_goals", dict(row, client_id=client_id, child_id=child_ids.get(row.get("_child_order"))),
            "id"))
    for row in t.insurance_policies:
        label = (row.get("linked_goal_label") or "").casefold()
        _insert(conn, "insurance_policies", dict(row, client_id=client_id, linked_goal_id=goal_ids.get(label)))


def load(conn, t: Transformed, replace: bool, pan_key: str | None) -> tuple[str, str]:
    """Write one client in one transaction. Returns (client_code, status)."""
    with conn.transaction():
        conn.execute("SELECT set_config('app.actor', 'airtable-import', true)")
        existing = conn.execute("SELECT id, client_code FROM clients WHERE airtable_record_id = %s",
                                (t.key,)).fetchone()
        if existing and not replace:
            return existing[1], "skipped (already imported; use --replace to refresh)"

        client = dict(t.client, airtable_record_id=t.key)
        if t.relationship_manager:
            client["relationship_manager_id"] = relationship_manager_id(conn, t.relationship_manager)

        if existing:
            client_id, status = existing[0], "replaced"
            delete_client_details(conn, client_id)
            from psycopg.types.json import Jsonb

            sets = ", ".join(f"{k} = %s" for k in client)
            conn.execute(f"UPDATE clients SET {sets} WHERE id = %s",
                         [Jsonb(v) if k == "extra" else v for k, v in client.items()] + [client_id])
        else:
            client_id, status = _insert(conn, "clients", client, "id"), "inserted"

        store_pan(conn, client_id, t, pan_key)
        write_client_details(conn, client_id, t)
        code = conn.execute("SELECT client_code FROM clients WHERE id = %s", (client_id,)).fetchone()[0]
        return code, status


# ── CLI ──────────────────────────────────────────────────────────────────────

def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--api", action="store_true", help="read from the Airtable API")
    source.add_argument("--csv", type=Path, help="read an Airtable CSV export")
    parser.add_argument("--slash-dates", choices=("mdy", "dmy"),
                        help="how to read dates like 4/5/2021 (required with --csv)")
    parser.add_argument("--database-url", help="Postgres URL (default: DATABASE_URL from env/.env)")
    parser.add_argument("--replace", action="store_true", help="refresh clients that were imported before")
    parser.add_argument("--dry-run", action="store_true", help="show what would be imported; no database")
    parser.add_argument("--report", type=Path, help="also write the report as JSON to this path")
    args = parser.parse_args(argv)
    if args.csv and not args.slash_dates:
        parser.error("--csv needs --slash-dates mdy or dmy (CSV exports write dates like 4/5/2021)")

    from dotenv import dotenv_values
    env = {**dotenv_values(REPO_ROOT / ".env"), **os.environ}

    records = read_csv(args.csv) if args.csv else read_api(env)
    transformed, seen_keys = [], set()
    for record_id, fields in records:
        t = transform(fields, record_id, args.slash_dates)
        if t.key in seen_keys:
            print(f"!! {t.client['full_name']}: duplicate key {t.key!r}; skipped", file=sys.stderr)
            continue
        seen_keys.add(t.key)
        transformed.append(t)

    conn = None
    if not args.dry_run:
        url = args.database_url or env.get("DATABASE_URL")
        if not url:
            parser.error("set DATABASE_URL in .env or pass --database-url (or use --dry-run)")
        import psycopg
        conn = psycopg.connect(url, autocommit=True)

    report = []
    try:
        for t in transformed:
            code, status = ("-", "dry run") if conn is None else load(conn, t, args.replace, env.get("PAN_ENCRYPTION_KEY"))
            counts = {k: v for k, v in t.row_counts().items() if v}
            name = " ".join(filter(None, (t.client["salutation"], t.client["full_name"])))
            print(f"\n{code:>10}  {name}  [{status}]")
            print("            " + (", ".join(f"{k}={v}" for k, v in counts.items()) or "no detail rows"))
            for w in t.warnings:
                print(f"            ! {w}")
            report.append({"client_code": code, "name": name, "key": t.key, "status": status,
                           "rows": counts, "warnings": t.warnings})
    finally:
        if conn is not None:
            conn.close()

    warned = sum(1 for r in report if r["warnings"])
    print(f"\n{len(report)} client(s) processed, {warned} with warnings.")
    if args.report:
        args.report.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
        print(f"Report written to {args.report}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

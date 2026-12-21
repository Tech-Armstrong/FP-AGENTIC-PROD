"""rewrite(): guarded LLM sentences replace template text key by key, with
per-key fallback (plan 0008). The agent is faked; no network."""

import copy
import time
from datetime import date

import pytest

from Financial_Planning.PPTX_Migration import adapter
from Financial_Planning.PPTX_Migration.commentary import agent, rewrite as rw

REVIEW = date(2026, 11, 14)

STATE = {
    "client_data": {
        "client_data": {"name": "Test", "client_age": 40, "retirement_age": 60},
        "investment_details": {
            "financial_summary": {"monthly_salary": 300000, "monthly_expenses_excl_emis": 110000},
            "mutual_funds": [],
        },
    },
    "liabilities": [
        {"type": "Home Loan", "emi_amount": 45000, "outstanding_balance": 4000000, "interest_rate": 0.085},
        {"type": "Car Loan", "emi_amount": 15000, "outstanding_balance": 500000, "interest_rate": 0.095},
    ],
    "optimal_loan_allocation": {"per_loan": [
        {"type": "Home Loan", "baseline_months": 180, "accelerated_months": 120,
         "baseline_close_date": "2041-11-01", "accelerated_close_date": "2036-11-01",
         "lump_sum_applied": 500000, "avg_monthly_extra_applied": 0, "interest_saved": 1800000},
        {"type": "Car Loan", "baseline_months": 36, "accelerated_months": 36,
         "baseline_close_date": "2029-11-01", "accelerated_close_date": "2029-11-01"},
    ]},
    "liquid_pool": 900000,
    "financial_overview": {"liquidity_ratio": 0.2},
}


@pytest.fixture
def values():
    return {**adapter._cashflow(STATE, REVIEW), "loan": adapter._loans(STATE, REVIEW)}


@pytest.fixture
def fake(monkeypatch):
    """Replace the agent call; the test sets fake.reply (dict) or fake.error / fake.sleep."""
    class Fake:
        reply, error, sleep, requests = {}, None, 0, None

        def __call__(self, requests):
            Fake.requests = requests
            if self.sleep:
                time.sleep(self.sleep)
            if self.error:
                raise self.error
            return self.reply
    f = Fake()
    monkeypatch.setattr(agent, "write_deck", f)
    return f


def run(values):
    return rw.rewrite(values, STATE, REVIEW)


def test_requests_cover_scalar_and_row_keys(values, fake):
    fake.reply = {}
    run(values)
    assert set(fake.requests) == {"cashflow-health", "loans"}
    assert fake.requests["cashflow-health"]["keys"] == ["cashflow_comment", "health_summary"]
    assert fake.requests["loans"]["keys"] == ["loan[0].comment", "loan[1].comment"]
    # the model sees each sentence once, under template, not inside the rows
    assert all("comment" not in r for r in fake.requests["loans"]["facts"]["rows"]["loan"]["items"])


def test_good_output_replaces_template(values, fake):
    income = values["gross_monthly_income_short"]
    fake.reply = {"cashflow_comment": f"Each month {income} comes in.",
                  "loan[1].comment": "There is no prepayment planned, so this loan runs to 2029 on its EMI."}
    new, report = run(values)
    assert new["cashflow_comment"] == f"Each month {income} comes in."
    assert new["loan"][1]["comment"].startswith("There is no prepayment")
    assert new["loan"][0]["comment"] == values["loan"][0]["comment"]  # row 0 untouched
    assert set(report["llm"]) == {"cashflow_comment", "loan[1].comment"}


def test_hallucinated_number_keeps_template(values, fake):
    fake.reply = {"cashflow_comment": "Each month ₹9.9 L comes in."}
    new, report = run(values)
    assert new["cashflow_comment"] == values["cashflow_comment"]
    assert report["fallback"]["cashflow_comment"].startswith("ungrounded")


def test_row_cannot_cite_another_rows_figures(values, fake):
    home_rate = values["loan"][0]["rate"]
    assert home_rate not in values["loan"][1]["comment"]
    fake.reply = {"loan[1].comment": f"At {home_rate} this loan runs to 2029."}
    new, report = run(values)
    assert new["loan"][1]["comment"] == values["loan"][1]["comment"]
    assert report["fallback"]["loan[1].comment"].startswith("ungrounded")


def test_missing_and_unrequested_keys(values, fake):
    fake.reply = {"made_up_token": "Hello."}
    new, report = run(values)
    assert new == values
    assert report["fallback"]["cashflow_comment"] == "missing from response"
    assert report["fallback"]["made_up_token"] == "unrequested"
    assert "made_up_token" not in new


def test_partial_response_is_retried_once_for_missing_sections(values, monkeypatch):
    income = values["gross_monthly_income_short"]
    calls = []

    def fake(requests):
        calls.append(sorted(requests))
        if len(calls) == 1:  # first answer covers only the loans
            return {"loan[1].comment": "There is no prepayment planned, so this loan runs to 2029 on its EMI."}
        return {"cashflow_comment": f"Each month {income} comes in.",
                "loan[1].comment": "a retry must not overwrite a first answer"}
    monkeypatch.setattr(agent, "write_deck", fake)
    new, report = run(values)
    assert calls == [["cashflow-health", "loans"], ["cashflow-health", "loans"]]
    assert report["retried"] == ["cashflow-health", "loans"]
    assert new["cashflow_comment"] == f"Each month {income} comes in."
    assert new["loan"][1]["comment"].startswith("There is no prepayment")  # first answer kept
    assert report["fallback"]["health_summary"] == "missing from response"


def test_complete_response_is_not_retried(values, monkeypatch):
    calls = []

    def fake(requests):
        calls.append(1)
        return {k: values[k] for k in ("cashflow_comment", "health_summary")} | {
            f"loan[{i}].comment": r["comment"] for i, r in enumerate(values["loan"])}
    monkeypatch.setattr(agent, "write_deck", fake)
    _, report = run(values)
    assert len(calls) == 1 and "retried" not in report


def test_agent_error_falls_back_everything(values, fake):
    fake.error = RuntimeError("boom")
    original = copy.deepcopy(values)
    new, report = run(values)
    assert new == original and values == original
    assert report["llm"] == []
    assert set(report["fallback"]) == {"cashflow_comment", "health_summary", "loan[0].comment", "loan[1].comment"}
    assert all(r == "agent error: RuntimeError: boom" for r in report["fallback"].values())


def test_timeout_falls_back_everything(values, fake, monkeypatch):
    monkeypatch.setenv("DECK_COMMENTARY_TIMEOUT", "0.1")
    fake.sleep = 0.5
    fake.reply = {"cashflow_comment": "too late"}
    new, report = run(values)
    assert new == values
    assert set(report["fallback"].values()) == {"timeout"}


def test_unavailable_agent_falls_back(values, monkeypatch):
    agent.get_agent.cache_clear()
    monkeypatch.delenv("AZURE_API_KEY", raising=False)
    monkeypatch.delenv("AZURE_API_BASE", raising=False)
    new, report = run(values)
    agent.get_agent.cache_clear()
    assert new == values
    assert set(report["fallback"].values()) == {"agent error: RuntimeError: AZURE_API_KEY / AZURE_API_BASE are not set"}


def test_no_commentary_tokens_means_no_call(fake):
    fake.error = AssertionError("should not be called")
    new, report = rw.rewrite({"loan": []}, STATE, REVIEW)
    assert report == {"mode": "llm", "llm": [], "fallback": {}}


def test_every_skill_file_exists_and_is_named_for_its_folder():
    skills = {p.parent.name: p.read_text(encoding="utf-8") for p in agent.SKILLS_DIR.glob("*/SKILL.md")}
    from Financial_Planning.PPTX_Migration.commentary.sections import SECTIONS
    assert {s.skill for s in SECTIONS} | {"house-style"} == set(skills)
    for name, text in skills.items():
        assert text.startswith("---\n") and f"\nname: {name}\n" in text and "\ndescription: " in text


def test_ai_cannot_reinterpret_calculated_retirement_and_payoff_statements(fake):
    state = {**STATE, "loan_closure_at_retirement": [{"loan_index": 0}],
             "retirement_annuity": {"desired_monthly_annuity": 50000,
                                    "achievable_monthly_annuity": 50000, "max_monthly_annuity": 60000}}
    values = {"loan": [{"comment": "The retirement payoff is short."}],
              "goals": [{"name": "Loan Closure: Home loan", "comment": "Unfunded."}],
              "retirement_summary_1": "Expenses determine the required corpus.",
              "retirement_summary_2": "The monthly income target is separate.",
              "annuity_comment": "Projected income covers the target."}
    new, report = rw.rewrite(values, state, REVIEW)
    assert new == values
    assert not fake.requests
    assert set(report["fallback"].values()) == {"calculated plan statement"}


def test_preserve_conditions_and_skip_empty_slides(fake, values, monkeypatch):
    from Financial_Planning.PPTX_Migration.commentary import sections
    monkeypatch.setattr(sections, "_section_output", lambda *args: {})
    sensitive = dict(freed_cashflow_comment="The projected corpus excludes optional increases.",
                     ladder_comment="The final SIP includes optional increases.",
                     protection_intro="Check the cover gap.", retirement_section_intro="Review the target.",
                     investment_allocation_comment="A gap remains.", cashflow_comment="Commitments exceed income.",
                     health_summary="A deficit remains.")
    values.update(sensitive, freed=[{"year": "2030"}], assets={}, allocation_comment="No assets.")
    fake.reply = dict.fromkeys(sensitive, "Everything is fully funded.")
    result, report = rw.rewrite(values, STATE, REVIEW)
    for key, text in sensitive.items():
        assert result[key] == text
        assert report["fallback"][key] == "calculated plan statement"
    assert "allocation_comment" not in report["fallback"]


def test_block_unsubstantiated_claims():
    from Financial_Planning.PPTX_Migration.commentary.guard import check

    for text in ("Maturity is tax-free.", "There is no market risk."):
        assert check(text, {}, "Projected growth.") is not None

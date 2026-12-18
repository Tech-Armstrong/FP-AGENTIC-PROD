"""guard.check: an LLM sentence may only cite figures the facts state (plan 0008)."""

import pytest

from Financial_Planning.PPTX_Migration.commentary import guard

FACTS = {
    "figures": {"gross_monthly_income_short": "₹3.2 L", "monthly_expenses": "₹1,10,000",
                "corpus_required": "₹1.47 Cr", "pf_value_at_retirement": "₹1.2 Crore", "savings_pct": "25%"},
    "rows": {"fd": {"count": 3, "items": [{"maturity": "Mar 2027"}]}},
    "template": {"x": "Of ₹3.2 L coming in each month, 25% goes to SIPs by 2041. Three deposits held."},
}
TEMPLATE = FACTS["template"]["x"]


def ok(text, template=TEMPLATE):
    return guard.check(text, FACTS, template)


def test_grounded_sentence_passes():
    assert ok("Each month ₹3.2 L comes in and 25% of it goes to SIPs, through to 2041.") is None


def test_money_formatting_variants_are_the_same_figure():
    assert ok("The corpus needed is ₹1.47Cr.") is None          # no space before the unit
    assert ok("The balance reaches ₹1.2 Cr by 2041.") is None   # Crore written as Cr
    assert ok("Expenses take ₹1,10,000 a month.") is None


def test_rounded_amount_is_ungrounded():
    assert ok("The corpus needed is about ₹1.5 Cr.").startswith("ungrounded")


def test_unit_swap_is_ungrounded():
    assert ok("Income is ₹3.2 Cr a month.").startswith("ungrounded")


def test_computed_total_is_ungrounded():
    # ₹3.2 L - ₹1,10,000 = ₹2,10,000: true, but the facts never state it.
    assert ok("That leaves ₹2,10,000 after expenses.").startswith("ungrounded")


def test_year_not_in_facts_is_ungrounded():
    assert ok("Savings continue to 2045.").startswith("ungrounded")


def test_percent_not_in_facts_is_ungrounded():
    assert ok("About 30% goes to SIPs.").startswith("ungrounded")


def test_count_word_allows_its_digit():
    assert ok("3 deposits are held.") is None
    assert ok("4 deposits are held.").startswith("ungrounded")


def test_too_long_fails():
    reason = guard.check("x" * 200, FACTS, "short template")
    assert reason.startswith("too long")


@pytest.mark.parametrize("mark", ["line\nbreak", "a [[token]]", "{{x}}", "**bold**", "# head", "`code`"])
def test_markup_fails(mark):
    assert ok(f"Income is ₹3.2 L. {mark}").startswith("markup")


@pytest.mark.parametrize("phrase", [p.strip() for p in guard.BANNED])
def test_banned_phrases_fail(phrase):
    assert ok(f"Returns are {phrase} at 25%.").startswith("banned phrase")


@pytest.mark.parametrize("word", ["ensure", "ensures", "ensuring", "Ensured"])
def test_every_form_of_ensure_fails(word):
    """The model wrote "ensuring no EMI extends into retirement" (plan 0013 live run)."""
    assert ok(f"Income is ₹3.2 L, {word} SIPs at 25%.").startswith("banned phrase")


def test_banned_phrase_allowed_when_template_uses_it():
    template = "60% can be taken as a lump sum at maturity; 40% must buy an annuity."
    facts = {"template": {"nps_comment": template}}
    assert guard.check("At maturity 60% may be taken as a lump sum, and 40% must buy an annuity.",
                       facts, template) is None
    assert guard.check("You should sell the annuity at 60%.", facts, template).startswith("banned phrase")


def test_empty_fails():
    assert ok("   ") == "empty"

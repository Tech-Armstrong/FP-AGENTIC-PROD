"""The cash-flow bar accounts for all of the income (plan 0015)."""

import sys
import zipfile
from datetime import date

import pytest
from lxml import etree

from Financial_Planning.PPTX_Migration import adapter
from Financial_Planning.PPTX_Migration.deck import PACKAGE
from Financial_Planning.PPTX_Migration.schema import PlanValues

BARS = {"expenses": "Shape 19", "loans": "Shape 21", "savings": "Shape 23", "free": "Shape 25"}


@pytest.fixture
def pg(monkeypatch):
    monkeypatch.syspath_prepend(str(PACKAGE))
    import pptx_graphics
    yield pptx_graphics
    sys.modules.pop("pptx_graphics", None)


def draw(pg, income, expenses, emi=0, sip=0, reserved=0):
    """Shares of the drawn bar, plus the slide's shapes and the adapter's values."""
    fs = {
        "client_data": {"client_data": {}, "investment_details": {
            "financial_summary": [{"monthly_salary": income, "monthly_expenses_excl_emis": expenses}],
            "mutual_funds": [{"sip_amount": sip}]}},
        "liabilities": [{"type": "Home Loan", "emi_amount": emi}] if emi else [],
        "optimal_loan_allocation": {"allocated_monthly_surplus": reserved},
    }
    values = adapter._cashflow(fs, date(2026, 12, 21))
    PlanValues(**values)  # every key is one the deck accepts
    with zipfile.ZipFile(PACKAGE / "financial_plan_template.pptx") as z:
        root = etree.fromstring(z.read("ppt/slides/slide3.xml"))
    pg.graphics(3, root, {}, values)
    shapes = pg.shapes(root)
    widths = {k: pg.get_xw(shapes[name])[1] for k, name in BARS.items()}
    total = sum(widths.values()) or 1
    return {k: w / total for k, w in widths.items()}, shapes, values


def text(shape):
    return "".join(t.text or "" for t in shape.iter("{*}t"))


def test_loan_client_segments_match_shares_of_income(pg):
    bar, shapes, _ = draw(pg, 350000, 124000, emi=84388, sip=141612)
    assert bar == pytest.approx({"expenses": .35, "loans": .24, "savings": .41, "free": 0}, abs=.005)
    assert text(shapes["Text 22"]) == "24%"
    assert text(shapes["Text 29"]) == "Loan EMIs"


def test_prepayment_reserve_is_not_drawn_as_surplus(pg):
    bar, shapes, values = draw(pg, 200000, 48500, emi=46242, sip=82032, reserved=21658)
    assert values["monthly_surplus"] == "₹1,568"
    assert values["emis_pct"] == "23%"
    assert bar["free"] == pytest.approx(.01, abs=.005)
    assert bar["loans"] == pytest.approx(.34, abs=.005)
    assert text(shapes["Text 29"]) == "Loan EMIs and prepayments"
    label_x, label_w = pg.get_xw(shapes["Text 29"])
    assert label_x + label_w <= pg.get_xw(shapes["Shape 30"])[0]
    x, w = pg.get_xw(shapes["Text 33"])
    assert x + w <= 19.0


def test_overspending_shares_the_bar_and_keeps_true_labels(pg):
    bar, shapes, _ = draw(pg, 220000, 181083, emi=46000)
    assert bar == pytest.approx({"expenses": 82 / 103, "loans": 21 / 103, "savings": 0, "free": 0}, abs=.005)
    assert (text(shapes["Text 20"]), text(shapes["Text 22"])) == ("82%", "21%")


def test_no_loans_drops_the_legend_entry(pg):
    bar, shapes, _ = draw(pg, 260000, 145667, sip=111229)
    assert bar["loans"] == 0
    assert "Text 29" not in shapes
    assert pg.get_xw(shapes["Shape 30"])[0] < 3.5


def test_no_income_draws_an_empty_bar(pg):
    bar, shapes, values = draw(pg, 0, 40000, emi=20000)
    assert values["prepayment_pct"] == adapter.DASH
    assert bar["expenses"] == bar["loans"] == bar["savings"] == 0

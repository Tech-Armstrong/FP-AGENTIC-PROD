"""Airtable intake must work even in bases with no goal selector."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from financial_goals import read_financial_goals


def test_complete_fields_without_selector():
    goals, warnings = read_financial_goals(dict(
        capital_required_car="15,00,000", target_year_car="2030",
        capital_required_other_goal=1500000, target_year_other_goal=2026,
        other_goal_name="Brother/Sister's Marriage", current_annual_vaction_expenses=370000,
        capital_required_for_home_purchase=5000000, target_year_home_purchase=2033,
        capital_required_real_estate=1000000, target_year_real_estate=2032,
    ), 2026)
    assert not warnings
    assert [(g["goal_name"], g["target_year"]) for g in goals] == [
        ("Home Purchase - Residential", 2033), ("Real Estate", 2032), ("Car", 2030),
        ("Brother/Sister's Marriage", 2026)]
    assert goals[2]["capital_required_today"] == 1500000


@pytest.mark.parametrize("spelling", ["vacation", "vaccation"])
def test_legacy_selection_and_vacation(spelling):
    data = {"other_financial_goals": ["Vacation", "Vaccation"],
            "capital_required_" + spelling: 250000, "target_year_" + spelling: 2029}
    goals, warnings = read_financial_goals(data, 2026)
    assert not warnings
    assert [g["goal_name"] for g in goals] == ["Vacation"]


def test_inconsistent_selection_and_deduplication():
    goals, warnings = read_financial_goals(dict(
        other_financial_goals="Real Estate", capital_required_car=500000, target_year_car=2028,
        other_goal_name=" car ", target_year_other_goal=2028, capital_required_other_goal=500000,
        other_goal_name_2="Post-Retirement Travels", capital_required_other_goal_2=200000,
        target_year_other_goal_2=2041), 2026)
    assert [g["goal_name"] for g in goals] == ["Car", "Post-Retirement Travels"]
    assert any("Duplicate" in w for w in warnings)
    assert any("not selected" in w for w in warnings)
    assert any("real estate" in w for w in warnings)


@pytest.mark.parametrize("amount,year", [(1000, None), (None, 2030), (-1, 2030),
                                         (100, 2025), ("NaN", 2028), (10, 2029.5)])
def test_invalid_entries_have_a_warning(amount, year):
    goals, warnings = read_financial_goals(
        dict(capital_required_car=amount, target_year_car=year), 2026)
    assert not goals and "Car" in warnings[0]


def test_marriage_goal_is_named_after_the_child_and_needs_no_selection():
    goals, warnings = read_financial_goals({
        "other_financial_goals": ["Car"], "capital_required_car": 100, "target_year_car": 2030,
        "child_2_name": "Asha Rao", "child_2_marriage_target_amount": 2500000, "child_2_marriage_target_year": 2045,
    }, current_year=2026)
    assert goals[1] == {"goal_name": "Asha Rao Marriage", "capital_required_today": 2500000.0,
                        "target_year": 2045, "child_slot": 2}
    assert warnings == []

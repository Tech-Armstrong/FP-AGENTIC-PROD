"""Other-goal slides: sources are padded to the stencil's row count (plan 0009).

A goal with more than two sources lands on the wide stencil, which draws four
rows; with exactly three, the fourth must be blank, not missing, or strict
rendering fails with "goal4_src4_* have no value".
"""

from datetime import date

import pytest

from Financial_Planning.PPTX_Migration import adapter

REVIEW = date(2026, 11, 14)

# One of each kind, so _source_groups yields one row per entry.
SOURCES = [
    {"type": "sip_from_surplus", "monthly": 5000, "fv_contribution": 300000, "from_year": 2026,
     "to_year": 2030, "rate": "12%"},
    {"type": "lumpsum_from_liquid", "principal_used_today": 200000, "fv_contribution": 310000,
     "rate": "12%", "to_year": 2030},
    {"type": "freed_sip", "monthly": 8000, "fv_contribution": 150000, "from_year": 2028},
    {"type": "esop_funds", "amount_used": 100000, "source": "Vested ESOPs"},
]


def goal_rows(n):
    state = {
        "client_data": {"client_data": {}, "financial_goals": []},
        "optimal_goal_allocation": {"goals": [{
            "goal_name": "Vacation", "target_year": 2030, "target_corpus": 1500000,
            "corpus_gap": 0, "funded_from": SOURCES[:n]}]},
    }
    return adapter._misc_goals(state, REVIEW)["goals"][0]["sources"]


@pytest.mark.parametrize("n, rows", [(1, 2), (2, 2), (3, 4), (4, 4)])
def test_sources_fill_the_stencil(n, rows):
    sources = goal_rows(n)
    assert len(sources) == rows
    assert all(s["label"] for s in sources[:n])                                  # real rows kept
    assert all(s == {"label": "", "terms": "", "value": ""} for s in sources[n:])  # padding blank


@pytest.fixture
def populate():
    import importlib.util
    from pathlib import Path

    pkg = Path(adapter.__file__).resolve().parents[2] / "FP-PPT-AI-NEW" / "placeholder_template_package"
    spec = importlib.util.spec_from_file_location("populate_pptx", pkg / "populate_pptx.py")
    populate = importlib.util.module_from_spec(spec)
    import sys
    sys.path.insert(0, str(pkg))
    try:
        spec.loader.exec_module(populate)
    finally:
        sys.path.remove(str(pkg))
    return populate


def test_empty_sip_and_freed_tables_are_omitted(populate):
    pages = populate.plan_slides(15, {"sip": [], "freed": []}, {}, {}, {})
    assert {13, 14}.issubset(p["src"] for p in pages if p["dropped"])
    pages = populate.plan_slides(15, {"sip": [{}], "freed": [{}]}, {}, {}, {})
    assert not any(p["dropped"] for p in pages if p["src"] in (13, 14))


def test_three_sources_render_on_wide_stencil_without_missing_tokens(populate):
    """The exact failure: three sources -> goal4 prefix -> src4 must exist."""
    tokens = populate.goal_tokens("goal4", {"name": "Vacation", "sources": goal_rows(3)})
    for f in ("label", "terms", "value"):
        assert f"goal4_src4_{f}" in tokens

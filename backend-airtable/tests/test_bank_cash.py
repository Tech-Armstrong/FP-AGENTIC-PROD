"""Cash is a balance, while the other two inputs describe uses of it."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from main import airtable_record_to_client_data
from Financial_Planning.Nodes.basic_calculations_nodes import (
    asset_basket_classification, calculate_liquid_asset_value,
)


def mapped(**fields):
    payload = airtable_record_to_client_data(fields)
    return payload["investment_details"]["financial_summary"][0], {"client_data": payload}


@pytest.mark.parametrize("fields,total,pool,warning", [
    ({}, 0, 0, True),
    ({"cash_at_bank": 0}, 0, 0, False),
    ({"cash_at_bank": 7000000}, 7000000, 0, True),
    ({"lumpsum_kept_aside": 7000000}, 7000000, 7000000, True),
    ({"cash_at_bank": "70,00,000", "lumpsum_kept_aside": 5600000,
      "emergency_fund": 1400000}, 7000000, 5600000, False),
    ({"cash_at_bank": 7000000, "emergency_fund": 7000000}, 7000000, 0, False),
])
def test_bank_holdings(fields, total, pool, warning):
    summary, state = mapped(**fields)
    assert summary["bank_cash"]["total"] == total
    assert bool(summary["bank_cash"]["warnings"]) == warning
    assert not summary["bank_cash"]["errors"]
    state.update(asset_basket_classification(state))
    assert calculate_liquid_asset_value(state)["liquid_pool"] == pool
    assert sum(a["cash_at_bank"]["current_value"] for a in state["liquid_assets"]
               if "cash_at_bank" in a) == total


@pytest.mark.parametrize("balance,invest,reserve", [
    (0, 1, 0), (100, 101, 0), (100, 80, 21), (100, 0, 101), (100, -1, 0),
])
def test_invalid_cash_is_blocked(balance, invest, reserve):
    summary, state = mapped(cash_at_bank=balance, lumpsum_kept_aside=invest, emergency_fund=reserve)
    assert summary["bank_cash"]["errors"]
    with pytest.raises(ValueError):
        asset_basket_classification(state)


def test_schema_migration_is_additive_and_idempotent():
    from unittest.mock import Mock
    from add_cash_field import ensure_field

    api = Mock()
    fields = []
    api.get.return_value.json.return_value = {
        "tables": [{"id": "tblTest", "name": "Clients", "fields": fields}]}
    api.post.return_value.json.return_value = {"name": "cash_at_bank"}
    ensure_field(api, "appTest", "Clients")
    api.post.assert_not_called()
    ensure_field(api, "appTest", "Clients", apply=True)
    assert api.post.call_args.kwargs["json"]["name"] == "cash_at_bank"
    fields.append({"name": "cash_at_bank", "type": "number"})
    ensure_field(api, "appTest", "Clients", apply=True)
    api.post.assert_called_once()

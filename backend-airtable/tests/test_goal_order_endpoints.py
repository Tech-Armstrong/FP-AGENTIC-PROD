"""Plan 0012: Make plan pauses for the advisor's goal order; resume and cancel endpoints."""

from __future__ import annotations

import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

BACKEND_AIRTABLE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_AIRTABLE))


def _airtable_ok():
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {"fields": {"Name": "Test Client", "current_monthly_expsenses": 45000}}
    return resp


@patch("main.http_requests.get")
def test_missing_expenses_returns_actionable_validation(mock_get):
    import main
    mock_get.return_value = _airtable_ok()
    mock_get.return_value.json.return_value["fields"].pop("current_monthly_expsenses")
    with patch("main.run_financial_plan_for_client") as run:
        response = TestClient(main.app).post("/financial-plan/run", json={"record_id": "rec1"})
        assert response.status_code == 422
        assert "expenses" in response.json()["detail"]
        run.assert_not_called()


PAUSED = {"ok": True, "status": "awaiting_goal_order", "thread_id": "t1",
          "goals": [{"goal_key": "g0", "goal_name": "Car"}, {"goal_key": "g1", "goal_name": "Retirement"}]}


@patch("main.start_financial_plan_for_client", return_value=PAUSED)
@patch("main.run_financial_plan_for_client")
@patch("main.http_requests.get")
def test_run_pauses_only_when_interactive(mock_get, mock_run, mock_start):
    import main  # noqa: WPS433

    mock_get.return_value = _airtable_ok()
    mock_run.return_value = {"ok": True, "summary": {}}
    client = TestClient(main.app)

    r = client.post("/financial-plan/run", json={"record_id": "rec1", "interactive_goal_order": True})
    assert r.status_code == 200 and r.json()["status"] == "awaiting_goal_order"
    mock_start.assert_called_once()
    mock_run.assert_not_called()

    r = client.post("/financial-plan/run", json={"record_id": "rec1"})   # old callers: no pause
    assert r.status_code == 200
    mock_run.assert_called_once()


@patch("main.resume_financial_plan")
def test_resume_maps_errors_to_404_and_400(mock_resume):
    import main  # noqa: WPS433
    from financial_plan_runner import PlanSessionNotFound

    client = TestClient(main.app)
    mock_resume.return_value = {"ok": True, "status": "complete", "summary": {}}
    r = client.post("/financial-plan/resume", json={"thread_id": "t1", "goal_order": ["g1", "g0"]})
    assert r.status_code == 200 and r.json()["status"] == "complete"
    mock_resume.assert_called_with("t1", ["g1", "g0"])

    mock_resume.side_effect = PlanSessionNotFound("t1")
    r = client.post("/financial-plan/resume", json={"thread_id": "t1", "goal_order": ["g0", "g1"]})
    assert r.status_code == 404 and "Make plan again" in r.json()["detail"]

    mock_resume.side_effect = ValueError("goal_order must list every goal exactly once")
    r = client.post("/financial-plan/resume", json={"thread_id": "t1", "goal_order": ["g0"]})
    assert r.status_code == 400 and "exactly once" in r.json()["detail"]


@patch("main.cancel_financial_plan")
def test_cancel(mock_cancel):
    import main  # noqa: WPS433

    r = TestClient(main.app).post("/financial-plan/cancel", json={"thread_id": "t1"})
    assert r.status_code == 200 and r.json() == {"ok": True}
    mock_cancel.assert_called_once_with("t1")

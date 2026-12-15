"""End-to-end API checks. Run from the repository root: pytest backend/tests"""
import os
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'test.db'}")
    # Reload so database.py picks up the test database.
    for name in ["Main", "database", "models", "auth", "schemas", "seed"]:
        sys.modules.pop(name, None)
    from fastapi.testclient import TestClient
    from Main import app

    with TestClient(app) as test_client:
        yield test_client


def login(client, email="demo@student.edu", password="demo1234"):
    response = client.post("/api/login", data={"username": email, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


NEW = {"course": "CPE 595", "title": "Final report", "type": "Project",
       "difficulty": "Hard", "due_date": "2030-01-20"}


def test_frontend_and_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    assert "Student Planner" in client.get("/").text


def test_demo_user_has_sample_data_and_schedule(client):
    headers = login(client)
    planner = client.post("/api/schedule/generate", params={"start": "2026-12-10T09:00"}, headers=headers).json()
    assert len(planner["assignments"]) == 9 and len(planner["commitments"]) == 4
    assert all(a["ai_prediction_hrs"] and a["personalized_hrs"] for a in planner["assignments"])
    assert planner["personalization"]["completed_count"] == 4
    assert planner["study_blocks"]


def test_create_assignment_gets_ai_estimate(client):
    headers = login(client)
    created = client.post("/api/assignments", json=NEW, headers=headers).json()
    assert created["ai_prediction_hrs"] > 0


@pytest.mark.parametrize("change", [{"title": "   "}, {"due_date": "2026-02-30"},
                                    {"actual_hrs": -1}, {"type": "Essay"}])
def test_bad_input_is_rejected(client, change):
    headers = login(client)
    assert client.post("/api/assignments", json={**NEW, **change}, headers=headers).status_code == 422


def test_users_cannot_touch_each_others_data(client):
    client.post("/api/register", json={"email": "other@x.edu", "password": "secret1"})
    other = login(client, "other@x.edu", "secret1")
    demo_ids = [a["id"] for a in client.get("/api/assignments", headers=login(client)).json()]
    assert client.delete(f"/api/assignments/{demo_ids[0]}", headers=other).status_code == 404
    assert client.get("/api/planner").status_code == 401


def test_done_assignments_get_no_study_blocks(client):
    headers = login(client)
    planner = client.post("/api/schedule/generate", headers=headers).json()
    done = {a["id"] for a in planner["assignments"] if a["status"] == "Done"}
    assert done and not any(b["assignment_id"] in done for b in planner["study_blocks"])


def test_finishing_faster_than_predicted_lowers_other_estimates(client):
    client.post("/api/register", json={"email": "fast@x.edu", "password": "secret1"})
    headers = login(client, "fast@x.edu", "secret1")
    quick = client.post("/api/assignments", json={**NEW, "title": "Quick one"}, headers=headers).json()
    other = client.post("/api/assignments", json=NEW, headers=headers).json()
    assert other["personalized_hrs"] == other["ai_prediction_hrs"]
    before = client.get("/api/planner", headers=headers).json()["personalization"]
    assert before == {"factor": 1.0, "completed_count": 0, "k": 1.0}

    # Logged hours count only once the assignment is done.
    logged = {**NEW, "title": "Quick one", "actual_hrs": quick["ai_prediction_hrs"] / 3}
    url = f"/api/assignments/{quick['id']}"
    client.put(url, json={**logged, "status": "In Progress"}, headers=headers)
    assert client.get("/api/planner", headers=headers).json()["personalization"] == before

    updated = client.put(url, json={**logged, "status": "Done"}, headers=headers).json()
    assert updated["personalized_hrs"] < updated["ai_prediction_hrs"]
    listed = client.get("/api/assignments", headers=headers).json()
    planner = client.get("/api/planner", headers=headers).json()
    generated = client.post("/api/schedule/generate", headers=headers).json()
    for assignments in (listed, planner["assignments"], generated["assignments"]):
        after = next(a for a in assignments if a["id"] == other["id"])
        assert after["personalized_hrs"] < other["personalized_hrs"]
        assert after["ai_prediction_hrs"] == other["ai_prediction_hrs"]  # base is untouched
    assert planner["personalization"]["factor"] < 1
    assert planner["personalization"]["completed_count"] == 1


def test_schedule_uses_personalized_hours(client):
    client.post("/api/register", json={"email": "fast@x.edu", "password": "secret1"})
    headers = login(client, "fast@x.edu", "secret1")
    todo = {**NEW, "type": "Lab", "due_date": "2030-01-20"}
    base = client.post("/api/assignments", json=todo, headers=headers).json()["ai_prediction_hrs"]
    client.post("/api/assignments", headers=headers,
                json={**todo, "title": "Past lab", "status": "Done", "actual_hrs": base / 3})
    planner = client.post("/api/schedule/generate", params={"start": "2030-01-01T09:00"}, headers=headers).json()
    expected = next(a for a in planner["assignments"] if a["status"] != "Done")["personalized_hrs"]

    def clock(value):
        return int(value[:2]) + int(value[3:5]) / 60

    planned = sum(clock(b["end_time"]) - clock(b["start_time"]) for b in planner["study_blocks"])
    assert expected < base
    assert expected <= planned <= expected + 0.25  # a short remainder rounds up to a 0.5h block


def test_overdue_assignment_is_reported_as_overdue(client):
    headers = login(client)
    late = client.post("/api/assignments", json={**NEW, "due_date": "2020-01-20"}, headers=headers).json()
    planner = client.post("/api/schedule/generate", headers=headers).json()
    reasons = {r["assignment_id"]: r["reason"] for r in planner["at_risk"]}
    assert reasons[late["id"]] == "overdue"

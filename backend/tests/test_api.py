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
    assert len(planner["assignments"]) == 6 and len(planner["commitments"]) == 4
    assert all(a["ai_prediction_hrs"] for a in planner["assignments"])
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

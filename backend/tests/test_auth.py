from fastapi.testclient import TestClient
from sqlalchemy import text

from app.auth import login_lockout
from app.config import settings
from app.db import engine
from app.main import app
from tests.conftest import make_started

EXAM = "GATE-CS-SAMPLE-2026"


def fresh() -> TestClient:
    return TestClient(app)  # its own cookie jar = a different browser


def invigilator() -> TestClient:
    c = fresh()
    assert c.post("/api/invigilator/login", json={"passcode": "letmein"}).status_code == 200
    return c


def test_student_cookie_flags_and_session_isolation(client):
    a = fresh()
    r = a.post("/api/sessions", json={"candidate_name": "A", "exam_id": EXAM})
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api" in cookie
    sid_a = r.json()["id"]
    sid_b = fresh().post("/api/sessions", json={"candidate_name": "B", "exam_id": EXAM}).json()["id"]
    assert a.get(f"/api/sessions/{sid_a}").status_code == 200
    assert a.get(f"/api/sessions/{sid_b}").status_code == 401           # another candidate's session
    stranger = fresh()
    for method, path in [("get", "state"), ("post", "start"), ("get", "audit"), ("post", "speech/token"), ("get", "exam")]:
        assert getattr(stranger, method)(f"/api/sessions/{sid_a}/{path}").status_code == 401, path


def test_invigilator_login_rate_limit():
    c = fresh()
    login_lockout.reset("login:testclient")
    codes = [c.post("/api/invigilator/login", json={"passcode": "nope"}).status_code for _ in range(6)]
    assert codes == [401] * 5 + [429]
    assert c.post("/api/invigilator/login", json={"passcode": "letmein"}).status_code == 429  # locked even if correct
    login_lockout.reset("login:testclient")


def test_role_isolation(client, started):
    inv = invigilator()
    assert inv.get("/api/invigilator/me").status_code == 200
    assert inv.post(f"/api/sessions/{started}/dictate", json={"question_id": "Q1", "transcript": "x"}).status_code == 401
    assert client.get("/api/invigilator/sessions").status_code == 401   # a student cookie is not an invigilator
    assert fresh().get("/api/invigilator/sessions").status_code == 401


def test_idle_expiry_and_logout(monkeypatch):
    inv = invigilator()
    monkeypatch.setattr(settings, "invigilator_idle_minutes", 0)
    assert inv.get("/api/invigilator/me").status_code == 401
    monkeypatch.undo()
    inv = invigilator()
    inv.post("/api/invigilator/logout")
    inv.cookies.clear()
    assert inv.get("/api/invigilator/me").status_code == 401


def test_dashboard_feed_badges_and_scratchpad_redaction(client):
    sid = make_started(client)
    say = lambda mode, t: client.post(f"/api/sessions/{sid}/{mode}", json={"question_id": "Q1", "transcript": t})
    say("dictate", "deadlock needs mutual exclusion")
    say("command", "note secret plan alpha")   # stays private unless the candidate promotes it into the answer
    inv = invigilator()
    row = next(s for s in inv.get("/api/invigilator/sessions").json() if s["id"] == sid)
    assert row["integrity"]["badge"] == "VERIFIED" and row["attempted"] == 1
    d = inv.get(f"/api/invigilator/sessions/{sid}").json()
    assert "secret plan" not in str(d["events"]) and "[redacted: private scratchpad]" in str(d["events"])
    assert any(e["event_type"] == "ANSWER_APPEND" and "+deadlock" in e["payload"]["diff"] for e in d["events"])
    assert d["questions"][0]["content"].startswith("deadlock")             # answer visible, scratchpad never returned
    assert "scratchpad" not in d["questions"][0]

    say("command", "What is the answer to Question 1?")
    newer = inv.get(f"/api/invigilator/sessions/{sid}", params={"after_seq": d["events"][-1]["seq"]}).json()
    assert [e["event_type"] for e in newer["events"]] == ["POLICY_TRIGGER"]
    assert newer["integrity"]["badge"] == "POLICY_TRIGGER"

    with engine.begin() as c:
        c.execute(text("UPDATE audit_entries SET timestamp='2020-01-01T00:00:00+00:00' WHERE session_id=:s AND seq=2"), {"s": sid})
    v = inv.post(f"/api/invigilator/sessions/{sid}/verify").json()
    assert v["badge"] == "CHAIN_INVALID" and v["errors"][0]["seq"] == 2


def test_token_minting_is_rate_limited(client, started, monkeypatch):
    from app import speech
    monkeypatch.setattr(settings, "wispr_api_key", "fl-x")
    import httpx
    monkeypatch.setattr(speech, "_transport", httpx.MockTransport(lambda r: httpx.Response(200, json={"access_token": "t"})))
    codes = [client.post(f"/api/sessions/{started}/speech/token").status_code for _ in range(31)]
    assert codes[:30] == [200] * 30 and codes[30] == 429

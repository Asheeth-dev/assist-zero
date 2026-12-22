from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text

from app import executor
from app.auth import login_lockout
from app.config import settings
from app.db import SessionLocal, engine
from app.main import app
from app.models import ExamSession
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


def test_lockout_counts_each_client_behind_a_trusted_proxy(monkeypatch):
    """Behind a proxy every request arrives from the proxy's address, so one candidate's typos locked everyone out."""
    monkeypatch.setattr(settings, "trusted_proxy_hops", 1)
    login_lockout.fails.clear()
    a = fresh()
    sid = a.post("/api/sessions", json={"candidate_name": "Typo", "exam_id": EXAM}).json()["id"]
    bad = {"terms": [{"term": "heap", "source": "syllabus"}], "invigilator_passcode": "wrong"}
    codes = [a.post(f"/api/sessions/{sid}/dictionary/freeze", json=bad, headers={"X-Forwarded-For": "203.0.113.7"}).status_code
             for _ in range(6)]
    assert codes == [403] * 5 + [429]
    b = fresh()  # another laptop behind the same proxy, with the right passcode
    assert b.post("/api/invigilator/login", json={"passcode": "letmein"}, headers={"X-Forwarded-For": "203.0.113.9"}).status_code == 200
    # Only the proxy's own hop counts: a client cannot dodge its lockout by sending its own X-Forwarded-For.
    assert a.post(f"/api/sessions/{sid}/dictionary/freeze", json=bad,
                  headers={"X-Forwarded-For": "198.51.100.1, 203.0.113.7"}).status_code == 429
    login_lockout.fails.clear()


def test_dashboard_polls_check_only_new_entries_and_verify_rechecks_all(client, monkeypatch):
    """Each 5-second poll re-verified every chain from the start; with long exams one poll took longer than 5 s."""
    from app import ledger

    sid = make_started(client)
    inv = invigilator()
    checked = []
    real = ledger.verify
    monkeypatch.setattr(ledger, "verify", lambda s, rows, *a, **k: (checked.append(len(rows)), real(s, rows, *a, **k))[1])
    poll = lambda: inv.get(f"/api/invigilator/sessions/{sid}").json()["integrity"]

    assert poll()["badge"] == "VERIFIED" and checked == [2]  # dictionary frozen + exam started
    assert poll()["badge"] == "VERIFIED" and checked[-1] == 0  # nothing new: nothing re-verified
    client.post(f"/api/sessions/{sid}/dictate", json={"question_id": "Q1", "transcript": "new words"})
    assert poll()["badge"] == "VERIFIED" and checked[-1] == 1

    with engine.begin() as conn:  # tamper with an entry the polls already checked
        conn.execute(text("UPDATE audit_entries SET timestamp='2020-01-01T00:00:00+00:00' WHERE session_id=:s AND seq=1"), {"s": sid})
    v = inv.post(f"/api/invigilator/sessions/{sid}/verify").json()  # the explicit check always starts from the beginning
    assert v["badge"] == "CHAIN_INVALID" and checked[-1] == 3
    assert poll()["badge"] == "CHAIN_INVALID"  # and the polls stop trusting the earlier result


def test_invigilator_can_submit_an_exam_whose_time_is_over(client):  # client starts the app, which creates the tables
    """Only the candidate's browser holds their cookie; if it dies, the invigilator must still be able to finalise."""
    student, inv = fresh(), invigilator()
    sid = make_started(student)
    student.put(f"/api/sessions/{sid}/answers/Q1", json={"content": "saved before the laptop died"})
    assert inv.post(f"/api/invigilator/sessions/{sid}/submit").status_code == 409  # the candidate still has time
    with SessionLocal() as db:
        db.get(ExamSession, sid).ends_at = executor.now() - timedelta(seconds=1)
        db.commit()
    assert student.post(f"/api/invigilator/sessions/{sid}/submit").status_code == 401  # a student cookie is not enough
    r = inv.post(f"/api/invigilator/sessions/{sid}/submit")
    assert r.status_code == 200 and r.json()["status"] == "submitted"
    assert inv.post(f"/api/invigilator/sessions/{sid}/verify").json()["finalised"]
    last = inv.get(f"/api/invigilator/sessions/{sid}").json()["events"][-1]
    assert last["event_type"] == "SUBMITTED" and last["payload"]["submitted_by"] == "invigilator"
    for kind in ("answer-script", "audit-certificate"):
        pdf = inv.get(f"/api/invigilator/sessions/{sid}/documents/{kind}.pdf")
        assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF"), kind

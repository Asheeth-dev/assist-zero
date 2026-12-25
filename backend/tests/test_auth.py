from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text

from app import executor
from app.auth import approval_lockout, login_lockout
from app.config import settings
from app.db import SessionLocal, engine
from app.main import app
from app.models import ExamSession
from app.security import hash_passcode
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


def test_idle_expiry_and_logout(client, monkeypatch):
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


def test_lockout_counts_each_client_behind_a_trusted_proxy(client, monkeypatch):
    """Behind a proxy every request arrives from the proxy's address, so one candidate's typos locked everyone out."""
    monkeypatch.setattr(settings, "trusted_proxy_hops", 1)
    approval_lockout.fails.clear()
    a = fresh()
    sid = a.post("/api/sessions", json={"candidate_name": "Typo", "exam_id": EXAM}).json()["id"]
    bad = {"terms": [{"term": "heap", "source": "syllabus"}], "invigilator_passcode": "wrong"}
    codes = [a.post(f"/api/sessions/{sid}/dictionary/freeze", json=bad, headers={"X-Forwarded-For": "203.0.113.7"}).status_code
             for _ in range(6)]
    assert codes == [403] * 5 + [429]
    b = fresh()  # another laptop behind the same proxy, with the right passcode
    bsid = b.post("/api/sessions", json={"candidate_name": "Next", "exam_id": EXAM}).json()["id"]
    assert b.post(f"/api/sessions/{bsid}/dictionary/freeze", json=bad | {"invigilator_passcode": "approve"},
                  headers={"X-Forwarded-For": "203.0.113.9"}).status_code == 200
    # Only the proxy's own hop counts: a client cannot dodge its lockout by sending its own X-Forwarded-For.
    assert a.post(f"/api/sessions/{sid}/dictionary/freeze", json=bad,
                  headers={"X-Forwarded-For": "198.51.100.1, 203.0.113.7"}).status_code == 429
    approval_lockout.fails.clear()


def freeze(c: TestClient, passcode: str) -> int:
    sid = c.post("/api/sessions", json={"candidate_name": "X", "exam_id": EXAM}).json()["id"]
    return c.post(f"/api/sessions/{sid}/dictionary/freeze",
                  json={"terms": [{"term": "heap", "source": "syllabus"}], "invigilator_passcode": passcode}).status_code


def test_the_passcode_typed_on_a_candidates_screen_does_not_open_the_dashboard(client):
    """Regression: one passcode did both, and the candidate's browser can read whatever is typed into it."""
    assert freeze(client, "approve") == 200
    assert client.post("/api/invigilator/login", json={"passcode": "approve"}).status_code == 401
    assert freeze(client, "letmein") == 403  # and the dashboard passcode is never needed on that screen
    login_lockout.fails.clear()
    approval_lockout.fails.clear()


def test_one_word_used_for_both_passcodes_does_not_open_the_dashboard(client, monkeypatch):
    """Regression: every hash has its own salt, so the startup check cannot see that two hashes hold the same word."""
    from app import invigilator as dashboard
    monkeypatch.setattr(dashboard, "passcode_hash", lambda kind: hash_passcode("same word"))
    r = client.post("/api/invigilator/login", json={"passcode": "same word"})
    assert r.status_code == 403 and not r.cookies
    assert "new INVIGILATOR_PASSCODE_HASH" in r.json()["detail"]  # not the approval one: candidates may know the old word


def test_a_right_approval_does_not_clear_wrong_dashboard_guesses(client):
    """A candidate who has seen the approval passcode could otherwise use it to guess the dashboard one for ever."""
    login_lockout.fails.clear()
    guess = lambda: client.post("/api/invigilator/login", json={"passcode": "nope"}).status_code  # noqa: E731
    assert [guess() for _ in range(4)] == [401] * 4
    assert freeze(client, "approve") == 200
    assert [guess(), guess()] == [401, 429]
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


def test_invigilator_can_submit_an_exam_whose_time_is_over(client):
    """Only the candidate's browser holds their cookie; if it dies, the invigilator must still be able to finalise."""
    student, inv = fresh(), invigilator()
    sid = make_started(student)
    student.put(f"/api/sessions/{sid}/answers/Q1", json={"content": "saved before the laptop died"})
    assert inv.post(f"/api/invigilator/sessions/{sid}/submit").status_code == 409  # the candidate still has time

    def ended(seconds_ago: float):
        with SessionLocal() as db:
            db.get(ExamSession, sid).ends_at = executor.now() - timedelta(seconds=seconds_ago)
            db.commit()

    ended(1)
    assert inv.post(f"/api/invigilator/sessions/{sid}/submit").status_code == 409  # their last words may still be arriving
    ended(5)
    assert student.post(f"/api/invigilator/sessions/{sid}/submit").status_code == 401  # a student cookie is not enough
    r = inv.post(f"/api/invigilator/sessions/{sid}/submit")
    assert r.status_code == 200 and r.json()["status"] == "submitted"
    assert inv.post(f"/api/invigilator/sessions/{sid}/verify").json()["finalised"]
    last = inv.get(f"/api/invigilator/sessions/{sid}").json()["events"][-1]
    assert last["event_type"] == "SUBMITTED" and last["payload"]["submitted_by"] == "invigilator"
    for kind in ("answer-script", "audit-certificate"):
        pdf = inv.get(f"/api/invigilator/sessions/{sid}/documents/{kind}.pdf")
        assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF"), kind

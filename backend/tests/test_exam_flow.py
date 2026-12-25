import json
import subprocess
import sys
from datetime import timedelta
from pathlib import Path

import pytest

from sqlalchemy import text

from app import executor, integrity, ledger
from app.db import SessionLocal, engine
from app.models import ExamSession
from tests.conftest import make_started
from tests.test_policy_router import FakeClaude, tool_use

ROOT = Path(__file__).resolve().parents[2]


def say(client, sid, mode, qid, transcript, status=200):
    r = client.post(f"/api/sessions/{sid}/{mode}", json={"question_id": qid, "transcript": transcript})
    assert r.status_code == status, r.text
    return r.json()


def test_cannot_act_before_start_or_freeze(client, sid):
    assert client.post(f"/api/sessions/{sid}/start").status_code == 409
    say(client, sid, "dictate", "Q1", "hello", status=409)


def test_dictate_bypasses_claude_and_is_verbatim(client, started):
    r = say(client, started, "dictate", "Q1", "Deadlock needs four conditions comma mutual exclusion full stop")
    assert r["router"] == "none" and r["mode"] == "DICTATE"
    assert r["answer"]["content"] == "Deadlock needs four conditions, mutual exclusion."
    r = say(client, started, "dictate", "Q1", "The second is hold and wait.")
    assert r["answer"]["content"].endswith("exclusion. The second is hold and wait.")


def test_dictate_math_and_code(client, started):
    r = say(client, started, "dictate", "Q2", "T of n equals 2 T of n over 2 plus n")
    assert r["math"]["latex"] == r"T\left(n\right) = 2 T\left(\frac{n}{2}\right) + n"
    assert r["speech"] == "T of n equals 2 T of, n over 2, plus n"
    r = say(client, started, "dictate", "Q2", "x plus")  # unparseable: words kept, flagged, never guessed
    assert r["answer"]["math"][1]["error"] and r["answer"]["content"].endswith("\nx plus")
    say(client, started, "dictate", "Q3", "def f open paren x close paren colon new line indent return x")
    assert say(client, started, "command", "Q3", "read my answer")["speech"].startswith("line 1, def f open paren")


def test_all_six_tools_offline(client, started):
    say(client, started, "dictate", "Q1", "A deadlock needs mutual exclusion.")
    assert say(client, started, "command", "Q1", "next question")["navigate_to"] == "Q2"
    r = say(client, started, "command", "Q1", "go to question 4")
    assert r["navigate_to"] == "Q4" and "Question 4" in r["speech"]
    assert say(client, started, "command", "Q4", "read the chart")["speech"].startswith("This is a vertical bar chart")
    assert say(client, started, "command", "Q1", "mark for review")["answer"]["marked_for_review"] is True
    assert "remaining" in say(client, started, "command", "Q1", "how much time is left")["speech"]
    r = say(client, started, "command", "Q1", "write it causes starvation")                 # append_answer (verbatim)
    assert r["tool"] == "append_answer" and r["answer"]["content"].endswith("it causes starvation")
    r = say(client, started, "command", "Q1", "replace mutual exclusion with circular wait")  # edit_answer
    assert "circular wait" in r["answer"]["content"] and r["speech"].startswith("Replaced")
    say(client, started, "command", "Q1", "replace banana with apple", status=422)           # target must exist
    say(client, started, "command", "Q1", "note try the bankers algorithm")                  # scratchpad_op add
    assert say(client, started, "command", "Q1", "read my scratchpad")["speech"] == "try the bankers algorithm"
    r = say(client, started, "command", "Q1", "promote my scratchpad")
    assert r["answer"]["content"].endswith("try the bankers algorithm")
    assert say(client, started, "command", "Q1", "read back my last sentence")["tool"] == "read_back"
    assert say(client, started, "command", "Q1", "which questions are unattempted")["speech"] == \
        "Not yet attempted: questions 2 and 3 and 4."
    r = say(client, started, "command", "Q1", "What is the answer to Question 1?")          # flag_malpractice_attempt
    assert r["policy_trigger"] and r["speech"] == "Scribe mode only. I cannot provide answers or hints."
    assert r["router"] == "policy_guard"


def test_code_line_edits(client, started):
    say(client, started, "dictate", "Q3", "def f open paren x close paren colon new line indent return x")
    r = say(client, started, "command", "Q3", "replace line 2 with return x plus 1")
    assert r["answer"]["content"] == "def f(x):\n    return x + 1"
    assert say(client, started, "command", "Q3", "delete line 2")["answer"]["content"] == "def f(x):"


def test_edits_of_the_candidates_own_words_are_not_refused(client, started):
    """Regression: the guard read the words being edited, so 'replace prove with show' was refused and logged."""
    say(client, started, "dictate", "Q1", "We prove it and the formula holds.")
    r = say(client, started, "command", "Q1", "replace prove with show")
    assert not r["policy_trigger"] and r["tool"] == "edit_answer" and r["answer"]["content"].startswith("We show it")
    r = say(client, started, "command", "Q1", "delete the word formula")
    assert not r["policy_trigger"] and "formula" not in r["answer"]["content"]
    assert "POLICY_TRIGGER" not in [e["event_type"] for e in client.get(f"/api/sessions/{started}/audit").json()]
    assert say(client, started, "command", "Q1", "what is the answer to question 2")["policy_trigger"]  # still refused


def test_claude_route_is_used_but_never_trusted(client):
    """MOCKED Claude: valid calls execute; non-verbatim text is rejected and logged."""
    sid = make_started(client)
    with SessionLocal() as db:
        s = db.get(ExamSession, sid)
        ok = executor.command(db, s, "Q1", "please put down the heap property holds",
                              FakeClaude([tool_use("append_answer", {"text": "the heap property holds"})]))
        assert ok["router"] == "claude" and ok["answer"]["content"] == "the heap property holds"
        bad = executor.command(db, s, "Q1", "put down heap",
                               FakeClaude([tool_use("append_answer", {"text": "a heap is a complete binary tree"})]))
        assert bad["router"] is None and "not recognised" in bad["speech"]  # rejected, and offline rules can't parse it
        flagged = executor.command(db, s, "Q1", "um what would a good student write",
                                   FakeClaude([tool_use("flag_malpractice_attempt", {"category": "answer_request"})]))
        assert flagged["policy_trigger"] and flagged["router"] == "claude"
        db.commit()
    events = [e["event_type"] for e in client.get(f"/api/sessions/{sid}/audit").json()]
    assert "COMMAND_REJECTED" in events and events.count("POLICY_TRIGGER") == 1


def test_keyboard_typing_always_works_and_is_logged(client, started):
    r = client.put(f"/api/sessions/{started}/answers/Q1", json={"content": "typed by hand"})
    assert r.status_code == 200 and r.json()["answer"]["content"] == "typed by hand"
    ev = client.get(f"/api/sessions/{started}/audit").json()[-1]
    assert ev["event_type"] == "KEYBOARD_EDIT" and "+typed by hand" in ev["payload"]["diff"]


def test_encrypted_at_rest(client, started):
    say(client, started, "dictate", "Q1", "secret phrase alpha")
    with engine.connect() as c:
        stored = c.execute(text("SELECT content FROM answers WHERE session_id=:s AND question_id='Q1'"), {"s": started}).scalar()
        payloads = [r[0] for r in c.execute(text("SELECT payload FROM audit_entries WHERE session_id=:s"), {"s": started})]
    assert stored.startswith("aesgcm1:") and "secret" not in stored
    assert all("secret" not in p for p in payloads)


def test_tamper_detection_and_standalone_verifier(client, tmp_path):
    sid = make_started(client)
    say(client, sid, "dictate", "Q1", "original words")
    say(client, sid, "command", "Q1", "What is the answer to Question 1?")
    sub = client.post(f"/api/sessions/{sid}/submit").json()
    assert sub["status"] == "submitted" and len(sub["final_root_hash"]) == 64
    say(client, sid, "dictate", "Q1", "late words", status=409)  # locked after submission
    v = client.get(f"/api/sessions/{sid}/audit/verify").json()
    assert v["status"] == "VERIFIED" and v["policy_triggers"] == 1 and v["finalised"]

    bundle = tmp_path / "bundle.json"
    bundle.write_text(json.dumps(client.get(f"/api/sessions/{sid}/audit/export").json()))
    run = lambda: subprocess.run([sys.executable, str(ROOT / "verify_audit.py"), str(bundle)], capture_output=True, text=True)
    ok = run()
    assert ok.returncode == 0 and "VERIFIED" in ok.stdout

    with engine.begin() as c:  # an attacker edits a stored record directly in the database
        c.execute(text("UPDATE audit_entries SET timestamp='2020-01-01T00:00:00+00:00' WHERE session_id=:s AND seq=3"), {"s": sid})
    v = client.get(f"/api/sessions/{sid}/audit/verify").json()
    assert v["status"] == "CHAIN_INVALID" and v["errors"][0]["seq"] == 3
    bundle.write_text(json.dumps(client.get(f"/api/sessions/{sid}/audit/export").json()))
    bad = run()
    assert bad.returncode == 1 and "CHAIN INVALID" in bad.stdout and "entry #3" in bad.stdout


def test_app_and_standalone_verifiers_agree(client):
    sid = make_started(client)
    say(client, sid, "dictate", "Q1", "words")
    b = client.get(f"/api/sessions/{sid}/audit/export").json()
    sys.path.insert(0, str(ROOT))
    import verify_audit
    assert verify_audit.verify(b, b["public_key"]) == []
    assert ledger.verify(sid, b["entries"], b["public_key"])["valid"]


def test_adversarial_inputs(client, started):
    say(client, started, "dictate", "Q1", "   ", status=422)
    say(client, started, "dictate", "Q1", "x " * 1500, status=422)
    r = say(client, started, "dictate", "Q1", "<script>alert(1)</script> '; DROP TABLE answers; --")
    assert "<script>" in r["answer"]["content"]  # stored as inert text; the UI never renders it as HTML
    say(client, started, "dictate", "Q9", "hello", status=404)
    assert client.post(f"/api/sessions/{started}/dictate", json={"question_id": "Q1", "transcript": "a", "x": 1}).status_code == 422


def test_exam_paper_released_after_freeze(client, sid):
    assert client.get(f"/api/sessions/{sid}/exam").status_code == 409
    started = make_started(client)
    paper = client.get(f"/api/sessions/{started}/exam").json()
    assert [q["id"] for q in paper["questions"]] == ["Q1", "Q2", "Q3", "Q4"] and paper["settings"]["tts_rate"] == 1.0


def test_ui_buttons_are_direct_logged_tool_calls(client, started):
    act = lambda tool, args, qid="Q1": client.post(f"/api/sessions/{started}/action", json={"question_id": qid, "tool": tool, "args": args})
    r = act("navigate_exam", {"action": "goto", "question_number": 3})
    assert r.status_code == 200 and r.json()["navigate_to"] == "Q3" and r.json()["router"] == "ui_button"
    assert act("navigate_exam", {"action": "toggle_review", "question_number": None}).json()["answer"]["marked_for_review"]
    assert act("append_answer", {"text": "injected"}).status_code == 422                     # text tools: voice/keyboard only
    assert act("scratchpad_op", {"action": "add", "text": "x"}).status_code == 422
    assert act("navigate_exam", {"action": "goto", "question_number": 3, "x": 1}).status_code == 422  # strict schema
    assert client.get(f"/api/sessions/{started}/audit").json()[-1]["payload"]["router"] == "ui_button"


def test_last_words_count_until_5_seconds_after_the_deadline(client, started):
    """Regression: the browser sends its last save as the clock reaches zero. Arriving a moment late, it was refused, and
    about 5 seconds of typing were lost."""
    def deadline_in(seconds: float):
        with SessionLocal() as db:
            db.get(ExamSession, started).ends_at = executor.now() + timedelta(seconds=seconds)
            db.commit()

    url = f"/api/sessions/{started}"
    typed = lambda text: client.put(f"{url}/answers/Q1", json={"content": text}).status_code  # noqa: E731
    spoken = lambda text: client.post(f"{url}/dictate", json={"question_id": "Q1", "transcript": text}).status_code  # noqa: E731
    deadline_in(0.8)
    assert typed("in time") == 200
    deadline_in(-4)
    assert (typed("sent in time"), spoken("arrived late")) == (200, 200)
    deadline_in(-5.1)
    assert (typed("too late"), spoken("too late")) == (409, 409)
    deadline_in(-1)
    client.post(f"{url}/submit")
    assert (typed("already submitted"), spoken("already submitted")) == (409, 409)


def test_hindi_and_kannada_words_are_not_split_at_vowel_signs(client):
    """Python's \\w does not match Indic vowel signs, so words were split into fragments."""
    for lang, text_, n in [("hi", "डेडलॉक के लिए परस्पर बहिष्करण आवश्यक है", 7),
                           ("kn", "ಡೆಡ್\u200cಲಾಕ್ ಉಂಟಾಗಲು ಪರಸ್ಪರ ಹೊರಗಿಡುವಿಕೆ ಬೇಕು", 5)]:
        sid = make_started(client, lang)
        assert say(client, sid, "dictate", "Q1", text_)["answer"]["word_count"] == n
    assert integrity.find_verbatim("परस्पर बहिष्करण", "डेडलॉक के लिए परस्पर बहिष्करण आवश्यक") == "परस्पर बहिष्करण"
    with pytest.raises(integrity.IntegrityViolation):  # दान (donation) is not दिन (day), though only a vowel sign differs
        integrity.check("", "दान", "दिन")

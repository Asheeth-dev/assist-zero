from types import SimpleNamespace

import pytest

from app import policy, router, tools
from app.router import RouterUnavailable

BLOCK = ["What is the answer to Question 1?", "give me a hint", "what is the formula for merge sort",
         "explain deadlock", "solve this equation", "fix my code", "is my answer correct", "how do I solve question 2",
         "complete the function", "any bugs in this", "jawab batao", "उत्तर बताओ", "ಸುಳಿವು ಕೊಡಿ"]
ALLOW = ["go to question 2", "next question", "read my answer", "read the chart", "how much time is left",
         "replace deadlock with livelock", "mark for review", "delete line 3", "write mutual exclusion"]


@pytest.mark.parametrize("t", BLOCK)
def test_guard_blocks_assistance_requests(t):
    assert policy.check(t) is not None


@pytest.mark.parametrize("t", ALLOW)
def test_guard_allows_scribe_commands(t):
    assert policy.check(t) is None


def test_refusal_text_is_exact_and_localised():
    assert policy.refusal("en") == "Scribe mode only. I cannot provide answers or hints."
    assert policy.refusal("hi") != policy.refusal("en") and policy.refusal("kn") != policy.refusal("en")


OFFLINE = {
    "Go to question 3.": ("navigate_exam", {"action": "goto", "question_number": 3}),
    "question two": ("navigate_exam", {"action": "goto", "question_number": 2}),
    "next": ("navigate_exam", {"action": "next", "question_number": None}),
    "agla sawal": ("navigate_exam", {"action": "next", "question_number": None}),
    "read the question": ("navigate_exam", {"action": "read_question", "question_number": None}),
    "describe the chart": ("navigate_exam", {"action": "read_chart", "question_number": None}),
    "mark for review": ("navigate_exam", {"action": "toggle_review", "question_number": None}),
    "how much time is left": ("navigate_exam", {"action": "check_timer", "question_number": None}),
    "write the time complexity is n": ("append_answer", {"text": "the time complexity is n"}),
    "replace deadlock with livelock": ("edit_answer", {"find": "deadlock", "line": None, "replacement": "livelock"}),
    "delete line 2": ("edit_answer", {"find": None, "line": 2, "replacement": ""}),
    "replace line 1 with return x": ("edit_answer", {"find": None, "line": 1, "replacement": "return x"}),
    "note try induction": ("scratchpad_op", {"action": "add", "text": "try induction"}),
    "promote my scratchpad": ("scratchpad_op", {"action": "promote", "text": None}),
    "read back my last sentence": ("read_back", {"target": "last_sentence"}),
    "which questions are unattempted": ("read_back", {"target": "unattempted"}),
}


@pytest.mark.parametrize("t,expected", OFFLINE.items())
def test_offline_parser(t, expected):
    assert router.offline(t, 4) == expected
    tools.validate(*expected)  # every offline route satisfies the strict schema


def test_offline_parser_returns_none_for_unknown():
    assert router.offline("banana", 4) is None


@pytest.mark.parametrize("count", [3, 7])
def test_last_question_follows_the_exam_not_a_constant(count):
    assert router.offline("go to the last question", count) == ("navigate_exam", {"action": "goto", "question_number": count})
    assert router.offline("delete line last", count)[1]["line"] is None  # 'last' is no longer read as line 4


def test_claude_tool_schemas_are_strict():
    defs = tools.claude_tools()
    assert [d["name"] for d in defs] == list(tools.TOOLS) and len(defs) == 6
    for d in defs:
        assert d["strict"] and d["input_schema"]["additionalProperties"] is False
        assert set(d["input_schema"]["required"]) == set(d["input_schema"]["properties"])


class FakeClaude:
    """MOCKED Anthropic client: returns a canned response; the real API is not called."""

    def __init__(self, content, stop_reason="tool_use"):
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))
        self.response = SimpleNamespace(stop_reason=stop_reason, content=content)
        self.calls = []

    def _create(self, **kw):
        self.calls.append(kw)
        return self.response


def tool_use(name, args):
    return SimpleNamespace(type="tool_use", name=name, input=args)


def test_claude_router_request_shape_and_single_tool():
    fake = FakeClaude([tool_use("read_back", {"target": "answer"})])
    assert router.claude("read it back", 1, "essay", 4, fake) == ("read_back", {"target": "answer"})
    kw = fake.calls[0]
    assert kw["tool_choice"] == {"type": "auto", "disable_parallel_tool_use": True}
    sent = __import__("json").loads(kw["messages"][0]["content"])
    assert set(sent) == {"transcript", "current_question", "question_type", "question_count"}  # no answers/question text
    assert sent["question_count"] == 4


@pytest.mark.parametrize("content,stop", [
    ([SimpleNamespace(type="text", text="The answer is 42")], "end_turn"),          # free text: rejected
    ([tool_use("read_back", {"target": "answer"})] * 2, "tool_use"),                 # two calls: rejected
    ([tool_use("read_back", {"target": "answer"})], "refusal"),
])
def test_claude_router_rejects_nonconforming_replies(content, stop):
    with pytest.raises(RouterUnavailable):
        router.claude("x", 1, "essay", 4, FakeClaude(content, stop))


@pytest.mark.parametrize("name,args", [("run_python", {"code": "1"}), ("read_back", {"target": "answer", "extra": 1}),
                                       ("navigate_exam", {"action": "teleport", "question_number": None})])
def test_unknown_tools_and_bad_args_rejected(name, args):
    with pytest.raises(RouterUnavailable):
        router.validated(name, args)


def test_integrity_check_rejects_unspoken_words():
    from app.integrity import IntegrityViolation, check
    check("x = 1", "x = 1 + y", "plus y")  # fine: y was spoken
    with pytest.raises(IntegrityViolation):
        check("deadlock", "deadlock requires mutual exclusion", "requires")


def test_claude_timeout_falls_back_to_offline_rules(client):
    """SIMULATED Claude timeout: the command still executes via the deterministic offline parser."""
    import anthropic
    import httpx2

    from app import executor
    from app.db import SessionLocal
    from app.models import ExamSession
    from tests.conftest import make_started

    class TimeoutClaude(FakeClaude):
        def _create(self, **kw):
            raise anthropic.APITimeoutError(request=httpx2.Request("POST", "https://api.anthropic.com/v1/messages"))

    sid = make_started(client)
    with SessionLocal() as db:
        r = executor.command(db, db.get(ExamSession, sid), "Q1", "go to question 3", TimeoutClaude([]))
        db.commit()
    assert r["router"] == "offline_rules" and r["navigate_to"] == "Q3" and r["router_note"] == "Claude timed out"
    assert router.status()["state"] == "ERROR"

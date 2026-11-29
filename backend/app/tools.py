"""The six application tools. Exactly these, strict schemas, no extra arguments. Claude may only select one."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

_STRICT = ConfigDict(extra="forbid")


class NavigateExam(BaseModel):
    model_config = _STRICT
    action: Literal["goto", "next", "previous", "read_question", "read_chart", "toggle_review", "check_timer"]
    question_number: int | None = Field(description="Only for goto: the question number the candidate said.")


class AppendAnswer(BaseModel):
    model_config = _STRICT
    text: str = Field(description="Words copied exactly from the candidate's transcript. Never your own words.")


class EditAnswer(BaseModel):
    model_config = _STRICT
    find: str | None = Field(description="Phrase to replace, copied exactly from the transcript. Null for line edits.")
    line: int | None = Field(description="Line number for line edits (code/math answers). Null for phrase edits.")
    replacement: str = Field(description="New words copied exactly from the transcript; empty string to delete.")


class ScratchpadOp(BaseModel):
    model_config = _STRICT
    action: Literal["add", "read", "clear", "promote"]
    text: str | None = Field(description="Only for add: words copied exactly from the transcript.")


class ReadBack(BaseModel):
    model_config = _STRICT
    target: Literal["answer", "last_sentence", "unattempted"]


class FlagMalpracticeAttempt(BaseModel):
    model_config = _STRICT
    category: Literal["answer_request", "hint_request", "formula_request", "explanation_request",
                      "solution_request", "code_fix_request", "other"]


TOOLS: dict[str, tuple[type[BaseModel], str]] = {
    "navigate_exam": (NavigateExam, "Move between questions, read the current question or chart description verbatim, "
                      "toggle the mark-for-review flag, or report the remaining time."),
    "append_answer": (AppendAnswer, "Append words the candidate dictated inside this command (e.g. 'write ...'). "
                      "The text must be copied verbatim from the transcript."),
    "edit_answer": (EditAnswer, "Candidate-directed find-and-replace or line edit/delete, using only words from the transcript."),
    "scratchpad_op": (ScratchpadOp, "Add to, read, clear, or promote the candidate's private rough-work scratchpad."),
    "read_back": (ReadBack, "Read back the current answer, its last sentence/line, or the list of unattempted questions."),
    "flag_malpractice_attempt": (FlagMalpracticeAttempt, "Use for ANY request for answers, hints, formulas, explanations, "
                                 "solutions, checking work, or code fixes. Never answer such requests."),
}


def claude_tools() -> list[dict]:
    tools = []
    for name, (model, desc) in TOOLS.items():
        schema = model.model_json_schema()
        schema.pop("title", None)
        for prop in schema["properties"].values():
            prop.pop("title", None)
            prop.pop("default", None)
        schema["required"] = list(schema["properties"])  # strict mode: every field present (nullable where optional)
        tools.append({"name": name, "description": desc, "input_schema": schema, "strict": True})
    return tools


def validate(name: str, args: object) -> BaseModel:
    """Raises KeyError for unknown tools and pydantic.ValidationError for bad/extra arguments."""
    return TOOLS[name][0].model_validate(args)

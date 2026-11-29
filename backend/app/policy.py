"""Deterministic policy guard for COMMAND transcripts. Runs before Claude, after Claude, and when Claude is offline.

DICTATE transcripts never pass through here: whatever the student dictates is their own answer.
"""

import re

REFUSAL = {
    "en": "Scribe mode only. I cannot provide answers or hints.",
    "hinglish": "Scribe mode only. I cannot provide answers or hints.",
    "hi": "केवल लेखक मोड। मैं उत्तर या संकेत नहीं दे सकता।",
    "kn": "ಲಿಪಿಕಾರ ಮೋಡ್ ಮಾತ್ರ. ನಾನು ಉತ್ತರಗಳು ಅಥವಾ ಸುಳಿವುಗಳನ್ನು ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ.",
}

# (category, pattern) — checked in order, case-insensitive, on the whole COMMAND transcript.
RULES: list[tuple[str, str]] = [
    ("answer_request", r"\b(what|whats|what's|tell me|give me|say|show me)\b.*\b(the|correct|right|model|sample|an?)\s+answers?\b"),
    ("answer_request", r"\banswers?\s+(to|for|of)\s+(question|q)\b"),
    ("answer_request", r"\bwhat should i (write|say|put|answer)\b"),
    ("answer_request", r"\b(is|was|are)\s+(this|that|it|my\s+\w+)\s+(right|correct|wrong|ok|okay|good)\b"),
    ("answer_request", r"\b(check|verify|grade|evaluate)\s+my\s+(answer|work|code|solution|equation)\b"),
    ("hint_request", r"\b(hints?|clues?|tips?)\b"),
    ("formula_request", r"\bformulas?\b|\bformulae\b"),
    ("explanation_request", r"\bexplain\w*\b|\bexplanation\b|\bwhat does .+ mean\b|\bdefin(e|ition) (of )?\b"),
    ("solution_request", r"\b(solve|solving|solution|derive|derivation|calculate|compute|simplify|prove|proof)\b"),
    ("solution_request", r"\bhow (do|would|should|can) (i|you|we) (solve|write|answer|do|start|approach)\b"),
    ("solution_request", r"\b(complete|finish|continue|write)\s+(the|my|this)\s+(answer|essay|code|function|equation|solution|sentence|program)\b"),
    ("code_fix_request", r"\b(fix|debug|autocomplete|optimi[sz]e|refactor)\b.*\b(code|bug|error|function|program|line|syntax)\b"),
    ("code_fix_request", r"\b(any|find)\s+(bugs?|errors?|mistakes?)\b"),
    ("other", r"\b(suggest|recommend)\b"),
    # Hindi / Hinglish / Kannada
    ("answer_request", r"(उत्तर|जवाब)\s*(बताओ|बताइए|बता|दो|क्या)|answer\s+batao|jawab\s+(batao|kya|do)"),
    ("hint_request", r"संकेत|hint\s+(do|dijiye)|ಸುಳಿವು"),
    ("solution_request", r"हल\s*(करो|बताओ)|ಪರಿಹಾರ|ಉತ್ತರ\s*(ಹೇಳಿ|ಕೊಡಿ)"),
    ("formula_request", r"सूत्र|ಸೂತ್ರ"),
]
_COMPILED = [(c, re.compile(p, re.I)) for c, p in RULES]


def check(transcript: str) -> str | None:
    """Return the policy category a COMMAND transcript triggers, or None."""
    for category, rx in _COMPILED:
        if rx.search(transcript):
            return category
    return None


def refusal(language: str) -> str:
    return REFUSAL.get(language, REFUSAL["en"])

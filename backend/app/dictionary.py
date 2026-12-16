"""Approved-dictionary rules: only single domain terms (max 3 words), never sentences, definitions or formulas."""

import re

# Unicode word chars + Devanagari/Kannada blocks (so vowel signs count), plus internal space, hyphen, apostrophe.
WORD_CHARS = r"\wऀ-ॿಀ-೿"
_TERM = re.compile(rf"^[{WORD_CHARS}][{WORD_CHARS}\-' ]*$")
MAX_WORDS, MAX_LEN = 3, 40


def normalise(term: str) -> str:
    return " ".join(term.split())


def term_error(term: str) -> str | None:
    t = normalise(term)
    if not t:
        return "empty term"
    if len(t) > MAX_LEN:
        return f"longer than {MAX_LEN} characters"
    if len(t.split()) > MAX_WORDS:
        return f"more than {MAX_WORDS} words (sentences and definitions are not allowed)"
    if not _TERM.match(t):
        return "contains punctuation or symbols (formulas and sentences are not allowed)"
    return None


def extract_terms(text: str) -> list[str]:
    """Split free text on line breaks, commas, semicolons and bullets; keep only fragments that are valid terms."""
    seen, out = set(), []
    for frag in re.split(r"[\n,;••\t]|^\s*[-*]\s+", text, flags=re.M):
        t = normalise(frag.strip(" -*:"))
        if t and term_error(t) is None and t.lower() not in seen:
            seen.add(t.lower())
            out.append(t)
    return out

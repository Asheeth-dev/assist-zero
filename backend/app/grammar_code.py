"""Deterministic spoken-code grammar for Python answers.

Formatting only: it never executes, autocompletes, fixes or reorders code. Every character comes from a spoken
word or an explicit command. There is no automatic indent after a colon: only "indent"/"dedent" change the level
("new line" keeps the current level, like any editor). An utterance continues the current last line; "new line"
starts another. "literally X" inserts X as a plain word; "snake case a b c" -> a_b_c.
"""

import re

PHRASES: dict[str, tuple[str, str]] = {}


def _p(kind: str, text: str, *phrases: str) -> None:
    for ph in phrases:
        PHRASES[ph] = (kind, text)


_p("nl", "", "new line", "next line", "newline")
_p("indent", "", "indent", "tab")
_p("dedent", "", "dedent", "unindent", "outdent", "back tab")
_p("tight_left", ":", "colon")
_p("tight_left", ",", "comma")
_p("close", ")", "close paren", "close parenthesis", "right paren")
_p("close", "]", "close bracket", "close square bracket", "right bracket")
_p("close", "}", "close brace", "close curly", "close curly brace", "right brace")
_p("open", "(", "open paren", "open parenthesis", "left paren")
_p("open", "[", "open bracket", "open square bracket", "left bracket")
_p("open", "{", "open brace", "open curly", "open curly brace", "left brace")
_p("join", ".", "dot", "period")
_p("join", "_", "underscore")
_p("op", "==", "double equals", "equals equals", "is equal to")
_p("op", "!=", "not equals", "not equal to", "is not equal to")
_p("op", "<=", "less than or equal to", "less than equals")
_p("op", ">=", "greater than or equal to", "greater than equals")
_p("op", "+=", "plus equals")
_p("op", "-=", "minus equals")
_p("op", "*=", "times equals")
_p("op", "//", "double slash", "floor divide", "integer divide")
_p("op", "**", "double star", "to the power of", "power")
_p("op", "->", "arrow")
_p("op", "=", "equals", "equal", "assign")
_p("op", "+", "plus")
_p("op", "-", "minus")
_p("op", "*", "times", "star", "multiplied by")
_p("op", "/", "divided by", "slash")
_p("op", "%", "percent", "mod", "modulo")
_p("op", "<", "less than")
_p("op", ">", "greater than")
_p("quote", '"', "double quote", "quote")
_p("quote", "'", "single quote")
_p("comment", "#", "hash", "comment")
_p("literally", "", "literally", "the word")
_p("snake", "", "snake case")
_p("capital", "", "capital")
_p("word", "True", "true")
_p("word", "False", "false")
_p("word", "None", "none")

NUMBERS = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine ten".split())}
KEYWORDS = {"if", "elif", "while", "for", "in", "return", "and", "or", "not", "with", "assert", "yield", "lambda",
            "is", "del", "else", "import", "from", "as", "def", "class"}
MAX_PHRASE = max(len(p.split()) for p in PHRASES)
INDENT = "    "


SYMBOLS = {"(": ("open", "("), ")": ("close", ")"), "[": ("open", "["), "]": ("close", "]"), "{": ("open", "{"),
           "}": ("close", "}"), ":": ("tight_left", ":"), "=": ("op", "="), "+": ("op", "+"), "*": ("op", "*"),
           "/": ("op", "/"), "%": ("op", "%"), "<": ("op", "<"), ">": ("op", ">")}


def _words(spoken: str) -> list[str]:
    # Drop prose punctuation a speech engine may insert (. , ! ? ;) but keep decimals like 1.5;
    # code symbols it already produced, e.g. "(" or ":", become their own tokens.
    spoken = re.sub(r"(?<!\d)[.,!?;](?!\d)|[\"“”]", " ", spoken)
    return re.sub(r"([()\[\]{}:=+*/%<>])", r" \1 ", spoken).split()


def tokens(spoken: str) -> list[tuple[str, str]]:
    ws, out, i = _words(spoken), [], 0
    while i < len(ws):
        low = [w.lower() for w in ws[i:i + MAX_PHRASE]]
        for n in range(len(low), 0, -1):
            ph = " ".join(low[:n])
            if ph in PHRASES:
                kind, text = PHRASES[ph]
                i += n
                if kind == "literally" and i < len(ws):
                    out.append(("word", ws[i].lower()))
                    i += 1
                elif kind == "capital" and i < len(ws):
                    out.append(("word", ws[i][:1].upper() + ws[i][1:].lower()))
                    i += 1
                elif kind == "snake":
                    parts = []
                    while i < len(ws) and ws[i].lower() not in PHRASES and not ws[i].isdigit():
                        if any(" ".join(x.lower() for x in ws[i:i + n2]) in PHRASES for n2 in range(2, MAX_PHRASE + 1)):
                            break
                        parts.append(ws[i].lower())
                        i += 1
                    if parts:
                        out.append(("word", "_".join(parts)))
                elif kind not in ("literally", "capital"):
                    out.append((kind, text))
                break
        else:
            w = ws[i].lower()
            out.append(SYMBOLS.get(w) or ("word", NUMBERS.get(w, w)))
            i += 1
    return out


def _split(content: str) -> list[list]:
    """Existing answer -> [[level, text], ...]."""
    lines = content.split("\n") if content else [""]
    return [[(len(ln) - len(ln.lstrip(" "))) // 4, ln.strip()] for ln in lines]


def _join(lines: list[list]) -> str:
    return "\n".join((INDENT * lvl + txt) if txt else "" for lvl, txt in lines)


def append_code(content: str, spoken: str) -> str:
    """New full answer text after appending a spoken-code utterance to the current last line."""
    lines = _split(content)
    level = lines[-1][0]
    in_str = None  # current quote char while inside a string literal
    comment = False
    prev = "start" if not lines[-1][1] else "word"

    def put(text: str, space: bool) -> None:
        cur = lines[-1]
        if not cur[1]:
            cur[0] = level
            cur[1] = text
        else:
            cur[1] += (" " if space else "") + text

    for kind, text in tokens(spoken):
        if kind == "nl":
            lines.append([level, ""])
            prev, in_str, comment = "start", None, False
            continue
        if kind in ("indent", "dedent") and not in_str:
            level = max(0, level + (1 if kind == "indent" else -1))
            if not lines[-1][1]:
                lines[-1][0] = level
            continue
        if comment or in_str:
            if kind == "quote" and text == in_str:
                put(text, False)
                in_str, prev = None, "close"
            else:
                put(text if kind == "word" else text, prev not in ("open_quote",))
                prev = "word"
            continue
        if kind == "comment":
            put("#", prev != "start")
            comment, prev = True, "word"
        elif kind == "quote":
            put(text, prev not in ("start", "open", "join"))
            in_str, prev = text, "open_quote"
        elif kind in ("tight_left", "close"):
            put(text, False)
            prev = "close" if kind == "close" else "punct"
        elif kind == "join":
            put(text, False)
            prev = "join"
        elif kind == "open":
            last = lines[-1][1].split(" ")[-1] if lines[-1][1] else ""
            call = prev in ("word", "close") and last not in KEYWORDS and text != "{"
            put(text, prev not in ("start", "open", "join") and not call)
            prev = "open"
        elif kind == "op":
            unary = text == "-" and prev in ("start", "open", "op", "punct") or \
                (text == "-" and prev == "word" and lines[-1][1].split(" ")[-1] in KEYWORDS)
            put(text, prev not in ("start", "open", "join"))
            prev = "unary" if unary else "op"
        else:  # word
            put(text, prev not in ("start", "open", "join", "unary"))
            prev = "word"
    return _join(lines)


def compile_line(spoken: str, level: int) -> list[str]:
    """Spoken code for a line replacement, starting at a given indent level."""
    out = append_code(INDENT * level + "\u0000", spoken).replace("\u0000 ", "").replace("\u0000", "")
    return out.split("\n")


def fragment(spoken: str) -> str:
    """Spoken code -> inline text, for find/replace phrases."""
    return append_code("", spoken).strip()


SAY = [("**", "double star"), ("//", "double slash"), ("==", "double equals"), ("!=", "not equals"),
       ("<=", "less than or equal to"), (">=", "greater than or equal to"), ("+=", "plus equals"),
       ("-=", "minus equals"), ("->", "arrow"), ("(", "open paren"), (")", "close paren"), ("[", "open bracket"),
       ("]", "close bracket"), ("{", "open brace"), ("}", "close brace"), (":", "colon"), (",", "comma"),
       (".", "dot"), ("_", "underscore"), ("=", "equals"), ("+", "plus"), ("-", "minus"), ("*", "star"),
       ("/", "slash"), ("%", "percent"), ("<", "less than"), (">", "greater than"), ('"', "quote"),
       ("'", "single quote"), ("#", "hash")]
_SAY_RE = re.compile("|".join(re.escape(s) for s, _ in SAY) + r"|\w+")
_SAY_MAP = dict(SAY)


def spoken_line(line: str) -> str:
    level = (len(line) - len(line.lstrip(" "))) // 4
    words = [_SAY_MAP.get(t, t) for t in _SAY_RE.findall(line)]
    return (f"indent {level}, " if level else "") + (" ".join(words) or "blank")


def spoken_code(content: str) -> list[str]:
    return [f"line {i}, {spoken_line(ln)}" for i, ln in enumerate(content.split("\n"), start=1)] if content else []

"""Deterministic spoken-math grammar: spoken words -> AST -> (LaTeX, spoken read-back).

Pure formatting. It never evaluates, simplifies or solves: every node in the output comes from a word the
student said, and anything it cannot structure is kept verbatim (\\mathrm{word}) rather than guessed.

Precedence, loosest first: relation (equals, less than ...) > plus/minus > times / juxtaposition ("2 T", "n log n")
> over / divided by > unary minus > postfix (squared, to the power of, factorial, sub) > atom.
"X of ..." takes a term-level argument, so "T of n over 2 plus n" is T(n/2) + n. Use "open paren ... close paren"
to override. The spoken read-back is generated from the same AST so the student hears exactly what was built.
"""

import re
from dataclasses import dataclass, field

# Multi-word phrases first (longest match wins). Value: (kind, payload).
PHRASES: dict[str, tuple[str, str]] = {}


def _p(kind: str, payload: str, *phrases: str) -> None:
    for ph in phrases:
        PHRASES[ph] = (kind, payload)


_p("rel", r"\leq", "is less than or equal to", "less than or equal to", "less than equal to")
_p("rel", r"\geq", "is greater than or equal to", "greater than or equal to", "greater than equal to")
_p("rel", r"\neq", "is not equal to", "not equal to", "does not equal", "not equals")
_p("rel", r"\approx", "is approximately equal to", "approximately equal to", "approximately equals", "approximately")
_p("rel", "<", "is less than", "less than")
_p("rel", ">", "is greater than", "greater than")
_p("rel", "=", "is equal to", "equal to", "equals", "equal")
_p("add", r"\pm", "plus or minus")
_p("add", "+", "plus")
_p("add", "-", "minus")
_p("mul", r"\cdot", "multiplied by", "times", "into")
_p("div", "", "divided by", "over", "by")
_p("pow", "", "raised to the power of", "to the power of", "raised to the power", "to the power", "raised to", "power")
_p("sq", "2", "squared")
_p("sq", "3", "cubed")
_p("sqrt", "", "square root of", "square root", "root of")
_p("sqrt", "3", "cube root of", "cube root")
_p("fact", "", "factorial")
_p("prime", "", "prime")
_p("sub", "", "subscript", "sub")
_p("open", "", "open parenthesis", "open paren", "open bracket", "left paren", "left bracket", "bracket open")
_p("close", "", "close parenthesis", "close paren", "close bracket", "right paren", "right bracket", "bracket close")
_p("comma", "", "comma")
_p("of", "", "of")
_p("from", "", "from")
_p("to", "", "to", "tends to", "approaches")
_p("integral", "", "integral", "integration")
_p("sum", "", "summation", "sum")
_p("limit", "", "limit as", "limit", "lim")
_p("logbase", "", "log to the base", "log base")
_p("func", r"\ln", "natural log", "ln")
_p("func", r"\log", "log")
_p("func", r"\sin", "sine", "sin")
_p("func", r"\cos", "cosine", "cos")
_p("func", r"\tan", "tangent", "tan")
_p("func", r"\exp", "exp")
_p("func", r"\max", "max", "maximum")
_p("func", r"\min", "min", "minimum")
_p("big", "O", "big o", "big oh")
_p("big", r"\Theta", "big theta")
_p("big", r"\Omega", "big omega")
_p("big", "o", "little o", "small o")
_p("inf", r"\infty", "infinity")
_p("point", "", "point")
for _g in ("alpha", "beta", "gamma", "delta", "epsilon", "theta", "lambda", "mu", "pi", "rho", "sigma", "tau", "phi", "omega"):
    _p("greek", "\\" + _g, _g)

LETTER_ALIASES = {"ex": "x", "why": "y", "zed": "z", "zee": "z", "en": "n", "em": "m", "tee": "t", "jay": "j", "kay": "k"}
UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90}
MAX_PHRASE = max(len(p.split()) for p in PHRASES)
ATOM_START = {"num", "var", "word", "greek", "big", "inf", "open", "sqrt", "func", "logbase", "integral", "sum", "limit"}


class MathParseError(ValueError):
    pass


@dataclass
class Tok:
    kind: str
    value: str
    text: str = field(default="")


def tokenize(spoken: str) -> list[Tok]:
    words = re.sub(r"[^\w\s.]|_", " ", spoken).replace(". ", " ").split()
    words = [w.rstrip(".") if not re.fullmatch(r"\d+(\.\d+)?", w) else w for w in words]
    words = [w for w in words if w]
    out: list[Tok] = []
    i = 0
    while i < len(words):
        low = [w.lower() for w in words[i:i + MAX_PHRASE]]
        for n in range(len(low), 0, -1):
            ph = " ".join(low[:n])
            if ph in PHRASES:
                kind, val = PHRASES[ph]
                out.append(Tok(kind, val, ph))
                i += n
                break
        else:
            w, lw = words[i], words[i].lower()
            if re.fullmatch(r"\d+(\.\d+)?", w):
                out.append(Tok("num", w, w))
            elif lw in UNITS or lw in TENS or lw in ("hundred", "thousand"):
                out.append(Tok("numword", lw, w))
            elif lw == "capital" and i + 1 < len(words) and len(words[i + 1]) == 1:
                out.append(Tok("var", words[i + 1].upper(), f"capital {words[i + 1].upper()}"))
                i += 1
            elif lw in LETTER_ALIASES:
                out.append(Tok("var", LETTER_ALIASES[lw], LETTER_ALIASES[lw]))
            elif len(w) == 1 and w.isalpha() and w.isascii():
                out.append(Tok("var", w, w))
            else:
                out.append(Tok("word", w, w))
            i += 1
    return _merge_numbers(out)


def _merge_numbers(toks: list[Tok]) -> list[Tok]:
    """'twenty one' -> 21, 'one hundred' -> 100, '3 point 1 4' -> 3.14."""
    out: list[Tok] = []
    i = 0
    while i < len(toks):
        t = toks[i]
        if t.kind == "numword":
            total, cur = 0, 0
            while i < len(toks) and toks[i].kind == "numword":
                w = toks[i].value
                if w in TENS:
                    cur += TENS[w]
                elif w == "hundred":
                    cur = max(cur, 1) * 100
                elif w == "thousand":
                    total, cur = total + max(cur, 1) * 1000, 0
                else:
                    cur += UNITS.index(w)
                i += 1
            out.append(Tok("num", str(total + cur)))
            continue
        if t.kind == "point" and out and out[-1].kind == "num" and "." not in out[-1].value \
                and i + 1 < len(toks) and toks[i + 1].kind in ("num", "numword"):
            digits = []
            i += 1
            while i < len(toks) and toks[i].kind in ("num", "numword") and (toks[i].kind == "num" or toks[i].value in UNITS[:10]):
                digits.append(toks[i].value if toks[i].kind == "num" else str(UNITS.index(toks[i].value)))
                i += 1
            out[-1] = Tok("num", out[-1].value + "." + "".join(digits))
            continue
        out.append(t)
        i += 1
    return out


# ---------------------------------------------------------------- AST
class Node:
    atomic = False

    def latex(self) -> str: ...
    def spoken(self) -> str: ...


@dataclass
class Leaf(Node):
    tex: str
    say: str
    atomic = True

    def latex(self): return self.tex
    def spoken(self): return self.say


@dataclass
class Group(Node):
    inner: Node
    atomic = True

    def latex(self): return rf"\left({self.inner.latex()}\right)"
    def spoken(self): return f"open bracket, {self.inner.spoken()}, close bracket"


@dataclass
class Bin(Node):
    op: str  # latex operator; "" for juxtaposition
    say: str
    left: Node
    right: Node

    def latex(self):
        if not self.op:
            sep = r" \cdot " if isinstance(self.left, Leaf) and self.left.tex[:1].isdigit() and self.right.latex()[:1].isdigit() else " "
            return self.left.latex() + sep + self.right.latex()
        return f"{self.left.latex()} {self.op} {self.right.latex()}"

    def spoken(self):
        return f"{self.left.spoken()} {self.say} {self.right.spoken()}".replace("  ", " ")


@dataclass
class Neg(Node):
    sign: str
    x: Node

    def latex(self): return ("-" if self.sign == "-" else r"\pm ") + self.x.latex()
    def spoken(self): return ("minus " if self.sign == "-" else "plus or minus ") + self.x.spoken()


@dataclass
class Frac(Node):
    num: Node
    den: Node

    def latex(self): return rf"\frac{{{self.num.latex()}}}{{{self.den.latex()}}}"

    def spoken(self):
        if self.num.atomic and self.den.atomic:
            return f"{self.num.spoken()} over {self.den.spoken()}"
        return f"the fraction, {self.num.spoken()}, over, {self.den.spoken()}, end fraction"


@dataclass
class Pow(Node):
    base: Node
    exp: Node

    def latex(self):
        b = self.base.latex() if self.base.atomic else rf"\left({self.base.latex()}\right)"
        return f"{{{b}}}^{{{self.exp.latex()}}}"

    def spoken(self):
        e = self.exp.latex()
        if e == "2":
            return f"{self.base.spoken()} squared"
        if e == "3":
            return f"{self.base.spoken()} cubed"
        return f"{self.base.spoken()} to the power {self.exp.spoken()}" + ("" if self.exp.atomic else ", end power")


@dataclass
class Post(Node):
    x: Node
    kind: str  # fact | prime
    atomic = True

    def latex(self): return self.x.latex() + ("!" if self.kind == "fact" else "'")
    def spoken(self): return f"{self.x.spoken()} {'factorial' if self.kind == 'fact' else 'prime'}"


@dataclass
class Sub(Node):
    x: Node
    s: Node
    atomic = True

    def latex(self): return f"{{{self.x.latex()}}}_{{{self.s.latex()}}}"
    def spoken(self): return f"{self.x.spoken()} sub {self.s.spoken()}"


@dataclass
class Sqrt(Node):
    x: Node
    index: str
    atomic = True

    def latex(self): return (rf"\sqrt[{self.index}]" if self.index else r"\sqrt") + f"{{{self.x.latex()}}}"

    def spoken(self):
        name = "cube root of" if self.index else "square root of"
        return f"{name} {self.x.spoken()}" + ("" if self.x.atomic else ", end root")


@dataclass
class Apply(Node):
    fn: Node
    args: list[Node]
    atomic = True

    def latex(self): return rf"{self.fn.latex()}\left({', '.join(a.latex() for a in self.args)}\right)"

    def spoken(self):
        inner = " comma ".join(a.spoken() for a in self.args)
        simple = len(self.args) == 1 and self.args[0].atomic
        return f"{self.fn.spoken()} of {inner}" if simple else f"{self.fn.spoken()} of, {inner},"


@dataclass
class Func(Node):
    tex: str
    say: str
    arg: Node
    base: Node | None = None

    def latex(self):
        name = self.tex + (f"_{{{self.base.latex()}}}" if self.base else "")
        arg = self.arg.latex() if self.arg.atomic else rf"\left({self.arg.latex()}\right)"
        return f"{name} {arg}"

    def spoken(self):
        name = self.say + (f" base {self.base.spoken()}" if self.base else "")
        return f"{name} {self.arg.spoken()}" if self.arg.atomic else f"{name} of {self.arg.spoken()},"


@dataclass
class BigOp(Node):
    kind: str  # integral | sum | limit
    var: Node | None
    lo: Node | None
    hi: Node | None
    body: Node

    def latex(self):
        if self.kind == "integral":
            lim = (f"_{{{self.lo.latex()}}}^{{{self.hi.latex()}}}" if self.lo else "")
            return rf"\int{lim} {self.body.latex()}" + (rf" \, d{self.var.latex()}" if self.var else "")
        if self.kind == "sum":
            return rf"\sum_{{{self.var.latex()}={self.lo.latex()}}}^{{{self.hi.latex()}}} {self.body.latex()}"
        return rf"\lim_{{{self.var.latex()} \to {self.lo.latex()}}} {self.body.latex()}"

    def spoken(self):
        if self.kind == "integral":
            lim = f" from {self.lo.spoken()} to {self.hi.spoken()}" if self.lo else ""
            return f"integral{lim} of {self.body.spoken()}" + (f", d {self.var.spoken()}" if self.var else "")
        if self.kind == "sum":
            return f"sum from {self.var.spoken()} equals {self.lo.spoken()} to {self.hi.spoken()} of {self.body.spoken()},"
        return f"limit as {self.var.spoken()} approaches {self.lo.spoken()} of {self.body.spoken()},"


REL_SAY = {"=": "equals", "<": "is less than", ">": "is greater than", r"\leq": "is less than or equal to",
           r"\geq": "is greater than or equal to", r"\neq": "is not equal to", r"\approx": "is approximately equal to"}
GREEK_SAY = {"\\" + g: g for g in ("alpha beta gamma delta epsilon theta lambda mu pi rho sigma tau phi omega".split())}
BIG_SAY = {"O": "big O", r"\Theta": "big theta", r"\Omega": "big omega", "o": "little o"}


# ---------------------------------------------------------------- parser
class Parser:
    def __init__(self, toks: list[Tok]):
        self.t, self.i = toks, 0

    def peek(self, k: int = 0) -> Tok | None:
        j = self.i + k
        return self.t[j] if j < len(self.t) else None

    def take(self, kind: str | None = None) -> Tok:
        tok = self.peek()
        if tok is None or (kind and tok.kind != kind):
            want = {"close": "'close paren'", "of": "'of'", "to": "'to'", "rel": "'equals'"}.get(kind or "", "more")
            got = f"'{tok.text or tok.value}'" if tok else "the end"
            raise MathParseError(f"expected {want} but found {got}")
        self.i += 1
        return tok

    def at(self, kind: str, stops: frozenset) -> bool:
        tok = self.peek()
        return tok is not None and tok.kind == kind and kind not in stops

    def is_dx(self) -> bool:  # "d x" closing an integral
        a, b = self.peek(), self.peek(1)
        return bool(a and b and a.kind == "var" and a.value == "d" and b.kind == "var"
                    and (self.peek(2) is None or self.peek(2).kind in ("close", "rel", "add")))

    def parse(self) -> Node:
        if not self.t:
            raise MathParseError("nothing to format")
        node = self.relation(frozenset())
        if self.peek() is not None:
            tok = self.peek()
            raise MathParseError(f"did not understand '{tok.text or tok.value}' here")
        return node

    def relation(self, stops: frozenset) -> Node:
        node = self.expr(stops)
        while self.at("rel", stops):
            op = self.take().value
            node = Bin(op, REL_SAY[op], node, self.expr(stops))
        return node

    def expr(self, stops: frozenset) -> Node:
        node = self.term(stops)
        while self.at("add", stops):
            op = self.take().value
            say = {"+": "plus", "-": "minus", r"\pm": "plus or minus"}[op]
            node = Bin(op, say, node, self.term(stops))
        return node

    def term(self, stops: frozenset) -> Node:
        node = self.frac(stops)
        while True:
            if self.at("mul", stops):
                self.take()
                node = Bin(r"\cdot", "times", node, self.frac(stops))
            elif (tok := self.peek()) and tok.kind in ATOM_START and tok.kind not in stops \
                    and not ("dx" in stops and self.is_dx()):
                node = Bin("", "", node, self.frac(stops))
            else:
                return node

    def frac(self, stops: frozenset) -> Node:
        node = self.unary(stops)
        while self.at("div", stops):
            self.take()
            node = Frac(node, self.unary(stops))
        return node

    def unary(self, stops: frozenset) -> Node:
        if (tok := self.peek()) and tok.kind == "add":
            self.take()
            inner = self.unary(stops)
            return inner if tok.value == "+" else Neg(tok.value, inner)
        return self.postfix(stops)

    def postfix(self, stops: frozenset) -> Node:
        node = self.atom(stops)
        while (tok := self.peek()) is not None:
            if tok.kind == "sq":
                self.take()
                node = Pow(node, Leaf(tok.value, tok.value))
            elif tok.kind == "pow":
                self.take()
                node = Pow(node, self.unary(stops))
            elif tok.kind in ("fact", "prime"):
                self.take()
                node = Post(node, tok.kind)
            elif tok.kind == "sub":
                self.take()
                node = Sub(node, self.atom(stops))
            else:
                return node
        return node

    def args(self, stops: frozenset) -> list[Node]:
        out = [self.term(stops | {"comma"})]
        while self.at("comma", stops):
            self.take()
            out.append(self.term(stops | {"comma"}))
        return out

    def atom(self, stops: frozenset) -> Node:
        tok = self.peek()
        if tok is None or tok.kind not in ATOM_START:
            got = f"'{tok.text or tok.value}'" if tok else "the end"
            raise MathParseError(f"expected a number, letter or expression but found {got}")
        self.take()
        k, v = tok.kind, tok.value
        if k == "num":
            return Leaf(v, v)
        if k == "inf":
            return Leaf(v, "infinity")
        if k == "open":
            inner = self.relation(frozenset())
            self.take("close")
            return Group(inner)
        if k == "sqrt":
            self.at("of", stops) and self.take()
            return Sqrt(self.term(stops), v)
        if k in ("func", "logbase"):
            base = self.postfix(stops | {"of"}) if k == "logbase" else None
            if self.at("of", stops):
                self.take()
                arg = self.term(stops)
            else:
                arg = self.postfix(stops)
            tex = r"\log" if k == "logbase" else v
            return Func(tex, "log" if k == "logbase" else tok.text, arg, base)
        if k == "integral":
            lo = hi = var = None
            if self.at("from", stops):
                self.take()
                lo = self.expr(stops | {"to"})
                self.take("to")
                hi = self.expr(stops | {"of", "dx"})
            self.at("of", stops) and self.take()
            body = self.expr(stops | {"dx"})
            if self.is_dx():
                self.take()
                var = Leaf(self.take().value, "")
                var.say = var.tex
            return BigOp("integral", var, lo, hi, body)
        if k == "sum":
            self.take("from")
            var = self.atom(stops | {"of"})
            self.take("rel")
            lo = self.expr(stops | {"to"})
            self.take("to")
            hi = self.expr(stops | {"of"})
            self.take("of")
            return BigOp("sum", var, lo, hi, self.expr(stops))
        if k == "limit":
            if (p := self.peek()) and p.kind == "word" and p.value.lower() == "as":
                self.take()
            var = self.atom(stops | {"to", "of"})
            self.take("to")
            lo = self.expr(stops | {"of"})
            self.take("of")
            return BigOp("limit", var, lo, None, self.expr(stops))
        if k == "greek":
            leaf = Leaf(v, GREEK_SAY[v])
        elif k == "big":
            leaf = Leaf(v, BIG_SAY[v])
        elif k == "var":
            leaf = Leaf(v, tok.text or v)
        else:  # unknown word: kept verbatim, letters only so it can never inject LaTeX
            clean = re.sub(r"[^\w]", "", v)
            leaf = Leaf(rf"\mathrm{{{clean}}}" if clean.isascii() else rf"\text{{{clean}}}", clean)
        if self.at("of", stops):
            self.take()
            return Apply(leaf, self.args(stops))
        return leaf


def compile_math(spoken: str) -> dict:
    """Returns {"source", "latex", "spoken", "error"}; on error latex/spoken are None and the source is kept."""
    try:
        ast = Parser(tokenize(spoken)).parse()
    except MathParseError as e:
        return {"source": spoken, "latex": None, "spoken": None, "error": f"Could not format as math: {e}."}
    return {"source": spoken, "latex": ast.latex(), "spoken": re.sub(r"\s+,", ",", ast.spoken()).strip(" ,"), "error": None}

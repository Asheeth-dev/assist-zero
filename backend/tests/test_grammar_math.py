import pytest

from app.grammar_math import compile_math

CASES = [
    ("T of n equals 2 T of n over 2 plus n", r"T\left(n\right) = 2 T\left(\frac{n}{2}\right) + n"),
    ("T of n equals big theta of n log n", r"T\left(n\right) = \Theta\left(n \log n\right)"),
    ("x squared plus 2 x plus 1 equals 0", r"{x}^{2} + 2 x + 1 = 0"),
    ("integral from 0 to 1 of x squared d x", r"\int_{0}^{1} {x}^{2} \, dx"),
    ("log base 2 of n", r"\log_{2} n"),
    ("a to the power of open paren n plus 1 close paren", r"{a}^{\left(n + 1\right)}"),
    ("n factorial is less than or equal to n to the power n", r"n! \leq {n}^{n}"),
    ("three point one four", "3.14"),
    ("limit as x approaches infinity of 1 over x equals 0", r"\lim_{x \to \infty} \frac{1}{x} = 0"),
]


@pytest.mark.parametrize("spoken,latex", CASES)
def test_spoken_math_to_latex(spoken, latex):
    r = compile_math(spoken)
    assert r["error"] is None and r["latex"] == latex


def test_never_evaluates_or_solves():
    assert compile_math("2 plus 2 equals")["latex"] is None  # incomplete stays incomplete: no "= 4"
    assert compile_math("2 plus 2")["latex"] == "2 + 2"
    assert compile_math("x squared minus 1 equals 0")["latex"] == "{x}^{2} - 1 = 0"  # no roots offered


def test_spoken_readback_comes_from_ast():
    assert compile_math("T of n equals 2 T of n over 2 plus n")["spoken"] == "T of n equals 2 T of, n over 2, plus n"
    assert compile_math("n log n")["spoken"] == "n log n"


def test_unparseable_input_is_kept_not_guessed():
    r = compile_math("x plus")
    assert r["latex"] is None and r["source"] == "x plus" and "expected" in r["error"]


def test_latex_injection_is_impossible():
    r = compile_math(r"x plus \href{javascript:alert(1)} {evil}")
    assert "\\href" not in (r["latex"] or "") and "javascript" not in (r["latex"] or "").replace(r"\mathrm{javascript}", "")

from app.grammar_code import append_code, compile_line, fragment, spoken_code

SPOKEN = ("def binary underscore search open paren arr comma target close paren colon new line indent "
          "low comma high equals 0 comma len open paren arr close paren minus 1 new line "
          "while low less than or equal to high colon new line indent "
          "mid equals open paren low plus high close paren double slash 2 new line "
          "if arr open bracket mid close bracket double equals target colon new line indent return mid new line dedent "
          "elif arr open bracket mid close bracket less than target colon new line indent low equals mid plus 1 new line dedent "
          "else colon new line indent high equals mid minus 1 new line dedent dedent return minus 1")


def test_binary_search_dictation_compiles_to_valid_python():
    code = append_code("", SPOKEN)
    compile(code, "q3", "exec")  # syntax only; the code is never executed
    assert code.splitlines()[0] == "def binary_search(arr, target):"
    assert code.splitlines()[-1] == "    return -1"


def test_no_autocomplete_or_auto_indent():
    assert append_code("", "def f open paren") == "def f("          # bracket left open
    assert append_code("", "if x colon new line return x") == "if x:\nreturn x"  # no automatic indent


def test_utterances_continue_the_current_line():
    first = append_code("", "x equals 1")
    assert append_code(first, "plus 2") == "x = 1 + 2"
    assert append_code(first, "new line y equals x") == "x = 1\ny = x"


def test_line_and_fragment_helpers():
    assert compile_line("return mid plus 1", 2) == ["        return mid + 1"]
    assert fragment("snake case binary search") == "binary_search"
    assert spoken_code("def f(a, b):\n    return a // b") == [
        "line 1, def f open paren a comma b close paren colon", "line 2, indent 1, return a double slash b"]

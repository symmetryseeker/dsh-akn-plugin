"""Static checks on strings. Never load a submission as a Python module or run it."""
import ast
from collections import Counter
import warnings

INPUT = set("input stdin read readline readlines open fileinput".split())
OUTPUT = set("print stdout write writelines".split())


def inspect_code(source, leetcode):
    if not isinstance(source, str) or len(source) > 65536:
        return None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", SyntaxWarning)
            warnings.simplefilter("ignore", DeprecationWarning)
            tree = ast.parse(source)
    except (ValueError, SyntaxError, RecursionError, OverflowError, UnicodeError):
        return None
    if not tree.body:
        return None
    nodes = list(ast.walk(tree))
    if leetcode:
        interface = any(isinstance(t, ast.ClassDef) and t.name == "Solution" and
                        any(isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef))
                            and not m.name.startswith("_") for m in t.body) for t in nodes)
    else:
        names = {t.id for t in nodes if isinstance(t, ast.Name)}
        names.update(t.attr for t in nodes if isinstance(t, ast.Attribute))
        interface = bool(names & INPUT and names & OUTPUT)
    return interface, tuple(type(n).__name__ for n in nodes)


def select(candidates, leetcode):
    assert len(candidates) == 10
    parsed = {i:v for i,code in enumerate(candidates)
              if (v := inspect_code(code, leetcode)) is not None}
    compliant = {i:v for i,v in parsed.items() if v[0]}
    if not parsed:
        return 0,0,0,0,0
    retained = {i:v[1] for i,v in (compliant or parsed).items()}
    grams = {i:set(zip(seq,seq[1:],seq[2:])) for i,seq in retained.items()}
    scores = {i:0 for i in retained}
    for i,a in grams.items():
        for j,b in grams.items():
            if i >= j:
                continue
            common = len(a & b)
            size = len(a)+len(b)-common
            score = 1000000*common//size if size else 1000000
            scores[i] += score
            scores[j] += score
    winner = max(scores,key=scores.get)
    copies = Counter(retained.values())[retained[winner]]
    return min(retained), winner, int(copies>=2), len(parsed), len(compliant)

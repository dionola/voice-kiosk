"""Fail when a function is longer than 100 non-blank, non-comment lines.

Ruff's C901 covers cyclomatic complexity but does not cap function length. This
small AST check closes that gap deterministically.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

MAX_LINES = 100


def logical_line_count(source: str, start: int, end: int) -> int:
    """Count non-blank lines that are not pure comments."""
    lines = source.splitlines()[start - 1 : end]
    return sum(1 for line in lines if line.strip() and not line.strip().startswith("#"))


def check_file(path: Path) -> list[str]:
    """Return violations for one Python file."""
    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(path))
    failures: list[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        end = node.end_lineno or node.lineno
        count = logical_line_count(source, node.lineno, end)
        if count > MAX_LINES:
            failures.append(f"{path}:{node.lineno} {node.name} is {count} lines (max {MAX_LINES})")
    return failures


def main(argv: list[str]) -> int:
    """Check every .py file under the given roots."""
    roots = [Path(arg) for arg in argv[1:]] or [Path("src")]
    failures: list[str] = []
    for root in roots:
        paths = [root] if root.is_file() else sorted(root.rglob("*.py"))
        for path in paths:
            failures.extend(check_file(path))
    for failure in failures:
        print(failure)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))

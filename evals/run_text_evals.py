"""Deterministic text evals for the local agent.

Usage (from the repo root):
    (cd backend && uv run python ../evals/run_text_evals.py)
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import UTC, datetime

from harness import (
    TEXT_CASES_PATH,
    TEXT_RESULTS_PATH,
    canonical,
    run_utterance,
    services,
)

GATES = {"cartMatch": 0.9, "clarificationRecall": 0.9, "clarificationPrecision": 0.9, "taskSuccess": 0.9}


@dataclass
class CaseResult:
    case_id: str
    cart_match: bool
    expected_clarification: bool
    clarified: bool
    unknown: bool
    expected_items: list[tuple[str, int, str]] = field(default_factory=list)
    actual_items: list[tuple[str, int, str]] = field(default_factory=list)

    @property
    def success(self) -> bool:
        return (
            self.cart_match
            and self.clarified == self.expected_clarification
            and not (self.unknown and not self.expected_clarification)
        )


def _load_cases() -> list[dict]:
    return [json.loads(line) for line in TEXT_CASES_PATH.read_text(encoding="utf-8").splitlines() if line]


def run() -> dict:
    agent, carts, mock = services()
    results: list[CaseResult] = []
    try:
        for case in _load_cases():
            actual, clarified, unknown = run_utterance(agent, carts, case)
            expected = canonical(case["expected"]["items"])
            results.append(
                CaseResult(
                    case_id=case["id"],
                    cart_match=actual == expected,
                    expected_clarification=bool(case["expected"].get("clarification", False)),
                    clarified=clarified,
                    unknown=unknown,
                    expected_items=expected,
                    actual_items=actual,
                )
            )
    finally:
        mock.stop()

    total = len(results)
    expected_clarifications = [result for result in results if result.expected_clarification]
    clarified = [result for result in results if result.clarified]
    true_clarifications = [result for result in clarified if result.expected_clarification]
    metrics = {
        "cases": total,
        "cartMatch": round(sum(result.cart_match for result in results) / total, 4),
        "clarificationRecall": round(
            sum(result.clarified for result in expected_clarifications)
            / max(len(expected_clarifications), 1),
            4,
        ),
        "clarificationPrecision": round(
            len(true_clarifications) / max(len(clarified), 1),
            4,
        ),
        "taskSuccess": round(sum(result.success for result in results) / total, 4),
    }
    failures = [
        {
            "id": result.case_id,
            "expected": result.expected_items,
            "actual": result.actual_items,
            "clarified": result.clarified,
            "unknown": result.unknown,
        }
        for result in results
        if not result.success
    ]
    return {
        "generatedAt": datetime.now(UTC).isoformat(),
        "agent": "local-deterministic-v0",
        "metrics": metrics,
        "gates": GATES,
        "failures": failures,
    }


def main() -> int:
    report = run()
    TEXT_RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    TEXT_RESULTS_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    metrics = report["metrics"]
    print("Text evals — local deterministic agent")
    for name, value in metrics.items():
        print(f"  {name:24s} {value}")
    for failure in report["failures"][:10]:
        print(f"   - {failure['id']}: expected {failure['expected']} got {failure['actual']}")
    failed = [name for name, gate in GATES.items() if float(metrics[name]) < float(gate)]
    if failed:
        print(f"GATE FAILED: {', '.join(failed)}")
        return 1
    print("All gates passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

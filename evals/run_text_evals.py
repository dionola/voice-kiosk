"""Deterministic text evals for the local agent.

Usage (from the repo root):
    (cd backend && uv run python ../evals/run_text_evals.py)
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from datetime import UTC, datetime

import harness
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
        # An out-of-menu request ("sushi") is correctly declined with an empty cart, so "unknown" is
        # informational only: a wrongly unrecognised in-menu item already fails the cart match.
        return self.cart_match and self.clarified == self.expected_clarification


def _load_cases() -> list[dict]:
    cases = [json.loads(line) for line in TEXT_CASES_PATH.read_text(encoding="utf-8").splitlines() if line]
    only = os.environ.get("EVAL_ONLY")  # comma-separated case ids, to re-run a few cases cheaply
    if only:
        return [case for case in cases if case["id"] in only.split(",")]
    # "live" cases need the model (the offline planner has no combo logic); skipped in CI
    return [case for case in cases if harness.LIVE or not case.get("live")]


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
    by_category: dict[str, list[bool]] = {}
    for result in results:
        by_category.setdefault(result.case_id.split("-")[0], []).append(result.success)
    metrics["byCategory"] = {
        name: f"{sum(flags)}/{len(flags)}" for name, flags in sorted(by_category.items())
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
        "agent": f"bedrock:{harness.MODEL_ID}" if harness.LIVE else "local-deterministic-v0",
        "usage": harness.METER.report() if harness.METER else None,
        "metrics": metrics,
        "gates": GATES,
        "failures": failures,
    }


def main() -> int:
    report = run()
    TEXT_RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    TEXT_RESULTS_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    metrics = report["metrics"]
    print(f"Text evals — {report['agent']}")
    for name, value in metrics.items():
        print(f"  {name:24s} {value}")
    if report.get("usage"):
        print(f"  usage                    {report['usage']}")
    for failure in report["failures"][:80]:
        print(f"   - {failure['id']}: expected {failure['expected']} got {failure['actual']}")
    failed = [name for name, gate in GATES.items() if float(metrics[name]) < float(gate)]
    if report.get("usage") and report["usage"]["errors"]:
        print(f"WARNING: {report['usage']['errors']} model call(s) failed; those cases fell back to the offline planner")
    if failed:
        print(f"GATE FAILED: {', '.join(failed)}")
        return 1
    print("All gates passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

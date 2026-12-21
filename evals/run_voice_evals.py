"""Simulated voice evals: ASR text -> agent cart, plus word error rate.

No audio/Transcribe credentials are needed. Each manifest line carries a
reference transcript and a simulated ASR hypothesis, so WER and cart quality are
measured deterministically. Production swaps the hypothesis source for
Transcribe output, keeping the same metrics.

Usage (from the repo root):
    (cd backend && uv run python ../evals/run_voice_evals.py)
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

import harness
from harness import VOICE_MANIFEST_PATH, VOICE_RESULTS_PATH, canonical, run_utterance, services
from kiosk.domain.menu.catalog import normalize

GATES = {"meanWer": 0.35, "cartMatch": 0.9, "clarificationRecall": 0.9}


def wer(reference: str, hypothesis: str) -> float:
    expected = normalize(reference).split()
    actual = normalize(hypothesis).split()
    if not expected:
        return 0.0 if not actual else 1.0
    previous = list(range(len(actual) + 1))
    for index, expected_word in enumerate(expected, start=1):
        current = [index]
        for position, actual_word in enumerate(actual, start=1):
            current.append(
                min(
                    previous[position] + 1,
                    current[position - 1] + 1,
                    previous[position - 1] + (expected_word != actual_word),
                )
            )
        previous = current
    return previous[-1] / len(expected)


def run() -> dict:
    cases = [json.loads(line) for line in VOICE_MANIFEST_PATH.read_text(encoding="utf-8").splitlines() if line]
    agent, carts, mock = services()
    results: list[dict] = []
    try:
        for case in cases:
            actual, clarified, unknown = run_utterance(
                agent,
                carts,
                {"utterance": case["hypothesis"], "expected": case["expected"]},
            )
            expected = canonical(case["expected"]["items"])
            results.append(
                {
                    "id": case["id"],
                    "wer": round(wer(case["reference"], case["hypothesis"]), 4),
                    "cartMatch": actual == expected,
                    "clarified": clarified,
                    "expectedClarification": bool(case["expected"].get("clarification", False)),
                    "actual": actual,
                }
            )
    finally:
        mock.stop()

    total = len(results)
    expected_clarifications = [item for item in results if item["expectedClarification"]]
    metrics = {
        "cases": total,
        "meanWer": round(sum(item["wer"] for item in results) / total, 4),
        "cartMatch": round(sum(item["cartMatch"] for item in results) / total, 4),
        "clarificationRecall": round(
            sum(item["clarified"] for item in expected_clarifications) / max(len(expected_clarifications), 1),
            4,
        ),
    }
    return {
        "usage": harness.METER.report() if harness.METER else None,
        "generatedAt": datetime.now(UTC).isoformat(),
        "provider": "simulated-asr-local",
        "metrics": metrics,
        "gates": GATES,
        "failures": [item for item in results if not item["cartMatch"]],
        "results": results,
    }


def main() -> int:
    report = run()
    VOICE_RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    VOICE_RESULTS_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    metrics = report["metrics"]
    print("Voice evals — simulated ASR through the local agent")
    for name, value in metrics.items():
        print(f"  {name:24s} {value}")
    if report.get("usage"):
        print(f"  usage                    {report['usage']}")
    for failure in report["failures"][:10]:
        print(f"   - {failure['id']}: wer={failure['wer']} got {failure['actual']}")
    failed = [
        name
        for name, gate in GATES.items()
        if (float(metrics[name]) > float(gate) if name == "meanWer" else float(metrics[name]) < float(gate))
    ]
    if failed:
        print(f"GATE FAILED: {', '.join(failed)}")
        return 1
    print("All gates passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

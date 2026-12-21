"""Real-audio voice evals: synthetic speech -> Amazon Transcribe streaming -> agent -> cart.

Pipeline (each stage is cached, so re-scoring is free):

  synth       evals/voice/real_cases.jsonl  --TTS-->  evals/voice/audio/<voice>/<id>.pcm
              (16 kHz mono signed 16-bit PCM, exactly what the kiosk posts to /v1/voice/transcribe)
  transcribe  audio  --Amazon Transcribe streaming (same function the API route uses)-->
              evals/voice/real_transcripts.json   (committed: the real ASR output)
  score       transcripts --agent--> cart; word error rate + end-to-end cart match

Voices: macOS `say` (free) and Amazon Polly (cents). There is no Filipino voice on either, so Taglish is
read by an Indonesian voice (Damayanti: Tagalog spelling is close to phonetic Malay/Indonesian) and by
English voices. This is synthetic speech, not real human Taglish; see docs/QUALITY.md for limits.

Usage (from the repo root, AWS profile `default`):
    cd backend
    uv run python ../evals/run_voice_real.py synth
    uv run python ../evals/run_voice_real.py transcribe        # real Transcribe, ~$0.02 per 50 clips
    EVAL_AGENT=bedrock uv run python ../evals/run_voice_real.py score   # real Nova
    uv run python ../evals/run_voice_real.py score             # offline agent, free, deterministic
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import harness
from harness import ROOT, canonical, run_utterance, services

ENGLISH = "--english" in sys.argv  # US English voices reading plain English orders
if ENGLISH:
    sys.argv.remove("--english")
CASES = ROOT / "evals" / "voice" / ("english_cases.jsonl" if ENGLISH else "real_cases.jsonl")
AUDIO = ROOT / "evals" / "voice" / ("audio-en" if ENGLISH else "audio")  # generated, not committed
TRANSCRIPTS = ROOT / "evals" / "voice" / ("english_transcripts.json" if ENGLISH else "real_transcripts.json")
RESULTS = ROOT / "evals" / "results"
REGION = os.environ.get("EVAL_REGION", "ap-southeast-1")
# (voice id, engine, [transcribe languages])
VOICES: dict[str, dict[str, Any]] = {
    "damayanti": {"engine": "say", "say": "Damayanti", "langs": ["tl-PH", "en-US"]},
    "samantha": {"engine": "say", "say": "Samantha", "langs": ["tl-PH", "en-US"]},
    "kajal": {"engine": "polly", "polly": "Kajal", "langs": ["tl-PH", "en-US"]},
}
if ENGLISH:
    VOICES = {
        "samantha": {"engine": "say", "say": "Samantha", "langs": ["en-US", "tl-PH", "auto"]},
        "joanna": {"engine": "polly", "polly": "Joanna", "langs": ["en-US"]},
        "matthew": {"engine": "polly", "polly": "Matthew", "langs": ["en-US"]},
    }
# Configurations the real agent (Nova) is run on; the rest are scored for WER only to bound cost.
AGENT_CONFIGS = [
    ("damayanti", "tl-PH"),
    ("samantha", "tl-PH"),
    ("samantha", "en-US"),
    ("kajal", "en-US"),
]
if ENGLISH:
    AGENT_CONFIGS = [("samantha", "en-US"), ("joanna", "en-US")]
GATES = {"meanWer": 0.65, "cartMatch": 0.35}  # regression floors measured on synthetic speech

NUMBERS = {
    "isa": "1", "isang": "1", "one": "1", "a": "1", "dalawa": "2", "dalawang": "2", "two": "2",
    "tatlo": "3", "tatlong": "3", "three": "3", "apat": "4", "four": "4", "lima": "5", "five": "5",
}  # fmt: skip


def load_cases() -> list[dict[str, Any]]:
    cases = [json.loads(line) for line in CASES.read_text(encoding="utf-8").splitlines() if line]
    only = os.environ.get("EVAL_ONLY")  # comma-separated case ids, to re-run a few cases cheaply
    return [c for c in cases if c["id"] in only.split(",")] if only else cases


def normalize(text: str) -> list[str]:
    """Lowercase, split hyphens/digits-with-units, fold number words (isang/one/1 -> 1), pc/piece/pcs -> pc."""
    text = re.sub(r"(\d)\s*-?\s*(pc|pcs|piece|pieces)\b", r"\1 pc", text.lower())
    words = re.sub(r"[^a-z0-9 ]+", " ", text.replace("-", " ")).split()
    folded = [NUMBERS.get(word, word) for word in words]
    return ["pc" if word in {"pcs", "piece", "pieces"} else word for word in folded]


def wer(reference: str, hypothesis: str) -> float:
    ref, hyp = normalize(reference), normalize(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    previous = list(range(len(hyp) + 1))
    for i, ref_word in enumerate(ref, start=1):
        current = [i]
        for j, hyp_word in enumerate(hyp, start=1):
            current.append(
                min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ref_word != hyp_word))
            )
        previous = current
    return previous[-1] / len(ref)


def _session() -> Any:
    import boto3

    return boto3.Session(profile_name=os.environ.get("AWS_PROFILE", "default"), region_name=REGION)


def synth() -> None:
    cases = load_cases()
    polly = _session().client("polly")
    chars = 0
    for voice, cfg in VOICES.items():
        folder = AUDIO / voice
        folder.mkdir(parents=True, exist_ok=True)
        for case in cases:
            target = folder / f"{case['id']}.pcm"
            if target.exists():
                continue
            if cfg["engine"] == "say":
                wav = folder / f"{case['id']}.wav"
                subprocess.run(  # noqa: S603 - fixed local TTS binary
                    ["say", "-v", cfg["say"], "-o", str(wav), "--data-format=LEI16@16000", case["spoken"]],  # noqa: S607
                    check=True,
                )
                data = wav.read_bytes()[44:]  # 16-bit mono PCM after the RIFF header
                wav.unlink()
                target.write_bytes(data)
            else:
                chars += len(case["spoken"])
                response = polly.synthesize_speech(
                    Text=case["spoken"], VoiceId=cfg["polly"], OutputFormat="pcm", SampleRate="16000",
                    Engine="neural",
                )  # fmt: skip
                target.write_bytes(response["AudioStream"].read())
    print(f"synth done; polly characters billed this run: {chars}")


def _load_transcripts() -> dict[str, Any]:
    if TRANSCRIPTS.exists():
        return json.loads(TRANSCRIPTS.read_text(encoding="utf-8"))
    return {"clips": {}, "transcribeSeconds": 0.0}


def transcribe() -> None:
    from kiosk.api.routers.voice import _transcribe  # the exact function behind /v1/voice/transcribe

    os.environ.setdefault("AWS_PROFILE", "default")
    store = _load_transcripts()
    cases = load_cases()
    for voice, cfg in VOICES.items():
        for lang in cfg["langs"]:
            for case in cases:
                key = f"{voice}/{lang}/{case['id']}"
                if key in store["clips"]:
                    continue
                pcm = (AUDIO / voice / f"{case['id']}.pcm").read_bytes()
                seconds = len(pcm) / 32000
                text = asyncio.run(_transcribe(pcm, lang, REGION))
                store["clips"][key] = {"text": text, "seconds": round(seconds, 2)}
                store["transcribeSeconds"] = round(store["transcribeSeconds"] + seconds, 2)
                print(f"{key}: {text!r}")
                TRANSCRIPTS.write_text(json.dumps(store, indent=2) + "\n", encoding="utf-8")
    cost = store["transcribeSeconds"] / 60 * 0.024
    print(f"total audio {store['transcribeSeconds']}s, Transcribe est. ${cost:.3f}")


def _score_config(
    voice: str, lang: str, cases: list[dict[str, Any]], store: dict[str, Any], run_agent: bool
) -> dict[str, Any]:
    rows: list[dict[str, Any]] = []
    agent = carts = mock = None
    if run_agent:
        agent, carts, mock = services()
    try:
        for case in cases:
            clip = store["clips"].get(f"{voice}/{lang}/{case['id']}")
            if clip is None:
                continue
            row: dict[str, Any] = {
                "id": case["id"],
                "reference": case["spoken"],
                "hypothesis": clip["text"],
                "wer": round(wer(case["spoken"], clip["text"]), 4),
            }
            if run_agent:
                actual, clarified, _ = run_utterance(
                    agent, carts, {"utterance": clip["text"], "initial_cart": case.get("initial_cart", [])}
                )
                expected = canonical(case["expected"]["items"])
                want_clarify = bool(case["expected"]["clarification"])
                alt = case["expected"].get("altItems")
                same = actual == expected or (alt is not None and actual == canonical(alt))
                match = same and (clarified or not want_clarify)
                row.update(cartMatch=match, actual=actual)
            rows.append(row)
    finally:
        if mock:
            mock.stop()
    out: dict[str, Any] = {
        "voice": voice,
        "lang": lang,
        "cases": len(rows),
        "meanWer": round(sum(r["wer"] for r in rows) / max(len(rows), 1), 4),
        "exactTranscript": round(sum(r["wer"] == 0 for r in rows) / max(len(rows), 1), 4),
        "rows": rows,
    }
    if run_agent:
        out["cartMatch"] = round(sum(bool(r["cartMatch"]) for r in rows) / max(len(rows), 1), 4)
    return out


def score() -> int:
    store = _load_transcripts()
    cases = load_cases()
    live = harness.LIVE
    configs = []
    for voice, cfg in VOICES.items():
        for lang in cfg["langs"]:
            run_agent = (voice, lang) in AGENT_CONFIGS
            configs.append(_score_config(voice, lang, cases, store, run_agent))
    report = {
        "generatedAt": datetime.now(UTC).isoformat(),
        "agent": "bedrock-nova" if live else "offline-planner",
        "transcribeSeconds": store["transcribeSeconds"],
        "transcribeEstimatedUsd": round(store["transcribeSeconds"] / 60 * 0.024, 3),
        "usage": harness.METER.report() if harness.METER else None,
        "gates": GATES,
        "configs": configs,
    }
    prefix = "voice-english" if ENGLISH else "voice-real"
    if os.environ.get("EVAL_ONLY"):
        prefix += "-partial"
    name = f"{prefix}-bedrock.json" if live else f"{prefix}-offline.json"
    (RESULTS / name).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"{'voice':10s} {'lang':6s} {'n':>3s} {'meanWER':>8s} {'exact':>6s} {'cart':>6s}")
    failed = False
    for cfgres in configs:
        cart = cfgres.get("cartMatch")
        print(
            f"{cfgres['voice']:10s} {cfgres['lang']:6s} {cfgres['cases']:3d} "
            f"{cfgres['meanWer']:8.3f} {cfgres['exactTranscript']:6.2f} "
            f"{'' if cart is None else format(cart, '6.2f')}"
        )
        if live and cart is not None and (cfgres["meanWer"] > GATES["meanWer"] or cart < GATES["cartMatch"]):
            failed = True
    if report["usage"]:
        print("nova usage:", report["usage"])
    print("GATE FAILED" if failed else "gates ok")
    return 1 if failed else 0


def main() -> int:
    stage = sys.argv[1] if len(sys.argv) > 1 else "score"
    if stage == "synth":
        synth()
    elif stage == "transcribe":
        transcribe()
    elif stage == "score":
        return score()
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

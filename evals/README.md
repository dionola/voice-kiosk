# Evals

The eval suite is the part that makes the agent claims measurable.

```text
evals/
  text/
    cases.jsonl          # utterance + expected mutations/cart/clarification
    README.md            # schema and labelling rules
  voice/
    manifest.json        # audio path + reference transcript + expected cart
    README.md            # recording guide
  baseline/
    run_v1.py            # runs the tagged v1 OpenAI flow on the same cases
  results/
    summary.md           # before/after table used by the README
    <date>-<sha>.json    # one machine-readable run
```

## Metrics

- **Cart exact match:** canonical item ids, quantities, option ids and notes.
- **Mutation tool F1:** precision/recall over required mutation calls; read-only exploration is ignored.
- **Clarification recall/precision:** asks when ambiguous, does not ask when clear.
- **Task success:** cart match with no invalid tool call.
- **Latency and cost:** p50/p95, tokens, USD per order.
- **Voice WER:** normalised word error rate per utterance, plus end-to-end cart match.

## CI

Text evals run on changes to the agent, tools, prompt or dataset. Voice evals run on voice-path changes
and nightly, with a budget guard. Fork PRs run deterministic tests, not live Bedrock.

The baseline (v1) result is frozen and committed because the old model/API may not be reproducible
forever. The v1 runner is kept for provenance and can be re-run with an OpenAI key.

## Real-audio voice eval

`run_voice_real.py` (synth, transcribe, score) runs synthetic speech through Amazon Transcribe streaming and
the agent; see "Real-audio voice evals" in `docs/QUALITY.md` for results and limits. Cases are in
`voice/real_cases.jsonl`, the committed real ASR output in `voice/real_transcripts.json`. Generated audio goes
to `voice/audio/` (git-ignored, ~5 MB; the clips are not committed because macOS voices cannot be reproduced
in CI).

`run_voice_real.py ... --english` runs the English-only set (`voice/english_cases.jsonl`, US English voices).

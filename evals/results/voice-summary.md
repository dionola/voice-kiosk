# Voice eval results

Provider: simulated ASR (reference + hypothesis transcripts); no audio or AWS credentials.

| Date | Cases | Mean WER | Cart match | Clarification recall |
|---|---|---|---|---|
| 2026-12-05 | 14 | 13.7% | 100% | 100% |

The browser voice adapter (`@kiosk/voice`) uses SpeechRecognition/speechSynthesis locally. Real
Transcribe `tl-PH` + Polly results will replace this table once AWS is available.

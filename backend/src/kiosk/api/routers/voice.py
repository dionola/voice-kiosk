"""Speech to text: the kiosk posts 16 kHz mono PCM; Amazon Transcribe returns the words."""

from __future__ import annotations

import asyncio
from typing import Annotated, Any

from amazon_transcribe.client import TranscribeStreamingClient
from amazon_transcribe.handlers import TranscriptResultStreamHandler
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from kiosk.adapters.dynamodb.ai_budget import AiBudget
from kiosk.api.deps import get_ai_budget
from kiosk.api.rate_limit import rate_limited

router = APIRouter(prefix="/v1/voice", tags=["voice"])

MAX_BYTES = 16_000 * 2 * 15  # 15 seconds of 16-bit audio
CHUNK = 32_000
LANGUAGES = {"tl-PH", "en-US", "auto"}  # Transcribe streaming has no en-PH
AUTO_OPTIONS = ["en-US", "tl-PH"]


class Transcript(BaseModel):
    text: str


class _Collect(TranscriptResultStreamHandler):
    """Gathers the final (non-partial) transcript segments."""

    def __init__(self, stream: Any) -> None:
        super().__init__(stream)
        self.parts: list[str] = []

    async def handle_transcript_event(self, event: Any) -> None:
        for result in event.transcript.results:
            if not result.is_partial and result.alternatives:
                self.parts.append(result.alternatives[0].transcript)


async def _send(stream: Any, audio: bytes) -> None:
    for start in range(0, len(audio), CHUNK):
        await stream.input_stream.send_audio_event(audio_chunk=audio[start : start + CHUNK])
    await stream.input_stream.end_stream()


async def _transcribe(audio: bytes, language: str, region: str) -> str:
    client = TranscribeStreamingClient(region=region)
    if language == "auto":  # let Transcribe pick between English and Tagalog per utterance
        stream = await client.start_stream_transcription(
            language_code=None,  # type: ignore[arg-type]
            media_sample_rate_hz=16000,
            media_encoding="pcm",
            identify_language=True,
            language_options=AUTO_OPTIONS,
            preferred_language="tl-PH",
        )
    else:
        stream = await client.start_stream_transcription(
            language_code=language, media_sample_rate_hz=16000, media_encoding="pcm"
        )
    handler = _Collect(stream.output_stream)
    await asyncio.gather(_send(stream, audio), handler.handle_events())  # type: ignore[no-untyped-call]
    return " ".join(handler.parts).strip()


@router.post(
    "/transcribe", response_model=Transcript, dependencies=[Depends(rate_limited("voice"))]
)
async def transcribe(
    request: Request,
    budget: Annotated[AiBudget, Depends(get_ai_budget)],
    lang: Annotated[str, Query()] = "tl-PH",
) -> Transcript:
    """Transcribe one utterance. Body is raw signed 16-bit little-endian PCM at 16 kHz, mono."""
    if lang not in LANGUAGES:
        raise HTTPException(status_code=422, detail="Unsupported language")
    audio = await request.body()
    if len(audio) < 3200:
        return Transcript(text="")
    if len(audio) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Audio too long")
    if not budget.available():
        raise HTTPException(
            status_code=429,
            detail="Voice ordering is resting until next month. Please type or use the touch menu.",
        )
    budget.record_voice(len(audio))  # before the call: a failed stream is still billed
    region = request.app.state.settings.aws_region
    return Transcript(text=await _transcribe(audio, lang, region))

"""Voice transcription route: validation and the Transcribe streaming wrapper (faked)."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from kiosk.api.routers import voice

PCM = b"\x00\x01" * 4000  # 8000 bytes, above the 3200-byte minimum


def test_rejects_unsupported_language(client: TestClient) -> None:
    response = client.post("/v1/voice/transcribe?lang=fr-FR", content=PCM)
    assert response.status_code == 422


def test_tiny_audio_returns_empty_text(client: TestClient) -> None:
    response = client.post("/v1/voice/transcribe", content=b"\x00" * 100)
    assert response.json() == {"text": ""}


def test_too_long_audio_is_rejected(client: TestClient) -> None:
    response = client.post("/v1/voice/transcribe", content=b"\x00" * (voice.MAX_BYTES + 1))
    assert response.status_code == 413


def test_transcribes_with_the_configured_region(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict[str, Any] = {}

    async def fake(audio: bytes, language: str, region: str) -> str:
        seen.update(size=len(audio), language=language, region=region)
        return "dalawang chickenjoy"

    monkeypatch.setattr(voice, "_transcribe", fake)
    response = client.post("/v1/voice/transcribe?lang=en-US", content=PCM)

    assert response.json() == {"text": "dalawang chickenjoy"}
    assert seen == {"size": len(PCM), "language": "en-US", "region": "ap-southeast-1"}


def test_streaming_wrapper_chunks_audio_and_joins_final_segments(  # noqa: C901 - nested fakes
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sent: list[int] = []
    ended: list[bool] = []

    class Input:
        async def send_audio_event(self, audio_chunk: bytes) -> None:
            sent.append(len(audio_chunk))

        async def end_stream(self) -> None:
            ended.append(True)

    def result(text: str, *, partial: bool) -> SimpleNamespace:
        return SimpleNamespace(is_partial=partial, alternatives=[SimpleNamespace(transcript=text)])

    class Output:
        pass

    class FakeHandler(voice._Collect):
        async def handle_events(self) -> None:
            event = SimpleNamespace(
                transcript=SimpleNamespace(
                    results=[
                        result("chick", partial=True),
                        result("two chickenjoy", partial=False),
                        SimpleNamespace(is_partial=False, alternatives=[]),
                        result("and fries", partial=False),
                    ]
                )
            )
            await self.handle_transcript_event(event)

    class FakeClient:
        def __init__(self, region: str) -> None:
            assert region == "ap-southeast-1"

        async def start_stream_transcription(self, **kwargs: Any) -> SimpleNamespace:
            assert kwargs["media_sample_rate_hz"] == 16000
            return SimpleNamespace(input_stream=Input(), output_stream=Output())

    monkeypatch.setattr(voice, "TranscribeStreamingClient", FakeClient)
    monkeypatch.setattr(voice, "_Collect", FakeHandler)

    audio = b"\x00" * (voice.CHUNK * 2 + 10)
    text = asyncio.run(voice._transcribe(audio, "en-US", "ap-southeast-1"))

    assert text == "two chickenjoy and fries"
    assert sent == [voice.CHUNK, voice.CHUNK, 10]
    assert ended == [True]


def test_auto_language_uses_transcribe_language_identification(  # noqa: C901 - nested fakes
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, Any] = {}

    class Input:
        async def send_audio_event(self, audio_chunk: bytes) -> None:
            return None

        async def end_stream(self) -> None:
            return None

    class FakeHandler(voice._Collect):
        async def handle_events(self) -> None:
            return None

    class FakeClient:
        def __init__(self, region: str) -> None:
            pass

        async def start_stream_transcription(self, **kwargs: Any) -> SimpleNamespace:
            seen.update(kwargs)
            return SimpleNamespace(input_stream=Input(), output_stream=SimpleNamespace())

    monkeypatch.setattr(voice, "TranscribeStreamingClient", FakeClient)
    monkeypatch.setattr(voice, "_Collect", FakeHandler)
    asyncio.run(voice._transcribe(b"\x00" * 100, "auto", "ap-southeast-1"))

    assert seen["identify_language"] is True
    assert seen["language_code"] is None
    assert seen["language_options"] == ["en-US", "tl-PH"]

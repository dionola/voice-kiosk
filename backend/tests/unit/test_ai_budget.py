"""The monthly AI budget: counted in dollars, enforced on chat and voice."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from boto3.dynamodb.table import TableResource
from fastapi.testclient import TestClient

from kiosk.adapters.clock import FixedClock
from kiosk.adapters.dynamodb.ai_budget import AiBudget
from kiosk.adapters.dynamodb.menu_repository import MenuRepository
from kiosk.adapters.dynamodb.table import get_table
from kiosk.api import deps
from kiosk.api.routers import voice
from kiosk.config import get_settings
from kiosk.domain.agent.llm import LlmAgent
from kiosk.handlers.api import create_app

PCM = b"\x00\x01" * 16_000


@pytest.fixture(autouse=True)
def _reset() -> Iterator[None]:
    yield
    get_settings.cache_clear()


@pytest.fixture
def clock() -> FixedClock:
    return FixedClock(datetime(2026, 12, 22, 3, 0, tzinfo=UTC))


@pytest.fixture
def budget(table: TableResource, clock: FixedClock) -> AiBudget:
    return AiBudget(table, get_settings(), clock)


def test_costs_add_up_by_feature(budget: AiBudget) -> None:
    budget.record_chat(1_000_000, 100_000)  # $0.41 + $0.339
    budget.record_voice(32_000 * 2)  # 2 seconds, billed as 15
    budget.record_voice(32_000 * 20)
    status = budget.status()
    assert status.by_feature["chat"] == pytest.approx(0.749)
    assert status.by_feature["voice"] == pytest.approx(35 * 0.0001667, abs=2e-6)
    assert status.spent_usd == pytest.approx(0.749 + 35 * 0.0001667, abs=2e-6)
    assert status.available


def test_budget_stops_at_the_limit_and_resets_next_month(
    budget: AiBudget, clock: FixedClock
) -> None:
    budget.set_limit(0.41)
    assert budget.available()
    budget.record_chat(1_000_000, 0)
    assert not budget.available()
    budget.set_limit(0.5)  # raising it turns AI back on at once
    assert budget.available()
    budget.set_limit(0.41)
    # 31 Dec 17:00 UTC is already January in Manila
    clock.set(datetime(2026, 12, 31, 17, 0, tzinfo=UTC))
    assert budget.month() == "2027-01"
    assert budget.available()


def test_zero_turns_ai_off_and_bad_limits_are_refused(budget: AiBudget) -> None:
    budget.set_limit(0)
    assert not budget.available()
    for bad in (-1, 1001, float("nan")):
        with pytest.raises(ValueError, match="between 0 and 1000"):
            budget.set_limit(bad)


def test_ai_is_off_when_the_counter_cannot_be_read(clock: FixedClock) -> None:
    class Down:
        def get_item(self, **_: Any) -> None:
            raise RuntimeError("dynamodb down")

    assert not AiBudget(Down(), get_settings(), clock).available()


class FakeBedrock:
    def __init__(self) -> None:
        self.calls = 0

    def converse(self, **_: Any) -> dict[str, Any]:
        self.calls += 1
        return {
            "output": {"message": {"role": "assistant", "content": [{"text": "Hello!"}]}},
            "stopReason": "end_turn",
            "usage": {"inputTokens": 1000, "outputTokens": 10},
        }


def test_chat_is_counted_then_falls_back_to_the_built_in_parser(
    seeded: MenuRepository, monkeypatch: pytest.MonkeyPatch, clock: FixedClock
) -> None:
    monkeypatch.setenv("AGENT_PROVIDER", "bedrock")
    get_settings.cache_clear()
    fake = FakeBedrock()
    monkeypatch.setattr(LlmAgent, "_bedrock", lambda _self: fake)
    LlmAgent._cache.clear()
    app = create_app()
    app.dependency_overrides[deps.get_clock] = lambda: clock
    budget = AiBudget(get_table(), get_settings(), clock)
    with TestClient(app) as client:
        body = {"sessionId": client.post("/v1/sessions").json()["sessionId"], "message": "hi"}
        assert client.post("/v1/agent/chat", json=body).status_code == 200
        assert fake.calls == 1
        assert budget.status().spent_usd == pytest.approx(0.000444)

        budget.set_limit(0.0001)
        reply = client.post("/v1/agent/chat", json={**body, "message": "2 yumburger"})
        assert fake.calls == 1  # no model call
        assert "added 2 x Yumburger" in reply.json()["message"]


def test_voice_is_counted_then_refused(
    seeded: MenuRepository, monkeypatch: pytest.MonkeyPatch, clock: FixedClock
) -> None:
    calls: list[int] = []

    async def fake(audio: bytes, _language: str, _region: str) -> str:
        calls.append(len(audio))
        return "two yumburger"

    monkeypatch.setattr(voice, "_transcribe", fake)
    app = create_app()
    app.dependency_overrides[deps.get_clock] = lambda: clock
    budget = AiBudget(get_table(), get_settings(), clock)
    with TestClient(app) as client:
        assert client.post("/v1/voice/transcribe", content=PCM).json() == {"text": "two yumburger"}
        assert budget.status().by_feature["voice"] == pytest.approx(0.0025, abs=1e-5)
        budget.set_limit(0.001)
        refused = client.post("/v1/voice/transcribe", content=PCM)
    assert refused.status_code == 429
    assert "next month" in refused.json()["error"]["message"]
    assert len(calls) == 1

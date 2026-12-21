"""Abuse limits on the endpoints that cost money."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from boto3.dynamodb.table import TableResource
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

from kiosk.adapters.clock import FixedClock
from kiosk.adapters.dynamodb.menu_repository import MenuRepository
from kiosk.api import deps
from kiosk.api.rate_limit import DAY, Limits, check, client_ip
from kiosk.config import get_settings
from kiosk.handlers.api import create_app

NOW = int(datetime(2026, 12, 21, 3, 0, tzinfo=UTC).timestamp())


def _request(forwarded: str | None = None, peer: str = "9.9.9.9") -> Request:
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    return Request({"type": "http", "headers": headers, "client": (peer, 1)})


def test_client_ip_is_the_viewer_behind_one_trusted_hop() -> None:
    assert client_ip(_request("1.1.1.1, 2.2.2.2")) == "1.1.1.1"


def test_client_ip_ignores_a_forged_prefix() -> None:
    assert client_ip(_request("6.6.6.6, 1.1.1.1, 2.2.2.2")) == "1.1.1.1"


def test_client_ip_with_a_single_entry_and_without_the_header() -> None:
    assert client_ip(_request("3.3.3.3")) == "3.3.3.3"
    assert client_ip(_request(None, peer="8.8.8.8")) == "8.8.8.8"


def test_minute_limit_blocks_then_resets_next_minute(table: TableResource) -> None:
    limits = Limits(per_ip_minute=2, per_ip_hour=100, per_day=100)
    check("chat", "1.1.1.1", limits, NOW, table)
    check("chat", "1.1.1.1", limits, NOW + 1, table)
    with pytest.raises(HTTPException) as blocked:
        check("chat", "1.1.1.1", limits, NOW + 2, table)
    assert blocked.value.status_code == 429
    assert blocked.value.headers is not None
    assert "Retry-After" in blocked.value.headers
    check("chat", "1.1.1.1", limits, NOW + 61, table)


def test_other_ips_are_not_affected(table: TableResource) -> None:
    limits = Limits(per_ip_minute=1, per_ip_hour=100, per_day=100)
    check("chat", "1.1.1.1", limits, NOW, table)
    check("chat", "2.2.2.2", limits, NOW, table)


def test_hour_limit(table: TableResource) -> None:
    limits = Limits(per_ip_minute=100, per_ip_hour=3, per_day=100)
    for i in range(3):
        check("chat", "1.1.1.1", limits, NOW + i * 120, table)
    with pytest.raises(HTTPException) as blocked:
        check("chat", "1.1.1.1", limits, NOW + 600, table)
    assert blocked.value.status_code == 429


def test_global_daily_cap_applies_across_ips_and_resets_tomorrow(table: TableResource) -> None:
    limits = Limits(per_ip_minute=100, per_ip_hour=100, per_day=2)
    check("chat", "1.1.1.1", limits, NOW, table)
    check("chat", "2.2.2.2", limits, NOW, table)
    with pytest.raises(HTTPException) as blocked:
        check("chat", "3.3.3.3", limits, NOW, table)
    assert "daily limit" in blocked.value.detail
    check("chat", "3.3.3.3", limits, NOW + DAY, table)


def test_refused_requests_do_not_use_up_the_daily_cap(table: TableResource) -> None:
    limits = Limits(per_ip_minute=1, per_ip_hour=100, per_day=2)
    check("chat", "1.1.1.1", limits, NOW, table)
    for _ in range(5):
        with pytest.raises(HTTPException):
            check("chat", "1.1.1.1", limits, NOW, table)
    check("chat", "2.2.2.2", limits, NOW, table)  # still one slot left


def test_chat_endpoint_returns_a_friendly_429(
    seeded: MenuRepository, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    monkeypatch.setenv("RATE_CHAT_PER_IP_MINUTE", "2")
    get_settings.cache_clear()
    app = create_app()
    app.dependency_overrides[deps.get_clock] = lambda: FixedClock(datetime.fromtimestamp(NOW, UTC))
    with TestClient(app) as client:
        session = client.post("/v1/sessions").json()["sessionId"]
        body = {"sessionId": session, "message": "2 yumburger"}
        headers = {"x-forwarded-for": "4.4.4.4, 10.0.0.1"}
        assert client.post("/v1/agent/chat", json=body, headers=headers).status_code == 200
        assert client.post("/v1/agent/chat", json=body, headers=headers).status_code == 200
        blocked = client.post("/v1/agent/chat", json=body, headers=headers)
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "RATE_LIMITED"
        assert "wait" in blocked.json()["error"]["message"]
        assert blocked.headers["retry-after"]
        other = {"x-forwarded-for": "5.5.5.5, 10.0.0.1"}
        assert client.post("/v1/agent/chat", json=body, headers=other).status_code == 200


def test_voice_endpoint_is_limited_too(
    seeded: MenuRepository, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    monkeypatch.setenv("RATE_VOICE_PER_IP_MINUTE", "1")
    get_settings.cache_clear()
    app = create_app()
    app.dependency_overrides[deps.get_clock] = lambda: FixedClock(datetime.fromtimestamp(NOW, UTC))
    with TestClient(app) as client:
        assert client.post("/v1/voice/transcribe", content=b"\x00" * 100).status_code == 200
        assert client.post("/v1/voice/transcribe", content=b"\x00" * 100).status_code == 429


@pytest.fixture(autouse=True)
def _reset() -> Iterator[None]:
    yield
    get_settings.cache_clear()

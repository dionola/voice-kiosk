"""Clock abstraction so tests can freeze time."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Protocol
from zoneinfo import ZoneInfo


class Clock(Protocol):
    """Anything that can tell the service what time it is."""

    def now(self) -> datetime: ...


class SystemClock:
    """UTC now in production."""

    def now(self) -> datetime:
        return datetime.now(UTC)


class FixedClock:
    """Deterministic clock for tests and replay."""

    def __init__(self, value: datetime) -> None:
        self._value = value

    def now(self) -> datetime:
        return self._value

    def set(self, value: datetime) -> None:
        self._value = value


def business_date(now: datetime, timezone_name: str) -> str:
    """The branch's local calendar date (Asia/Manila by default)."""
    return now.astimezone(ZoneInfo(timezone_name)).date().isoformat()

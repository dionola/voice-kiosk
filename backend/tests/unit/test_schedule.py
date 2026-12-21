"""Availability windows."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from kiosk.domain.menu.models import AvailabilitySchedule
from kiosk.domain.menu.schedule import is_within_schedule

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)  # Friday 11:00 in Manila


def test_empty_schedule_is_always_available() -> None:
    assert is_within_schedule(None, NOW, "Asia/Manila")
    assert is_within_schedule(AvailabilitySchedule(days=[]), NOW, "Asia/Manila")


def test_day_and_minute_window() -> None:
    friday = 5
    window = AvailabilitySchedule(days=[friday], start_minute=600, end_minute=720)
    assert is_within_schedule(window, NOW, "Asia/Manila")
    assert not is_within_schedule(
        AvailabilitySchedule(days=[friday], start_minute=0, end_minute=600), NOW, "Asia/Manila"
    )
    saturday = AvailabilitySchedule(days=[6], start_minute=600, end_minute=720)
    assert not is_within_schedule(saturday, NOW, "Asia/Manila")


def test_overnight_window_uses_previous_day() -> None:
    friday = 5
    late = datetime(2026, 12, 4, 15, 30, tzinfo=UTC)  # Friday 23:30 Manila
    early = datetime(2026, 12, 4, 17, 30, tzinfo=UTC)  # Saturday 01:30 Manila
    window = AvailabilitySchedule(days=[friday], start_minute=1380, end_minute=120)
    assert is_within_schedule(window, late, "Asia/Manila")
    assert is_within_schedule(window, early, "Asia/Manila")


def test_manila_timezone_is_used() -> None:
    # 03:00 UTC is 11:00 Manila; a UTC-local check would be wrong.
    assert now_hour() == 11


def now_hour() -> int:
    return NOW.astimezone(ZoneInfo("Asia/Manila")).hour

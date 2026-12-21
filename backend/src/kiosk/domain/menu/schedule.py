"""Item availability windows in the branch timezone."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from kiosk.domain.menu.models import AvailabilitySchedule


def is_within_schedule(
    schedule: AvailabilitySchedule | None,
    now: datetime,
    timezone_name: str,
) -> bool:
    """Empty days means always available. Windows may cross midnight."""
    if schedule is None or not schedule.days:
        return True
    local = now.astimezone(ZoneInfo(timezone_name))
    minute = local.hour * 60 + local.minute
    today = (local.weekday() + 1) % 7
    if schedule.start_minute <= schedule.end_minute:
        return today in schedule.days and schedule.start_minute <= minute < schedule.end_minute
    if today in schedule.days and minute >= schedule.start_minute:
        return True
    yesterday = (today - 1) % 7
    return yesterday in schedule.days and minute < schedule.end_minute

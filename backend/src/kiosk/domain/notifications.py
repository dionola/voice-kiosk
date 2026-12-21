"""SMS notifications behind a provider interface."""

from __future__ import annotations

from datetime import datetime
from typing import Protocol

from kiosk.adapters.ids import new_id
from kiosk.domain.base import CamelModel


class Notification(CamelModel):
    id: str
    channel: str = "sms"
    to_masked: str
    status: str
    provider: str
    message: str
    sent_at: datetime


class SmsProvider(Protocol):
    def send(self, phone: str, message: str, now: datetime) -> Notification: ...


def mask_phone(phone: str) -> str:
    digits = "".join(character for character in phone if character.isdigit())
    return f"••••{digits[-4:]}" if len(digits) >= 4 else "••••"


class FakeSmsProvider:
    """Local provider: records the message instead of sending it."""

    def send(self, phone: str, message: str, now: datetime) -> Notification:
        return Notification(
            id=new_id("sms"),
            to_masked=mask_phone(phone),
            status="sent",
            provider="fake",
            message=message,
            sent_at=now,
        )

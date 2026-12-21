"""Audit entry shape shared by the service and its store."""

from __future__ import annotations

from datetime import datetime

from kiosk.domain.base import CamelModel


class AuditRecord(CamelModel):
    order_id: str
    business_date: str
    event: str
    actor_id: str
    actor_role: str
    occurred_at: datetime
    from_status: str | None = None
    to_status: str | None = None
    reason: str | None = None

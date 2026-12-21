"""Shift (X/Z reading) models."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum

from kiosk.domain.base import CamelModel


class ShiftStatus(StrEnum):
    OPEN = "open"
    CLOSED = "closed"


class Shift(CamelModel):
    id: str
    branch_id: str
    opened_at: datetime
    opened_by: str
    opening_float: int = 0
    closed_at: datetime | None = None
    closed_by: str | None = None
    counted_cash: int | None = None
    expected_cash: int | None = None
    variance: int | None = None
    status: ShiftStatus = ShiftStatus.OPEN


class ShiftSummary(CamelModel):
    shift: Shift
    order_count: int
    gross_sales: int
    cash_sales: int
    digital_sales: int

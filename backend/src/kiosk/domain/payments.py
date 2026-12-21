"""Counter payments: cash/ewallet tenders, change, and receipt data."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum

from pydantic import Field

from kiosk.adapters.ids import new_id
from kiosk.domain.base import CamelModel
from kiosk.domain.errors import ValidationError


class PaymentMethod(StrEnum):
    CASH = "cash"
    GCASH = "gcash"
    MAYA = "maya"
    OTHER = "other"


class PaymentTender(CamelModel):
    method: PaymentMethod
    amount: int = Field(gt=0)
    tendered: int | None = None
    reference: str | None = None


class Payment(CamelModel):
    id: str
    method: PaymentMethod
    amount: int
    tendered: int
    change: int
    reference: str | None = None
    created_at: datetime


def _to_payment(tender: PaymentTender, now: datetime) -> Payment:
    tendered = tender.amount if tender.tendered is None else tender.tendered
    if tender.method is not PaymentMethod.CASH and tendered != tender.amount:
        raise ValidationError("E-wallet tenders cannot overpay", method=tender.method)
    if tendered < tender.amount:
        raise ValidationError("Tendered amount is below the applied amount")
    return Payment(
        id=new_id("pay"),
        method=tender.method,
        amount=tender.amount,
        tendered=tendered,
        change=tendered - tender.amount,
        reference=tender.reference,
        created_at=now,
    )


def build_payments(
    tenders: list[PaymentTender],
    total: int,
    now: datetime,
) -> list[Payment]:
    """Validate tender totals and compute cash change."""
    if not tenders:
        raise ValidationError("At least one tender is required")
    applied = sum(tender.amount for tender in tenders)
    if applied != total:
        raise ValidationError(
            "Tender total must equal the order total",
            expected=total,
            received=applied,
        )
    return [_to_payment(tender, now) for tender in tenders]

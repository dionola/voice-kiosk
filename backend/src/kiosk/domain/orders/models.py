"""Order snapshot. The priced line snapshot is intentionally immutable."""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum

from pydantic import Field

from kiosk.domain.base import CamelModel
from kiosk.domain.discounts import DiscountGrant
from kiosk.domain.notifications import Notification
from kiosk.domain.payments import Payment
from kiosk.domain.pricing import PriceBreakdown, PricedLine


class OrderStatus(StrEnum):
    PLACED = "placed"
    PREPARING = "preparing"
    READY = "ready"
    SERVED = "served"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class PaymentStatus(StrEnum):
    UNPAID = "unpaid"
    PAID = "paid"
    REFUNDED = "refunded"
    VOIDED = "voided"


class OrderType(StrEnum):
    DINE_IN = "dine-in"
    TAKE_OUT = "take-out"


class OrderSource(StrEnum):
    KIOSK = "kiosk"
    PHONE = "phone"
    POS = "pos"
    AGENT = "agent"


class OrderEvent(StrEnum):
    START_PREPARING = "start_preparing"
    MARK_READY = "mark_ready"
    MARK_SERVED = "mark_served"
    COMPLETE = "complete"
    CANCEL = "cancel"
    PAY = "pay"
    REFUND = "refund"
    VOID = "void"


class Order(CamelModel):
    order_id: str
    order_number: int = Field(ge=1)
    order_number_display: str
    branch_id: str
    session_id: str
    status: OrderStatus = OrderStatus.PLACED
    payment_status: PaymentStatus = PaymentStatus.UNPAID
    order_type: OrderType
    source: OrderSource
    table_id: str | None = None
    business_date: str
    pricing: PriceBreakdown
    discount: DiscountGrant | None = None
    payments: list[Payment] = Field(default_factory=list)
    notifications: list[Notification] = Field(default_factory=list)
    customer_phone: str | None = None
    sms_consent: bool = False
    pay_later_allowed: bool = False
    cancel_reason: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int = Field(default=1, ge=1)
    correlation_id: str
    request_hash: str
    idempotency_key_hash: str

    @property
    def lines(self) -> list[PricedLine]:
        """Convenience access to the priced line snapshot."""
        return self.pricing.lines

"""Shared test objects."""

from __future__ import annotations

from datetime import UTC, datetime

from kiosk.domain.orders.models import (
    Order,
    OrderSource,
    OrderStatus,
    OrderType,
    PaymentStatus,
)
from kiosk.domain.orders.state_machine import Actor, Role
from kiosk.domain.pricing import PriceBreakdown, PricedLine

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)


def make_actor(role: Role = Role.CASHIER) -> Actor:
    return Actor(id=f"{role.value}-1", role=role)


def make_order(
    status: OrderStatus = OrderStatus.PLACED,
    payment_status: PaymentStatus = PaymentStatus.UNPAID,
    pay_later_allowed: bool = False,
) -> Order:
    line = PricedLine(
        line_id="line_1",
        item_id="1-pc-chickenjoy",
        name="1-pc. Chickenjoy",
        quantity=1,
        unit_price=8500,
        line_total=8500,
    )
    pricing = PriceBreakdown(
        subtotal=8500,
        vatable_sale=7589,
        vat_exempt_sale=0,
        vat_amount=911,
        discount=0,
        total=8500,
        lines=[line],
    )
    return Order(
        order_id="ord_test",
        order_number=1,
        order_number_display="001",
        branch_id="demo",
        session_id="sess_test",
        status=status,
        payment_status=payment_status,
        order_type=OrderType.DINE_IN,
        source=OrderSource.KIOSK,
        business_date="2026-12-04",
        pricing=pricing,
        pay_later_allowed=pay_later_allowed,
        created_at=NOW,
        updated_at=NOW,
        version=1,
        correlation_id="req_test",
        request_hash="request-hash",
        idempotency_key_hash="key-hash",
    )

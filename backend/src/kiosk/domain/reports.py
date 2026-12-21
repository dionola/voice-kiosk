"""Daily sales aggregation used by the manager report."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from kiosk.domain.base import CamelModel
from kiosk.domain.orders.models import Order, OrderStatus, PaymentStatus
from kiosk.domain.pricing import PricedLine


class PaymentTotal(CamelModel):
    method: str
    amount: int


class ItemTotal(CamelModel):
    item_id: str
    name: str
    quantity: int
    total: int


class DailyReport(CamelModel):
    business_date: str
    order_count: int
    cancelled_count: int
    gross_sales: int
    discounts: int
    vat: int
    total: int
    refunds: int
    payments: list[PaymentTotal]
    items: list[ItemTotal]


@dataclass
class _Totals:
    orders: int = 0
    cancelled: int = 0
    gross: int = 0
    discounts: int = 0
    vat: int = 0
    total: int = 0
    refunds: int = 0


def _record_order(totals: _Totals, order: Order) -> None:
    """Add one sold order's money to the running totals."""
    totals.orders += 1
    totals.gross += order.pricing.subtotal
    totals.discounts += order.pricing.discount
    totals.vat += order.pricing.vat_amount
    totals.total += order.pricing.total
    if order.payment_status is PaymentStatus.REFUNDED:
        totals.refunds += order.pricing.total


def _add_payments(payments: dict[str, int], order: Order) -> None:
    for payment in order.payments:
        payments[payment.method.value] += payment.amount


def _add_line(items: dict[str, ItemTotal], line: PricedLine) -> None:
    current = items.get(line.item_id)
    if current is None:
        items[line.item_id] = ItemTotal(
            item_id=line.item_id,
            name=line.name,
            quantity=line.quantity,
            total=line.line_total,
        )
        return
    items[line.item_id] = current.model_copy(
        update={
            "quantity": current.quantity + line.quantity,
            "total": current.total + line.line_total,
        }
    )


def build_daily_report(business_date: str, orders: list[Order]) -> DailyReport:
    """Aggregate one business day. Cancelled orders are counted, not sold."""
    totals = _Totals()
    payments: dict[str, int] = defaultdict(int)
    items: dict[str, ItemTotal] = {}
    for order in orders:
        if order.status is OrderStatus.CANCELLED:
            totals.cancelled += 1
            continue
        _record_order(totals, order)
        _add_payments(payments, order)
        for line in order.pricing.lines:
            _add_line(items, line)
    return DailyReport(
        business_date=business_date,
        order_count=totals.orders,
        cancelled_count=totals.cancelled,
        gross_sales=totals.gross,
        discounts=totals.discounts,
        vat=totals.vat,
        total=totals.total,
        refunds=totals.refunds,
        payments=[
            PaymentTotal(method=method, amount=amount)
            for method, amount in sorted(payments.items())
        ],
        items=sorted(items.values(), key=lambda item: (-item.quantity, item.name)),
    )

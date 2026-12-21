"""Daily report aggregation."""

from __future__ import annotations

from datetime import UTC, datetime

from kiosk.domain.orders.models import OrderStatus, PaymentStatus
from kiosk.domain.payments import Payment, PaymentMethod
from kiosk.domain.reports import build_daily_report
from tests.factories import make_order

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)


def _payment(method: PaymentMethod, amount: int) -> Payment:
    return Payment(
        id=f"pay_{method.value}_{amount}",
        method=method,
        amount=amount,
        tendered=amount,
        change=0,
        created_at=NOW,
    )


def test_report_sums_paid_orders_and_ignores_cancelled() -> None:
    paid = make_order(payment_status=PaymentStatus.PAID).model_copy(
        update={
            "payments": [
                _payment(PaymentMethod.CASH, 5000),
                _payment(PaymentMethod.GCASH, 3500),
            ]
        }
    )
    cancelled = make_order(status=OrderStatus.CANCELLED)

    report = build_daily_report("2026-12-04", [paid, cancelled])

    assert report.business_date == "2026-12-04"
    assert report.order_count == 1
    assert report.cancelled_count == 1
    assert report.gross_sales == 8500
    assert report.discounts == 0
    assert report.vat == 911
    assert report.total == 8500
    assert report.refunds == 0
    assert [(p.method, p.amount) for p in report.payments] == [("cash", 5000), ("gcash", 3500)]
    assert len(report.items) == 1
    assert report.items[0].item_id == "1-pc-chickenjoy"
    assert report.items[0].quantity == 1
    assert report.items[0].total == 8500


def test_report_combines_repeated_items_and_counts_refunds() -> None:
    first = make_order(payment_status=PaymentStatus.REFUNDED).model_copy(
        update={"payments": [_payment(PaymentMethod.MAYA, 8500)]}
    )
    second = make_order(payment_status=PaymentStatus.PAID).model_copy(
        update={"payments": [_payment(PaymentMethod.CASH, 8500)]}
    )

    report = build_daily_report("2026-12-04", [first, second])

    assert report.order_count == 2
    assert report.refunds == 8500
    assert report.total == 17000
    assert report.items[0].quantity == 2
    assert report.items[0].total == 17000


def test_empty_day_is_all_zero() -> None:
    report = build_daily_report("2026-12-05", [])

    assert report.order_count == 0
    assert report.payments == []
    assert report.items == []

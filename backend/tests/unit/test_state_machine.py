"""The order state machine is the source of truth for transitions."""

import pytest

from kiosk.domain.orders.models import OrderEvent, OrderStatus, PaymentStatus
from kiosk.domain.orders.state_machine import Role, TransitionError, apply_event
from tests.factories import make_actor, make_order


@pytest.mark.parametrize("role", [Role.CASHIER, Role.KITCHEN, Role.MANAGER])
def test_paid_order_can_start_preparing(role: Role) -> None:
    order = make_order(payment_status=PaymentStatus.PAID)
    updated = apply_event(order, OrderEvent.START_PREPARING, make_actor(role))
    assert updated.status is OrderStatus.PREPARING


def test_unpaid_order_needs_pay_later_to_start() -> None:
    order = make_order()
    with pytest.raises(TransitionError):
        apply_event(order, OrderEvent.START_PREPARING, make_actor(Role.CASHIER))
    allowed = make_order(pay_later_allowed=True)
    assert apply_event(allowed, OrderEvent.START_PREPARING, make_actor(Role.CASHIER)).status is (
        OrderStatus.PREPARING
    )


def test_kitchen_bumps_ready_and_cashier_serves() -> None:
    order = make_order(status=OrderStatus.PREPARING, payment_status=PaymentStatus.PAID)
    ready = apply_event(order, OrderEvent.MARK_READY, make_actor(Role.KITCHEN))
    assert ready.status is OrderStatus.READY
    served = apply_event(ready, OrderEvent.MARK_SERVED, make_actor(Role.CASHIER))
    assert served.status is OrderStatus.SERVED
    done = apply_event(served, OrderEvent.COMPLETE, make_actor(Role.CASHIER))
    assert done.status is OrderStatus.COMPLETED


def test_role_guards() -> None:
    placed = make_order(payment_status=PaymentStatus.PAID)
    preparing = make_order(status=OrderStatus.PREPARING, payment_status=PaymentStatus.PAID)
    paid = make_order(payment_status=PaymentStatus.PAID)
    with pytest.raises(TransitionError):
        apply_event(placed, OrderEvent.MARK_READY, make_actor(Role.CASHIER))
    with pytest.raises(TransitionError):
        apply_event(preparing, OrderEvent.MARK_SERVED, make_actor(Role.KITCHEN))
    with pytest.raises(TransitionError):
        apply_event(paid, OrderEvent.REFUND, make_actor(Role.CASHIER))
    with pytest.raises(TransitionError):
        apply_event(paid, OrderEvent.VOID, make_actor(Role.CASHIER))
    with pytest.raises(TransitionError):
        apply_event(placed, OrderEvent.PAY, make_actor(Role.KITCHEN))


def test_status_guards() -> None:
    with pytest.raises(TransitionError):
        apply_event(
            make_order(status=OrderStatus.PLACED),
            OrderEvent.MARK_READY,
            make_actor(Role.KITCHEN),
        )
    with pytest.raises(TransitionError):
        apply_event(
            make_order(status=OrderStatus.PLACED),
            OrderEvent.MARK_SERVED,
            make_actor(Role.CASHIER),
        )
    with pytest.raises(TransitionError):
        apply_event(
            make_order(status=OrderStatus.READY),
            OrderEvent.COMPLETE,
            make_actor(Role.CASHIER),
        )


def test_repeated_events_are_noops() -> None:
    assert (
        apply_event(
            make_order(status=OrderStatus.PREPARING),
            OrderEvent.START_PREPARING,
            make_actor(Role.KITCHEN),
        ).status
        is OrderStatus.PREPARING
    )
    assert (
        apply_event(
            make_order(status=OrderStatus.READY),
            OrderEvent.MARK_READY,
            make_actor(Role.KITCHEN),
        ).status
        is OrderStatus.READY
    )
    assert (
        apply_event(
            make_order(payment_status=PaymentStatus.PAID),
            OrderEvent.PAY,
            make_actor(Role.CASHIER),
        ).payment_status
        is PaymentStatus.PAID
    )


def test_cancellation_rules() -> None:
    cashier = make_actor(Role.CASHIER)
    manager = make_actor(Role.MANAGER)
    placed = make_order()
    assert apply_event(placed, OrderEvent.CANCEL, cashier, "changed mind").status is (
        OrderStatus.CANCELLED
    )
    with pytest.raises(TransitionError):
        apply_event(
            make_order(status=OrderStatus.PREPARING),
            OrderEvent.CANCEL,
            cashier,
        )
    assert (
        apply_event(
            make_order(status=OrderStatus.READY),
            OrderEvent.CANCEL,
            manager,
            "kitchen error",
        ).status
        is OrderStatus.CANCELLED
    )
    with pytest.raises(TransitionError):
        apply_event(
            make_order(payment_status=PaymentStatus.PAID),
            OrderEvent.CANCEL,
            cashier,
        )
    assert (
        apply_event(
            make_order(payment_status=PaymentStatus.PAID),
            OrderEvent.CANCEL,
            manager,
        ).cancel_reason
        is None
    )
    assert (
        apply_event(
            make_order(status=OrderStatus.CANCELLED),
            OrderEvent.CANCEL,
            cashier,
        ).status
        is OrderStatus.CANCELLED
    )


def test_payment_refund_and_void_rules() -> None:
    cashier = make_actor(Role.CASHIER)
    manager = make_actor(Role.MANAGER)
    paid = apply_event(make_order(), OrderEvent.PAY, cashier)
    assert paid.payment_status is PaymentStatus.PAID
    assert apply_event(paid, OrderEvent.PAY, cashier).payment_status is PaymentStatus.PAID
    cancelled = make_order(status=OrderStatus.CANCELLED)
    with pytest.raises(TransitionError):
        apply_event(cancelled, OrderEvent.PAY, cashier)
    refunded = apply_event(paid, OrderEvent.REFUND, manager)
    assert refunded.payment_status is PaymentStatus.REFUNDED
    with pytest.raises(TransitionError):
        apply_event(make_order(), OrderEvent.REFUND, manager)
    voided = apply_event(make_order(), OrderEvent.VOID, manager)
    assert voided.payment_status is PaymentStatus.VOIDED
    assert voided.status is OrderStatus.CANCELLED
    with pytest.raises(TransitionError):
        apply_event(paid, OrderEvent.VOID, manager)

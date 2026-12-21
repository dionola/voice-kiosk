"""Order creation, idempotency, transitions and tokens."""

from datetime import timedelta

import pytest

from kiosk.adapters.clock import FixedClock
from kiosk.adapters.dynamodb.audit_repository import AuditRepository
from kiosk.domain.cart.service import CartService
from kiosk.domain.discounts import DiscountGrant, DiscountType
from kiosk.domain.errors import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    UnauthorizedError,
    ValidationError,
)
from kiosk.domain.orders.commands import CreateOrder
from kiosk.domain.orders.models import (
    OrderEvent,
    OrderSource,
    OrderStatus,
    OrderType,
    PaymentStatus,
)
from kiosk.domain.orders.service import OrderService
from kiosk.domain.orders.state_machine import Role, TransitionError
from kiosk.domain.payments import PaymentMethod, PaymentTender
from tests.factories import make_actor


def _command(session_id: str, key: str = "key-1", **overrides: object) -> CreateOrder:
    values: dict[str, object] = {
        "session_id": session_id,
        "order_type": OrderType.DINE_IN,
        "source": OrderSource.KIOSK,
        "idempotency_key": key,
        "correlation_id": "req_test",
    }
    values.update(overrides)
    return CreateOrder(**values)  # type: ignore[arg-type]


def _ready_order(
    order_service: OrderService,
    cart_service: CartService,
    session_id: str,
    key: str = "key-1",
):
    cart_service.add_line(session_id, "1-pc-chickenjoy", 1)
    return order_service.create_from_cart(_command(session_id, key))


def test_create_order_from_cart(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    assert order.order_number == 1
    assert order.order_number_display == "001"
    assert order.status is OrderStatus.PLACED
    assert order.payment_status is PaymentStatus.UNPAID
    assert order.pay_later_allowed is False
    assert order.business_date == "2026-12-04"
    assert order.pricing.total == 8500
    with pytest.raises(NotFoundError):
        cart_service.get(order.session_id)


def test_idempotent_retry_after_cart_deleted(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    again = order_service.create_from_cart(
        _command(empty_cart_session.session_id)  # type: ignore[attr-defined]
    )
    assert again.order_id == order.order_id
    assert again.order_number == 1


def test_idempotency_key_reuse_for_another_session_conflicts(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    other = cart_service.create_session()
    cart_service.add_line(other.session_id, "jolly-spaghetti", 1)
    with pytest.raises(ConflictError):
        order_service.create_from_cart(_command(other.session_id, "key-1"))


def test_order_errors(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    with pytest.raises(ValidationError):
        order_service.create_from_cart(_command(empty_cart_session.session_id, ""))  # type: ignore[attr-defined]
    with pytest.raises(NotFoundError):
        order_service.create_from_cart(_command("sess_missing"))
    with pytest.raises(ValidationError):
        order_service.create_from_cart(_command(empty_cart_session.session_id, "empty"))  # type: ignore[attr-defined]
    with pytest.raises(NotFoundError):
        order_service.get("ord_missing")


def test_order_numbers_increment(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    first = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    second_session = cart_service.create_session()
    second = _ready_order(order_service, cart_service, second_session.session_id, "key-2")
    assert (first.order_number, second.order_number) == (1, 2)


def test_transition_flow_and_audit(
    order_service: OrderService,
    cart_service: CartService,
    audit: AuditRepository,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    paid = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.PAY,
        actor=make_actor(Role.CASHIER),
        expected_version=order.version,
    )
    assert paid.payment_status is PaymentStatus.PAID
    ready = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.START_PREPARING,
        actor=make_actor(Role.KITCHEN),
        expected_version=paid.version,
    )
    assert ready.status is OrderStatus.PREPARING
    with pytest.raises(ConflictError):
        order_service.transition(
            order_id=order.order_id,
            event=OrderEvent.MARK_READY,
            actor=make_actor(Role.KITCHEN),
            expected_version=paid.version,
        )
    with pytest.raises(TransitionError):
        order_service.transition(
            order_id=order.order_id,
            event=OrderEvent.MARK_READY,
            actor=make_actor(Role.CASHIER),
            expected_version=ready.version,
        )
    done = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.MARK_READY,
        actor=make_actor(Role.KITCHEN),
        expected_version=ready.version,
    )
    assert done.status is OrderStatus.READY
    assert len(audit.list_for_order(order.order_id)) == 4


def test_repeated_transition_is_a_noop(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    paid = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.PAY,
        actor=make_actor(Role.CASHIER),
        expected_version=order.version,
    )
    again = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.PAY,
        actor=make_actor(Role.CASHIER),
        expected_version=paid.version,
    )
    assert again.version == paid.version


def test_pay_later_allows_preparation(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    cart_service.add_line(empty_cart_session.session_id, "jolly-spaghetti", 1)  # type: ignore[attr-defined]
    order = order_service.create_from_cart(
        _command(empty_cart_session.session_id, pay_later_allowed=True)  # type: ignore[attr-defined]
    )
    prepared = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.START_PREPARING,
        actor=make_actor(Role.CASHIER),
        expected_version=order.version,
    )
    assert prepared.status is OrderStatus.PREPARING


def test_tokens_are_scoped_and_expire(
    order_service: OrderService,
    cart_service: CartService,
    clock: FixedClock,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    token, _ = order_service.issue_token(order)
    order_service.verify_token(order.order_id, token)
    with pytest.raises(UnauthorizedError):
        order_service.verify_token("ord_other", token)
    with pytest.raises(UnauthorizedError):
        order_service.verify_token(order.order_id, token + "x")
    clock.set(clock.now() + timedelta(hours=25))
    with pytest.raises(UnauthorizedError):
        order_service.verify_token(order.order_id, token)


def test_listing_and_number_lookup(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    assert [item.order_id for item in order_service.list_by_status(OrderStatus.PLACED)] == [
        order.order_id
    ]
    found = order_service.get_by_number(order.order_number)
    assert found is not None and found.order_id == order.order_id
    assert order_service.get_by_number(999) is None


def test_apply_discount_and_counter_payment(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    discount = DiscountGrant(
        type=DiscountType.SENIOR,
        id_number="SC-123",
        name="Lola",
    )
    discounted = order_service.apply_discount(
        order_id=order.order_id,
        discount=discount,
        actor=make_actor(Role.CASHIER),
        expected_version=order.version,
    )
    assert discounted.discount == discount
    assert discounted.pricing.total == 6071
    paid = order_service.record_payment(
        order_id=order.order_id,
        tenders=[
            PaymentTender(
                method=PaymentMethod.CASH,
                amount=discounted.pricing.total,
                tendered=discounted.pricing.total + 1000,
            )
        ],
        actor=make_actor(Role.CASHIER),
        expected_version=discounted.version,
    )
    assert paid.payment_status is PaymentStatus.PAID
    assert paid.payments[0].change == 1000
    with pytest.raises(ConflictError):
        order_service.record_payment(
            order_id=order.order_id,
            tenders=[PaymentTender(method=PaymentMethod.CASH, amount=1)],
            actor=make_actor(Role.CASHIER),
            expected_version=paid.version,
        )


def test_payment_validation_and_role_guards(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    order = _ready_order(order_service, cart_service, empty_cart_session.session_id)  # type: ignore[attr-defined]
    with pytest.raises(ValidationError):
        order_service.record_payment(
            order_id=order.order_id,
            tenders=[PaymentTender(method=PaymentMethod.CASH, amount=1)],
            actor=make_actor(Role.CASHIER),
            expected_version=order.version,
        )
    with pytest.raises(ForbiddenError):
        order_service.apply_discount(
            order_id=order.order_id,
            discount=DiscountGrant(type=DiscountType.SENIOR, id_number="1", name="Lola"),
            actor=make_actor(Role.KITCHEN),
            expected_version=order.version,
        )
    cancelled = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.CANCEL,
        actor=make_actor(Role.CASHIER),
        expected_version=order.version,
    )
    with pytest.raises(ForbiddenError):
        order_service.record_payment(
            order_id=order.order_id,
            tenders=[PaymentTender(method=PaymentMethod.CASH, amount=order.pricing.total)],
            actor=make_actor(Role.CASHIER),
            expected_version=cancelled.version,
        )


def test_ready_sends_sms_when_consented(
    order_service: OrderService,
    cart_service: CartService,
    empty_cart_session: object,
) -> None:
    cart_service.add_line(empty_cart_session.session_id, "1-pc-chickenjoy", 1)  # type: ignore[attr-defined]
    order = order_service.create_from_cart(
        _command(
            empty_cart_session.session_id,  # type: ignore[attr-defined]
            customer_phone="+639171234567",
            sms_consent=True,
        )
    )
    paid = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.PAY,
        actor=make_actor(Role.CASHIER),
        expected_version=order.version,
    )
    preparing = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.START_PREPARING,
        actor=make_actor(Role.KITCHEN),
        expected_version=paid.version,
    )
    ready = order_service.transition(
        order_id=order.order_id,
        event=OrderEvent.MARK_READY,
        actor=make_actor(Role.KITCHEN),
        expected_version=preparing.version,
    )
    assert ready.notifications[0].status == "sent"
    assert ready.notifications[0].to_masked == "••••4567"
    assert "ready for pickup" in ready.notifications[0].message

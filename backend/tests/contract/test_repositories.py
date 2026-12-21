"""Repository contract tests against the DynamoDB API (moto)."""

import pytest

from kiosk.adapters.dynamodb.audit_repository import AuditRepository
from kiosk.adapters.dynamodb.cart_repository import CartRepository
from kiosk.adapters.dynamodb.counter_repository import CounterRepository
from kiosk.adapters.dynamodb.order_repository import OrderRepository
from kiosk.domain.errors import ConflictError
from kiosk.domain.orders.audit import AuditRecord
from tests.factories import NOW, make_order


def test_cart_round_trip_and_optimistic_lock(cart_store: CartRepository, cart_service) -> None:
    cart = cart_service.create_session()
    assert cart_store.get(cart.session_id) == cart
    changed = cart.model_copy(update={"version": 2})
    cart_store.save(changed, expected_version=1)
    assert cart_store.get(cart.session_id) == changed
    with pytest.raises(ConflictError):
        cart_store.save(changed, expected_version=1)
    cart_store.delete(cart.session_id)
    assert cart_store.get(cart.session_id) is None


def test_order_round_trip_and_access_patterns(order_store: OrderRepository) -> None:
    order = make_order()
    order_store.put(order)
    assert order_store.get(order.order_id) == order
    assert order_store.list_by_status("placed") == [order]
    assert order_store.list_by_day("2026-12-04") == [order]
    assert order_store.find_by_number("2026-12-04", 1) == order
    assert order_store.find_by_number("2026-12-04", 999) is None
    with pytest.raises(ConflictError):
        order_store.put(order)
    with pytest.raises(ConflictError):
        order_store.save(order.model_copy(update={"version": 2}), expected_version=99)


def test_counter_is_atomic_per_day(counter: CounterRepository) -> None:
    assert counter.next_value("2026-12-04") == 1
    assert counter.next_value("2026-12-04") == 2
    assert counter.next_value("2026-12-05") == 1


def test_audit_is_append_only(audit: AuditRepository) -> None:
    audit.record(
        AuditRecord(
            order_id="ord_test",
            business_date="2026-12-04",
            event="order.placed",
            actor_id="system",
            actor_role="system",
            occurred_at=NOW,
        )
    )
    rows = audit.list_for_order("ord_test")
    assert len(rows) == 1
    assert rows[0]["event"] == "order.placed"

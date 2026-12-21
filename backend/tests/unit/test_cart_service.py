"""Server-owned cart behaviour."""

from datetime import timedelta

import pytest

from kiosk.adapters.clock import FixedClock
from kiosk.domain.cart.service import CartService
from kiosk.domain.errors import NotFoundError, ValidationError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.models import Menu


def test_empty_cart_prices_to_zero(cart_service: CartService, empty_cart_session: object) -> None:
    cart = cart_service.get(empty_cart_session.session_id)  # type: ignore[attr-defined]
    breakdown = cart_service.price(cart)
    assert breakdown.total == 0
    assert breakdown.lines == []


def test_add_line_applies_required_default(
    cart_service: CartService, empty_cart_session: object
) -> None:
    cart = cart_service.add_line(
        empty_cart_session.session_id,  # type: ignore[attr-defined]
        "1-pc-chickenjoy",
        2,
    )
    assert len(cart.lines) == 1
    assert cart.lines[0].option_ids == ["regular-chickenjoy"]
    breakdown = cart_service.price(cart)
    assert breakdown.subtotal == 17000
    assert breakdown.lines[0].unit_price == 8500


def test_identical_lines_merge_and_different_options_do_not(
    cart_service: CartService, empty_cart_session: object
) -> None:
    session_id = empty_cart_session.session_id  # type: ignore[attr-defined]
    cart_service.add_line(session_id, "1-pc-chickenjoy", 1)
    merged = cart_service.add_line(session_id, "1-pc-chickenjoy", 1)
    assert len(merged.lines) == 1
    assert merged.lines[0].quantity == 2
    separate = cart_service.add_line(
        session_id,
        "1-pc-chickenjoy",
        1,
        option_ids=["spicy-chickenjoy"],
    )
    assert len(separate.lines) == 2
    assert separate.lines[1].option_ids == ["spicy-chickenjoy"]
    noted = cart_service.add_line(session_id, "1-pc-chickenjoy", 1, notes="no onions")
    assert len(noted.lines) == 3


def test_update_remove_and_clear(cart_service: CartService, empty_cart_session: object) -> None:
    session_id = empty_cart_session.session_id  # type: ignore[attr-defined]
    cart = cart_service.add_line(session_id, "jolly-spaghetti", 1)
    line_id = cart.lines[0].line_id
    updated = cart_service.update_line(
        session_id,
        line_id,
        quantity=3,
        option_ids=["coke-regular"],
        notes="extra sauce",
    )
    assert updated.lines[0].quantity == 3
    assert updated.lines[0].option_ids == ["coke-regular"]
    assert updated.lines[0].notes == "extra sauce"
    assert cart_service.remove_line(session_id, line_id).lines == []
    cleared = cart_service.add_line(session_id, "jolly-spaghetti", 1)
    assert cart_service.clear(session_id).lines == []
    assert cleared.version > 1


def test_cart_errors(cart_service: CartService, empty_cart_session: object) -> None:
    session_id = empty_cart_session.session_id  # type: ignore[attr-defined]
    with pytest.raises(ValidationError):
        cart_service.add_line(session_id, "missing", 1)
    with pytest.raises(ValidationError):
        cart_service.add_line(session_id, "1-pc-chickenjoy", 0)
    with pytest.raises(ValidationError):
        cart_service.add_line(session_id, "1-pc-chickenjoy", 100)
    with pytest.raises(ValidationError):
        cart_service.add_line(session_id, "1-pc-chickenjoy", 1, option_ids=["not-real"])
    with pytest.raises(NotFoundError):
        cart_service.get("sess_missing")
    with pytest.raises(NotFoundError):
        cart_service.remove_line(session_id, "line_missing")
    with pytest.raises(NotFoundError):
        cart_service.update_line(session_id, "line_missing", quantity=2)


def test_merged_quantity_cannot_exceed_ninety_nine(
    cart_service: CartService, empty_cart_session: object
) -> None:
    session_id = empty_cart_session.session_id  # type: ignore[attr-defined]
    cart_service.add_line(session_id, "jolly-spaghetti", 99)
    with pytest.raises(ValidationError):
        cart_service.add_line(session_id, "jolly-spaghetti", 1)


def test_expired_session_is_deleted(
    cart_service: CartService,
    cart_store: object,
    clock: FixedClock,
    empty_cart_session: object,
) -> None:
    session_id = empty_cart_session.session_id  # type: ignore[attr-defined]
    clock.set(clock.now() + timedelta(hours=3))
    with pytest.raises(NotFoundError):
        cart_service.get(session_id)
    assert cart_store.get(session_id) is None  # type: ignore[attr-defined]


def test_unavailable_item_is_rejected(
    cart_store: object,
    catalog: Catalog,
    clock: FixedClock,
) -> None:
    unavailable = catalog.menu.items[0].model_copy(update={"available": False})
    menu = Menu(
        version=catalog.menu.version,
        categories=catalog.menu.categories,
        option_groups=catalog.menu.option_groups,
        items=[unavailable, *catalog.menu.items[1:]],
    )
    service = CartService(cart_store, Catalog.from_menu(menu), clock, "demo", 2)  # type: ignore[arg-type]
    session = service.create_session()
    with pytest.raises(ValidationError):
        service.add_line(session.session_id, unavailable.id, 1)

"""Pricing, VAT and the PH senior/PWD rule."""

import pytest

from kiosk.domain.cart.models import CartLine
from kiosk.domain.discounts import DiscountGrant, DiscountType
from kiosk.domain.errors import ValidationError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.models import Category, Menu, MenuItem
from kiosk.domain.money import Money
from kiosk.domain.pricing import price_lines, remove_vat


def _catalog(*items: MenuItem) -> Catalog:
    menu = Menu(
        version="test",
        categories=[Category(id="test", name="Test")],
        items=list(items),
    )
    return Catalog.from_menu(menu)


def _item(item_id: str, price: int, eligible: bool = True, available: bool = True) -> MenuItem:
    return MenuItem(
        id=item_id,
        category_id="test",
        name=item_id.title(),
        price=price,
        available=available,
        discount_eligible=eligible,
    )


def _line(item_id: str, quantity: int = 1, options: list[str] | None = None) -> CartLine:
    return CartLine(
        line_id=f"line_{item_id}",
        item_id=item_id,
        quantity=quantity,
        option_ids=options or [],
    )


def _grant(covers: int = 1, diners: int = 1) -> DiscountGrant:
    return DiscountGrant(
        type=DiscountType.SENIOR,
        id_number="SC-123",
        name="Lola",
        covers=covers,
        diners=diners,
    )


def test_remove_vat() -> None:
    net, vat = remove_vat(Money.from_pesos("1120"))
    assert net.centavos == 100000
    assert vat.centavos == 12000


def test_standard_breakdown() -> None:
    catalog = _catalog(_item("meal", 112000))
    breakdown = price_lines([_line("meal")], catalog)
    assert breakdown.subtotal == 112000
    assert breakdown.vatable_sale == 100000
    assert breakdown.vat_exempt_sale == 0
    assert breakdown.vat_amount == 12000
    assert breakdown.discount == 0
    assert breakdown.total == 112000
    assert breakdown.lines[0].unit_price == 112000


def test_senior_discount_uses_vat_exclusive_price() -> None:
    catalog = _catalog(_item("meal", 112000))
    breakdown = price_lines([_line("meal")], catalog, _grant())
    assert breakdown.vat_exempt_sale == 100000
    assert breakdown.discount == 20000
    assert breakdown.vat_amount == 0
    assert breakdown.vatable_sale == 0
    assert breakdown.total == 80000


def test_senior_discount_with_ineligible_items() -> None:
    catalog = _catalog(_item("meal", 112000), _item("beer", 11200, eligible=False))
    breakdown = price_lines([_line("meal"), _line("beer")], catalog, _grant())
    assert breakdown.subtotal == 123200
    assert breakdown.vat_exempt_sale == 100000
    assert breakdown.discount == 20000
    assert breakdown.vatable_sale == 10000
    assert breakdown.vat_amount == 1200
    assert breakdown.total == 91200


def test_group_share_uses_the_bir_formula() -> None:
    catalog = _catalog(_item("meal", 112000))
    breakdown = price_lines([_line("meal")], catalog, _grant(covers=1, diners=4))
    assert breakdown.vat_exempt_sale == 25000
    assert breakdown.discount == 5000
    assert breakdown.vatable_sale == 75000
    assert breakdown.vat_amount == 9000
    assert breakdown.total == 104000


def test_discount_requires_eligible_items() -> None:
    catalog = _catalog(_item("beer", 11200, eligible=False))
    with pytest.raises(ValidationError):
        price_lines([_line("beer")], catalog, _grant())


def test_empty_cart_and_unavailable_item_are_rejected() -> None:
    catalog = _catalog(_item("meal", 112000), _item("gone", 100, available=False))
    with pytest.raises(ValidationError):
        price_lines([], catalog)
    with pytest.raises(ValidationError):
        price_lines([_line("gone")], catalog)
    with pytest.raises(ValidationError):
        price_lines([_line("missing")], catalog)


def test_unknown_option_is_rejected() -> None:
    catalog = _catalog(_item("meal", 112000))
    with pytest.raises(ValidationError):
        price_lines([_line("meal", options=["not-real"])], catalog)

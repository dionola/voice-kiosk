"""Cart pricing, VAT, and the PH senior/PWD discount.

All prices are integer centavos. The discount is applied to the VAT-exclusive
price, never to the VAT-inclusive shelf price. See BIR RMC 38-2012.
"""

from __future__ import annotations

from decimal import Decimal

from pydantic import Field

from kiosk.domain.base import CamelModel
from kiosk.domain.cart.models import Cart, CartLine
from kiosk.domain.discounts import DiscountGrant
from kiosk.domain.errors import ValidationError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.options import resolve_options
from kiosk.domain.money import SENIOR_PWD_DISCOUNT_RATE, VAT_RATE, Money, round_half_up


class PricedLine(CamelModel):
    line_id: str
    item_id: str
    name: str
    image: str | None = None
    quantity: int
    option_ids: list[str] = Field(default_factory=list)
    option_names: list[str] = Field(default_factory=list)
    notes: str | None = None
    unit_price: int
    line_total: int
    discount_eligible: bool = True
    station: str = "counter"


class PriceBreakdown(CamelModel):
    currency: str = "PHP"
    subtotal: int
    vatable_sale: int
    vat_exempt_sale: int
    zero_rated_sale: int = 0
    vat_amount: int
    discount: int
    total: int
    lines: list[PricedLine] = Field(default_factory=list)


def remove_vat(gross: Money) -> tuple[Money, Money]:
    """Split a VAT-inclusive amount into (net, VAT) at 12%."""
    net = Money(round_half_up(Decimal(gross.centavos) / (1 + VAT_RATE)))
    return net, gross - net


def build_priced_line(line: CartLine, catalog: Catalog) -> PricedLine:
    """Validate one cart line against the catalog and price it."""
    item = catalog.get_item(line.item_id)
    if item is None:
        raise ValidationError("Menu item does not exist", itemId=line.item_id)
    if not item.available:
        raise ValidationError("Menu item is unavailable", itemId=line.item_id)
    options = resolve_options(item, catalog.menu.option_groups, line.option_ids)
    unit = Money(item.price)
    for option in options:
        unit = unit + Money(option.price_delta)
    total = unit * line.quantity
    return PricedLine(
        line_id=line.line_id,
        item_id=item.id,
        name=item.name,
        image=item.image,
        quantity=line.quantity,
        option_ids=[option.id for option in options],
        option_names=[option.name for option in options],
        notes=line.notes,
        unit_price=unit.centavos,
        line_total=total.centavos,
        discount_eligible=item.discount_eligible,
        station=item.station,
    )


def _standard_breakdown(subtotal: Money, lines: list[PricedLine]) -> PriceBreakdown:
    net, vat = remove_vat(subtotal)
    return PriceBreakdown(
        subtotal=subtotal.centavos,
        vatable_sale=net.centavos,
        vat_exempt_sale=0,
        vat_amount=vat.centavos,
        discount=0,
        total=subtotal.centavos,
        lines=lines,
    )


def _discount_breakdown(
    lines: list[PricedLine],
    subtotal: Money,
    discount: DiscountGrant,
) -> PriceBreakdown:
    eligible_total = sum(
        (Money(line.line_total) for line in lines if line.discount_eligible), Money.zero()
    )
    if eligible_total.centavos == 0:
        raise ValidationError("No discount-eligible items in the cart")
    eligible_gross = eligible_total.split(discount.covers, discount.diners)
    other_gross = subtotal - eligible_gross
    net_eligible, _ = remove_vat(eligible_gross)
    net_other, vat_other = remove_vat(other_gross)
    discount_amount = Money(
        round_half_up(Decimal(net_eligible.centavos) * SENIOR_PWD_DISCOUNT_RATE)
    )
    total = (net_eligible - discount_amount) + other_gross
    return PriceBreakdown(
        subtotal=subtotal.centavos,
        vatable_sale=net_other.centavos,
        vat_exempt_sale=net_eligible.centavos,
        vat_amount=vat_other.centavos,
        discount=discount_amount.centavos,
        total=total.centavos,
        lines=lines,
    )


def price_lines(
    lines: list[CartLine],
    catalog: Catalog,
    discount: DiscountGrant | None = None,
) -> PriceBreakdown:
    """Price every line from the catalog, then apply VAT/discount once."""
    if not lines:
        raise ValidationError("Cart is empty")
    priced = [build_priced_line(line, catalog) for line in lines]
    subtotal = sum((Money(line.line_total) for line in priced), Money.zero())
    if discount is None:
        return _standard_breakdown(subtotal, priced)
    return _discount_breakdown(priced, subtotal, discount)


def price_cart(
    cart: Cart,
    catalog: Catalog,
    discount: DiscountGrant | None = None,
) -> PriceBreakdown:
    """Price a cart snapshot."""
    return price_lines(cart.lines, catalog, discount)


def price_priced_lines(
    lines: list[PricedLine],
    discount: DiscountGrant | None = None,
) -> PriceBreakdown:
    """Reprice an existing order snapshot without touching the catalog."""
    if not lines:
        raise ValidationError("Order has no lines")
    subtotal = sum((Money(line.line_total) for line in lines), Money.zero())
    if discount is None:
        return _standard_breakdown(subtotal, lines)
    return _discount_breakdown(lines, subtotal, discount)

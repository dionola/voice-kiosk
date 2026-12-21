"""Server-owned cart operations. Prices are never supplied by the caller."""

from __future__ import annotations

from datetime import timedelta

from kiosk.adapters.clock import Clock
from kiosk.adapters.ids import new_id
from kiosk.domain.cart.models import Cart, CartLine
from kiosk.domain.discounts import DiscountGrant
from kiosk.domain.errors import NotFoundError, ValidationError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.options import resolve_options
from kiosk.domain.menu.schedule import is_within_schedule
from kiosk.domain.ports import CartStore
from kiosk.domain.pricing import PriceBreakdown, price_cart


class CartService:
    """Mutates carts against a catalog snapshot and an optimistic store."""

    def __init__(
        self,
        store: CartStore,
        catalog: Catalog,
        clock: Clock,
        branch_id: str,
        ttl_hours: int,
        timezone_name: str = "Asia/Manila",
    ) -> None:
        self._store = store
        self._catalog = catalog
        self._clock = clock
        self._branch_id = branch_id
        self._ttl_hours = ttl_hours
        self._timezone = timezone_name

    def create_session(self) -> Cart:
        now = self._clock.now()
        cart = Cart(
            session_id=new_id("sess"),
            branch_id=self._branch_id,
            lines=[],
            version=1,
            created_at=now,
            expires_at=now + timedelta(hours=self._ttl_hours),
        )
        self._store.create(cart)
        return cart

    def get(self, session_id: str) -> Cart:
        cart = self._store.get(session_id)
        if cart is not None and cart.expires_at <= self._clock.now():
            self._store.delete(session_id)
            cart = None
        if cart is None:
            raise NotFoundError("Cart session not found")
        return cart

    def _save(self, cart: Cart, expected_version: int) -> Cart:
        self._store.save(cart, expected_version)
        return cart

    @staticmethod
    def _bump(cart: Cart, lines: list[CartLine]) -> Cart:
        return cart.model_copy(update={"lines": lines, "version": cart.version + 1})

    def _normalized_options(self, item_id: str, option_ids: list[str]) -> list[str]:
        item = self._catalog.get_item(item_id)
        if item is None:
            raise ValidationError("Menu item does not exist", itemId=item_id)
        if not item.available:
            raise ValidationError("Menu item is unavailable", itemId=item_id)
        if not is_within_schedule(item.schedule, self._clock.now(), self._timezone):
            raise ValidationError("Menu item is outside its availability window", itemId=item_id)
        options = resolve_options(item, self._catalog.menu.option_groups, option_ids)
        return [option.id for option in options]

    @staticmethod
    def _check_quantity(quantity: int) -> None:
        if quantity < 1 or quantity > 99:
            raise ValidationError("Quantity must be between 1 and 99")

    def _merge_line(
        self, cart: Cart, item_id: str, quantity: int, options: list[str], notes: str | None
    ) -> Cart:
        existing = next(
            (
                line
                for line in cart.lines
                if line.item_id == item_id and line.option_ids == options and line.notes == notes
            ),
            None,
        )
        if existing is None:
            new_line = CartLine(
                line_id=new_id("line"),
                item_id=item_id,
                quantity=quantity,
                option_ids=options,
                notes=notes,
            )
            return self._bump(cart, [*cart.lines, new_line])
        merged = existing.quantity + quantity
        self._check_quantity(merged)
        lines = [
            line.model_copy(update={"quantity": merged})
            if line.line_id == existing.line_id
            else line
            for line in cart.lines
        ]
        return self._bump(cart, lines)

    def add_line(
        self,
        session_id: str,
        item_id: str,
        quantity: int,
        option_ids: list[str] | None = None,
        notes: str | None = None,
    ) -> Cart:
        self._check_quantity(quantity)
        cart = self.get(session_id)
        options = self._normalized_options(item_id, option_ids or [])
        updated = self._merge_line(cart, item_id, quantity, options, notes)
        return self._save(updated, cart.version)

    def update_line(
        self,
        session_id: str,
        line_id: str,
        quantity: int | None = None,
        option_ids: list[str] | None = None,
        notes: str | None = None,
    ) -> Cart:
        cart = self.get(session_id)
        current = cart.find_line(line_id)
        if current is None:
            raise NotFoundError("Cart line not found")
        next_quantity = current.quantity if quantity is None else quantity
        self._check_quantity(next_quantity)
        requested = current.option_ids if option_ids is None else option_ids
        next_options = self._normalized_options(current.item_id, requested)
        replacement = current.model_copy(
            update={"quantity": next_quantity, "option_ids": next_options, "notes": notes}
        )
        lines = [replacement if line.line_id == line_id else line for line in cart.lines]
        return self._save(self._bump(cart, lines), cart.version)

    def remove_line(self, session_id: str, line_id: str) -> Cart:
        cart = self.get(session_id)
        if cart.find_line(line_id) is None:
            raise NotFoundError("Cart line not found")
        lines = [line for line in cart.lines if line.line_id != line_id]
        return self._save(self._bump(cart, lines), cart.version)

    def clear(self, session_id: str) -> Cart:
        cart = self.get(session_id)
        return self._save(self._bump(cart, []), cart.version)

    def price(self, cart: Cart, discount: DiscountGrant | None = None) -> PriceBreakdown:
        if not cart.lines:
            return PriceBreakdown(
                subtotal=0,
                vatable_sale=0,
                vat_exempt_sale=0,
                vat_amount=0,
                discount=0,
                total=0,
                lines=[],
            )
        return price_cart(cart, self._catalog, discount)

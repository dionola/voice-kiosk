"""Local agent runtime: planner + cart tools, no model credentials required."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

from kiosk.adapters.ids import new_id
from kiosk.domain.agent.llm import LlmAgent
from kiosk.domain.agent.planner import (
    Action,
    AddItem,
    Checkout,
    Clarify,
    OrderStatus,
    RemoveItem,
    Unknown,
    plan,
)
from kiosk.domain.cart.models import Cart
from kiosk.domain.cart.service import CartService
from kiosk.domain.errors import DomainError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.models import MenuItem
from kiosk.domain.orders.commands import CreateOrder
from kiosk.domain.orders.models import Order, OrderSource
from kiosk.domain.orders.service import OrderService
from kiosk.domain.pricing import PriceBreakdown


@dataclass
class PreviewItem:
    action: str
    item_id: str
    name: str
    quantity: int
    notes: str | None = None
    options: list[str] = field(default_factory=list)


@dataclass
class AgentOutcome:
    message: str
    mutations: list[str] = field(default_factory=list)
    clarification: list[MenuItem] = field(default_factory=list)
    needs_confirmation: bool = False
    order: Order | None = None
    order_token: str | None = None
    preview: list[PreviewItem] = field(default_factory=list)


def _peso(amount: int) -> str:
    return f"₱{amount / 100:,.2f}"


class AgentService:
    """Apply a planned set of cart operations and describe the result."""

    def __init__(
        self,
        carts: CartService,
        orders: OrderService,
        catalog: Catalog,
        llm: LlmAgent | None = None,
    ) -> None:
        self._llm = llm
        self._carts = carts
        self._orders = orders
        self._catalog = catalog

    @property
    def catalog(self) -> Catalog:
        return self._catalog

    def cart_snapshot(self, session_id: str) -> tuple[Cart, PriceBreakdown]:
        """Return the current cart and its server-priced total."""
        cart = self._carts.get(session_id)
        return cart, self._carts.price(cart)

    def _add(self, session_id: str, action: AddItem, mutations: list[str]) -> None:
        self._carts.add_line(
            session_id, action.item_id, action.quantity, list(action.option_ids), action.notes
        )
        item = self._catalog.get_item(action.item_id)
        name = item.name if item else action.item_id
        mutations.append(f"added {action.quantity} x {name}")

    def _remove(self, session_id: str, action: RemoveItem, mutations: list[str]) -> None:
        cart = self._carts.get(session_id)
        line = next((line for line in cart.lines if line.item_id == action.item_id), None)
        if line is None:
            return
        item = self._catalog.get_item(action.item_id)
        self._carts.remove_line(session_id, line.line_id)
        mutations.append(f"removed {item.name if item else action.item_id}")

    def _apply_add(
        self, session_id: str, action: AddItem, mutations: list[str]
    ) -> AgentOutcome | None:
        try:
            self._add(session_id, action, mutations)
        except DomainError as error:
            return AgentOutcome(message=str(error), mutations=mutations)
        return None

    def _apply(self, action: Action, session_id: str, mutations: list[str]) -> AgentOutcome | None:
        if isinstance(action, AddItem):
            return self._apply_add(session_id, action, mutations)
        if isinstance(action, RemoveItem):
            self._remove(session_id, action, mutations)
        return None

    def _checkout(self, session_id: str, action: Checkout) -> AgentOutcome:
        cart = self._carts.get(session_id)
        if not cart.lines:
            return AgentOutcome(message="Your cart is empty. Tell me what you'd like to order.")
        total = self._carts.price(cart).total
        order = self._orders.create_from_cart(
            CreateOrder(
                session_id=session_id,
                order_type=action.order_type,
                source=OrderSource.AGENT,
                idempotency_key=f"agent-{session_id}-{cart.version}",
                correlation_id=new_id("req"),
            )
        )
        token, _expires_at = self._orders.issue_token(order)
        return AgentOutcome(
            message=(
                f"Order #{order.order_number_display} is placed for {_peso(total)}. "
                "Show this number at the counter and pay there."
            ),
            mutations=["checkout"],
            order=order,
            order_token=token,
        )

    def _confirm(self, session_id: str, action: Checkout) -> AgentOutcome:
        cart = self._carts.get(session_id)
        if not cart.lines:
            return AgentOutcome(message="Your cart is empty. Tell me what you'd like to order.")
        total = self._carts.price(cart).total
        return AgentOutcome(
            message=f'Ready to place the order for {_peso(total)}? Reply "confirm" to place it.',
            needs_confirmation=True,
        )

    def _status(self, order_id: str | None) -> AgentOutcome:
        if not order_id:
            return AgentOutcome(message="Share your order number and I'll check its status.")
        try:
            order = self._orders.get(order_id)
        except DomainError:
            return AgentOutcome(message="I couldn't find that order. Please check the number.")
        return AgentOutcome(
            message=(
                f"Order #{order.order_number_display} is {order.status.value}; "
                f"payment is {order.payment_status.value}."
            ),
            order=order,
        )

    def _control(
        self,
        action: Action,
        *,
        session_id: str,
        confirm: bool,
        order_id: str | None,
    ) -> AgentOutcome | None:
        if isinstance(action, Clarify):
            return AgentOutcome(
                message=f'Which one do you mean by "{action.query}"?',
                clarification=action.options,
            )
        if isinstance(action, Unknown):
            names = ", ".join(item.name for item in action.suggestions)
            return AgentOutcome(
                message=f'I couldn\'t find "{action.query}". Popular picks: {names}.'
            )
        if isinstance(action, OrderStatus):
            return self._status(order_id)
        if isinstance(action, Checkout):
            return self._checkout_branch(session_id, action, confirm)
        return None

    def _checkout_branch(self, session_id: str, action: Checkout, confirm: bool) -> AgentOutcome:
        if confirm:
            return self._checkout(session_id, action)
        return self._confirm(session_id, action)

    def _summary(self, session_id: str, mutations: list[str]) -> AgentOutcome:
        cart = self._carts.get(session_id)
        total = self._carts.price(cart).total
        summary = ", ".join(mutations) if mutations else "Your cart is unchanged"
        return AgentOutcome(message=f"{summary}. Total: {_peso(total)}.", mutations=mutations)

    def _preview_item(self, action: Action) -> PreviewItem | None:
        if isinstance(action, AddItem):
            item = self._catalog.get_item(action.item_id)
            return PreviewItem(
                action="add",
                item_id=action.item_id,
                name=item.name if item else action.item_id,
                quantity=action.quantity,
                notes=action.notes,
            )
        if isinstance(action, RemoveItem):
            item = self._catalog.get_item(action.item_id)
            return PreviewItem(
                action="remove",
                item_id=action.item_id,
                name=item.name if item else action.item_id,
                quantity=0,
            )
        return None

    def _preview_control(self, action: Action, items: list[PreviewItem]) -> AgentOutcome | None:
        if isinstance(action, Clarify):
            return AgentOutcome(
                message=f'Which one do you mean by "{action.query}"?',
                clarification=action.options,
                preview=items,
            )
        if isinstance(action, Unknown):
            names = ", ".join(suggestion.name for suggestion in action.suggestions)
            return AgentOutcome(
                message=f'I couldn\'t find "{action.query}". Popular picks: {names}.',
                preview=items,
            )
        if isinstance(action, Checkout):
            return AgentOutcome(message="Ready to place the order?", preview=items)
        if isinstance(action, OrderStatus):
            return AgentOutcome(message="Checking that order…", preview=items)
        return None

    def _preview(self, actions: list[Action]) -> AgentOutcome:
        items: list[PreviewItem] = []
        for action in actions:
            control = self._preview_control(action, items)
            if control is not None:
                return control
            item = self._preview_item(action)
            if item is not None:
                items.append(item)
        if not items:
            return AgentOutcome(message="I didn't catch an item. Try again or edit your order.")
        parts = [
            f"{item.quantity} x {item.name}" if item.action == "add" else f"remove {item.name}"
            for item in items
        ]
        return AgentOutcome(
            message=f"I heard {', '.join(parts)}. Does that look right?",
            preview=items,
        )

    def _try_llm(
        self, *, session_id: str, message: str, confirm: bool, preview: bool, order_id: str | None
    ) -> AgentOutcome | None:
        """The model's outcome, or None when there is no model or it failed (offline fallback)."""
        if self._llm is None:
            return None
        try:
            return self._llm.handle(
                session_id=session_id,
                message=message,
                confirm=confirm,
                preview=preview,
                order_id=order_id,
                agent=self,
            )
        except Exception:
            logging.getLogger(__name__).exception("agent model failed; using offline planner")
            return None

    def handle(
        self,
        *,
        session_id: str,
        message: str,
        confirm: bool = False,
        preview: bool = False,
        order_id: str | None = None,
    ) -> AgentOutcome:
        outcome = self._try_llm(
            session_id=session_id,
            message=message,
            confirm=confirm,
            preview=preview,
            order_id=order_id,
        )
        if outcome is not None:
            return outcome
        return self._offline(
            session_id=session_id,
            message=message,
            confirm=confirm,
            preview=preview,
            order_id=order_id,
        )

    def _offline(
        self, *, session_id: str, message: str, confirm: bool, preview: bool, order_id: str | None
    ) -> AgentOutcome:
        actions = plan(message, self._catalog)
        if preview:
            return self._preview(actions)
        mutations: list[str] = []
        for action in actions:
            control = self._control(
                action, session_id=session_id, confirm=confirm, order_id=order_id
            )
            if control is not None:
                return control
            failed = self._apply(action, session_id, mutations)
            if failed is not None:
                return failed
        return self._summary(session_id, mutations)

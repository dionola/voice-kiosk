"""The one place order and payment transitions are validated."""

from __future__ import annotations

from collections.abc import Callable
from enum import StrEnum

from kiosk.domain.base import CamelModel
from kiosk.domain.errors import ForbiddenError
from kiosk.domain.orders.models import Order, OrderEvent, OrderStatus, PaymentStatus


class Role(StrEnum):
    CASHIER = "cashier"
    KITCHEN = "kitchen"
    MANAGER = "manager"
    SYSTEM = "system"


class Actor(CamelModel):
    id: str
    role: Role


class TransitionError(ForbiddenError):
    """The transition is not allowed for this state, role, or payment status."""

    code = "INVALID_TRANSITION"


_ALLOWED_ROLES: dict[OrderEvent, frozenset[Role]] = {
    OrderEvent.START_PREPARING: frozenset({Role.CASHIER, Role.KITCHEN, Role.MANAGER}),
    OrderEvent.MARK_READY: frozenset({Role.KITCHEN, Role.MANAGER}),
    OrderEvent.MARK_SERVED: frozenset({Role.CASHIER, Role.MANAGER}),
    OrderEvent.COMPLETE: frozenset({Role.CASHIER, Role.MANAGER, Role.SYSTEM}),
    OrderEvent.CANCEL: frozenset({Role.CASHIER, Role.MANAGER}),
    OrderEvent.PAY: frozenset({Role.CASHIER, Role.MANAGER, Role.SYSTEM}),
    OrderEvent.REFUND: frozenset({Role.MANAGER, Role.SYSTEM}),
    OrderEvent.VOID: frozenset({Role.MANAGER}),
}

_IDEMPOTENT: dict[OrderEvent, OrderStatus | PaymentStatus] = {
    OrderEvent.START_PREPARING: OrderStatus.PREPARING,
    OrderEvent.MARK_READY: OrderStatus.READY,
    OrderEvent.MARK_SERVED: OrderStatus.SERVED,
    OrderEvent.COMPLETE: OrderStatus.COMPLETED,
    OrderEvent.CANCEL: OrderStatus.CANCELLED,
    OrderEvent.PAY: PaymentStatus.PAID,
    OrderEvent.REFUND: PaymentStatus.REFUNDED,
    OrderEvent.VOID: PaymentStatus.VOIDED,
}


def _require_role(event: OrderEvent, actor: Actor) -> None:
    if actor.role not in _ALLOWED_ROLES[event]:
        raise TransitionError(f"{actor.role} cannot perform {event}", event=event, role=actor.role)


def _is_repeat(order: Order, event: OrderEvent) -> bool:
    target = _IDEMPOTENT[event]
    if isinstance(target, OrderStatus):
        return order.status == target
    return order.payment_status == target


def _require_status(order: Order, event: OrderEvent, allowed: set[OrderStatus]) -> None:
    if order.status not in allowed:
        raise TransitionError(
            f"cannot {event} from {order.status}", event=event, status=order.status
        )


def _start_preparing(order: Order) -> Order:
    _require_status(order, OrderEvent.START_PREPARING, {OrderStatus.PLACED})
    if order.payment_status is not PaymentStatus.PAID and not order.pay_later_allowed:
        raise TransitionError("order must be paid before preparation", status=order.status)
    return order.model_copy(update={"status": OrderStatus.PREPARING})


def _mark_ready(order: Order) -> Order:
    _require_status(order, OrderEvent.MARK_READY, {OrderStatus.PREPARING})
    return order.model_copy(update={"status": OrderStatus.READY})


def _mark_served(order: Order) -> Order:
    _require_status(order, OrderEvent.MARK_SERVED, {OrderStatus.READY})
    return order.model_copy(update={"status": OrderStatus.SERVED})


def _complete(order: Order) -> Order:
    _require_status(order, OrderEvent.COMPLETE, {OrderStatus.SERVED})
    return order.model_copy(update={"status": OrderStatus.COMPLETED})


def _cancel(order: Order, actor: Actor, reason: str | None) -> Order:
    _require_status(
        order,
        OrderEvent.CANCEL,
        {OrderStatus.PLACED, OrderStatus.PREPARING, OrderStatus.READY},
    )
    needs_manager = (
        order.payment_status is PaymentStatus.PAID or order.status is not OrderStatus.PLACED
    )
    if needs_manager and actor.role is not Role.MANAGER:
        raise TransitionError("manager approval is required to cancel", status=order.status)
    return order.model_copy(update={"status": OrderStatus.CANCELLED, "cancel_reason": reason})


def _pay(order: Order) -> Order:
    if order.status is OrderStatus.CANCELLED:
        raise TransitionError("cannot pay a cancelled order", status=order.status)
    return order.model_copy(update={"payment_status": PaymentStatus.PAID})


def _refund(order: Order) -> Order:
    if order.payment_status is not PaymentStatus.PAID:
        raise TransitionError(
            "only a paid order can be refunded", paymentStatus=order.payment_status
        )
    return order.model_copy(update={"payment_status": PaymentStatus.REFUNDED})


def _void(order: Order) -> Order:
    if order.payment_status is not PaymentStatus.UNPAID:
        raise TransitionError(
            "only an unpaid order can be voided", paymentStatus=order.payment_status
        )
    return order.model_copy(
        update={"payment_status": PaymentStatus.VOIDED, "status": OrderStatus.CANCELLED}
    )


Handler = Callable[[Order, Actor, str | None], Order]

_HANDLERS: dict[OrderEvent, Handler] = {
    OrderEvent.START_PREPARING: lambda order, actor, reason: _start_preparing(order),
    OrderEvent.MARK_READY: lambda order, actor, reason: _mark_ready(order),
    OrderEvent.MARK_SERVED: lambda order, actor, reason: _mark_served(order),
    OrderEvent.COMPLETE: lambda order, actor, reason: _complete(order),
    OrderEvent.CANCEL: _cancel,
    OrderEvent.PAY: lambda order, actor, reason: _pay(order),
    OrderEvent.REFUND: lambda order, actor, reason: _refund(order),
    OrderEvent.VOID: lambda order, actor, reason: _void(order),
}


def apply_event(
    order: Order,
    event: OrderEvent,
    actor: Actor,
    reason: str | None = None,
) -> Order:
    """Validate role, state and payment guards; return the updated snapshot."""
    _require_role(event, actor)
    if _is_repeat(order, event):
        return order
    return _HANDLERS[event](order, actor, reason)

"""Order creation, transitions and status tokens."""

from __future__ import annotations

from datetime import UTC, datetime

from kiosk.adapters.clock import business_date
from kiosk.adapters.ids import hash_payload, hash_value, order_id_for
from kiosk.domain.cart.models import Cart
from kiosk.domain.discounts import DiscountGrant
from kiosk.domain.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from kiosk.domain.orders.audit import AuditRecord
from kiosk.domain.orders.commands import CreateOrder, OrderServiceDeps
from kiosk.domain.orders.models import (
    Order,
    OrderEvent,
    OrderSource,
    OrderStatus,
    OrderType,
    PaymentStatus,
)
from kiosk.domain.orders.state_machine import Actor, Role, apply_event
from kiosk.domain.payments import PaymentTender, build_payments
from kiosk.domain.pricing import price_cart, price_priced_lines


class OrderService:
    """The only path from a cart to an order and through its lifecycle."""

    def __init__(self, deps: OrderServiceDeps) -> None:
        self._orders = deps.orders
        self._carts = deps.carts
        self._counter = deps.counter
        self._audit = deps.audit
        self._catalog = deps.catalog
        self._clock = deps.clock
        self._tokens = deps.tokens
        self._sms = deps.sms
        self._publisher = deps.publisher
        self._branch_id = deps.config.branch_id
        self._timezone = deps.config.timezone_name
        self._token_ttl_hours = deps.config.token_ttl_hours

    def _now(self) -> datetime:
        now = self._clock.now()
        return now if now.tzinfo else now.replace(tzinfo=UTC)

    def _request_hash(
        self,
        session_id: str,
        order_type: OrderType,
        source: OrderSource,
        table_id: str | None,
        discount: DiscountGrant | None,
    ) -> str:
        return hash_payload(
            {
                "branch": self._branch_id,
                "session": session_id,
                "orderType": order_type.value,
                "source": source.value,
                "tableId": table_id,
                "discount": discount.model_dump(mode="json") if discount else None,
            }
        )

    def _existing(self, order_id: str, request_hash: str) -> Order | None:
        existing = self._orders.get(order_id)
        if existing is None:
            return None
        if existing.request_hash != request_hash:
            raise ConflictError("Idempotency key was reused with a different order")
        return existing

    def _cart(self, session_id: str) -> Cart:
        cart = self._carts.get(session_id)
        if cart is None:
            raise NotFoundError("Cart session not found")
        return cart

    def create_from_cart(self, command: CreateOrder) -> Order:
        if not command.idempotency_key.strip():
            raise ValidationError("Idempotency-Key is required")
        order_id = order_id_for(self._branch_id, command.idempotency_key)
        request_hash = self._request_hash(
            command.session_id,
            command.order_type,
            command.source,
            command.table_id,
            command.discount,
        )
        existing = self._existing(order_id, request_hash)
        if existing is not None:
            return existing

        cart = self._cart(command.session_id)
        breakdown = price_cart(cart, self._catalog, command.discount)
        now = self._now()
        day = business_date(now, self._timezone)
        number = self._counter.next_value(day)
        order = Order(
            order_id=order_id,
            order_number=number,
            order_number_display=f"{number:03d}",
            branch_id=self._branch_id,
            session_id=command.session_id,
            order_type=command.order_type,
            source=command.source,
            table_id=command.table_id,
            business_date=day,
            pricing=breakdown,
            discount=command.discount,
            pay_later_allowed=command.pay_later_allowed,
            customer_phone=command.customer_phone,
            sms_consent=command.sms_consent,
            created_at=now,
            updated_at=now,
            version=1,
            correlation_id=command.correlation_id,
            request_hash=request_hash,
            idempotency_key_hash=hash_value(command.idempotency_key),
        )
        try:
            self._orders.put(order)
        except ConflictError:
            raced = self._existing(order_id, request_hash)
            if raced is not None:
                return raced
            raise
        self._carts.delete(command.session_id)
        self._audit.record(
            AuditRecord(
                order_id=order_id,
                business_date=day,
                event="order.placed",
                actor_id=f"session:{command.session_id}",
                actor_role="customer",
                occurred_at=now,
                to_status=OrderStatus.PLACED.value,
            )
        )
        self._publish(order, "order.placed")
        return order

    def get(self, order_id: str) -> Order:
        order = self._orders.get(order_id)
        if order is None:
            raise NotFoundError("Order not found")
        return order

    def transition(
        self,
        *,
        order_id: str,
        event: OrderEvent,
        actor: Actor,
        expected_version: int,
        reason: str | None = None,
    ) -> Order:
        current = self.get(order_id)
        if current.version != expected_version:
            raise ConflictError("Order changed; reload and retry")
        updated = apply_event(current, event, actor, reason)
        if updated is current:
            return current
        now = self._now()
        updated = updated.model_copy(update={"version": current.version + 1, "updated_at": now})
        if (
            updated.status is OrderStatus.READY
            and current.status is not OrderStatus.READY
            and updated.sms_consent
            and updated.customer_phone
        ):
            notification = self._sms.send(
                updated.customer_phone,
                f"Order #{updated.order_number_display} is ready for pickup at Jollibee.",
                now,
            )
            updated = updated.model_copy(
                update={"notifications": [*updated.notifications, notification]}
            )
        self._orders.save(updated, current.version)
        self._audit.record(
            AuditRecord(
                order_id=order_id,
                business_date=current.business_date,
                event=f"order.{event.value}",
                actor_id=actor.id,
                actor_role=actor.role.value,
                occurred_at=now,
                from_status=current.status.value,
                to_status=updated.status.value,
                reason=reason,
            )
        )
        self._publish(updated, "order.status_changed")
        return updated

    def apply_discount(
        self,
        *,
        order_id: str,
        discount: DiscountGrant,
        actor: Actor,
        expected_version: int,
    ) -> Order:
        if actor.role not in {Role.CASHIER, Role.MANAGER}:
            raise ForbiddenError("cashier or manager only")
        current = self.get(order_id)
        if current.version != expected_version:
            raise ConflictError("Order changed; reload and retry")
        if current.payment_status is not PaymentStatus.UNPAID:
            raise ConflictError("Discount must be applied before payment")
        if current.status is OrderStatus.CANCELLED:
            raise ForbiddenError("Cannot discount a cancelled order")
        now = self._now()
        pricing = price_priced_lines(current.pricing.lines, discount)
        updated = current.model_copy(
            update={
                "discount": discount,
                "pricing": pricing,
                "version": current.version + 1,
                "updated_at": now,
            }
        )
        self._orders.save(updated, current.version)
        self._audit.record(
            AuditRecord(
                order_id=order_id,
                business_date=current.business_date,
                event="order.discount_applied",
                actor_id=actor.id,
                actor_role=actor.role.value,
                occurred_at=now,
                from_status=current.status.value,
                to_status=updated.status.value,
                reason=f"{discount.type.value} discount applied",
            )
        )
        self._publish(updated, "order.discount_applied")
        return updated

    def record_payment(
        self,
        *,
        order_id: str,
        tenders: list[PaymentTender],
        actor: Actor,
        expected_version: int,
    ) -> Order:
        current = self.get(order_id)
        if current.version != expected_version:
            raise ConflictError("Order changed; reload and retry")
        if current.payment_status is not PaymentStatus.UNPAID:
            raise ConflictError("Order is already paid")
        now = self._now()
        paid = apply_event(current, OrderEvent.PAY, actor)
        payments = build_payments(tenders, current.pricing.total, now)
        updated = paid.model_copy(
            update={
                "payments": [*current.payments, *payments],
                "version": current.version + 1,
                "updated_at": now,
            }
        )
        self._orders.save(updated, current.version)
        self._audit.record(
            AuditRecord(
                order_id=order_id,
                business_date=current.business_date,
                event="order.paid",
                actor_id=actor.id,
                actor_role=actor.role.value,
                occurred_at=now,
                from_status=current.status.value,
                to_status=updated.status.value,
                reason="counter payment",
            )
        )
        self._publish(updated, "order.paid")
        return updated

    def _publish(self, order: Order, event_type: str) -> None:
        self._publisher.publish(
            {
                "type": event_type,
                "orderId": order.order_id,
                "branchId": order.branch_id,
                "status": order.status.value,
                "paymentStatus": order.payment_status.value,
                "version": order.version,
            }
        )

    def issue_token(self, order: Order) -> tuple[str, datetime]:
        return self._tokens.issue(order.order_id, self._now(), self._token_ttl_hours)

    def verify_token(self, order_id: str, token: str) -> None:
        self._tokens.verify(token, order_id, self._now())

    def list_by_status(self, status: OrderStatus, limit: int = 50) -> list[Order]:
        return self._orders.list_by_status(status.value, limit)

    def list_by_statuses(self, statuses: list[OrderStatus], limit: int = 50) -> list[Order]:
        found: list[Order] = []
        for status in statuses:
            found.extend(self._orders.list_by_status(status.value, limit))
        return sorted(found, key=lambda order: order.created_at)

    def list_by_day(self, business_date: str) -> list[Order]:
        return self._orders.list_by_day(business_date)

    def get_by_number(self, order_number: int) -> Order | None:
        day = business_date(self._now(), self._timezone)
        return self._orders.find_by_number(day, order_number)

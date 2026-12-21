"""Order creation, status and the phase-1 staff transition endpoint."""

from datetime import UTC, datetime
from typing import Annotated
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request

from kiosk.api.deps import get_actor, get_order_service
from kiosk.api.routers.payments import refund_gateway_payments, remember_session
from kiosk.api.schemas import (
    DiscountRequest,
    OrderCreatedResponse,
    OrderCreateRequest,
    OrderView,
    PaymentRequest,
    SimulateQrRequest,
    TransitionRequest,
    TransitionResponse,
)
from kiosk.config import get_settings
from kiosk.domain.orders.commands import CreateOrder
from kiosk.domain.orders.models import Order, OrderEvent, OrderStatus, PaymentStatus
from kiosk.domain.orders.service import OrderService
from kiosk.domain.orders.state_machine import Actor, Role
from kiosk.domain.payment_config import active_provider
from kiosk.domain.payment_providers import PaymentProvider, ProviderError
from kiosk.domain.payments import PaymentMethod, PaymentTender
from kiosk.domain.payments_qr import QrPayment, checkout_qr, create_fake_qr, verify_intent

router = APIRouter(prefix="/v1/orders", tags=["orders"])
OrderServiceDep = Annotated[OrderService, Depends(get_order_service)]
ActorDep = Annotated[Actor, Depends(get_actor)]


@router.post("", response_model=OrderCreatedResponse, status_code=201)
def create_order(
    request: Request,
    body: OrderCreateRequest,
    service: OrderServiceDep,
    idempotency_key: Annotated[str, Header(alias="Idempotency-Key", min_length=1)],
) -> OrderCreatedResponse:
    """Create an order from the server-owned cart. Idempotent by header."""
    correlation_id = str(getattr(request.state, "request_id", "unknown"))
    order = service.create_from_cart(
        CreateOrder(
            session_id=body.session_id,
            order_type=body.order_type,
            source=body.source,
            table_id=body.table_id,
            discount=body.discount,
            customer_phone=body.customer_phone,
            sms_consent=body.sms_consent,
            idempotency_key=idempotency_key,
            correlation_id=correlation_id,
        )
    )
    token, expires_at = service.issue_token(order)
    return OrderCreatedResponse(
        order=OrderView.from_order(order),
        token=token,
        token_expires_at=expires_at,
    )


@router.get("", response_model=list[OrderView])
def list_orders(
    service: OrderServiceDep,
    _actor: ActorDep,
    statuses: Annotated[str | None, Query()] = None,
) -> list[OrderView]:
    """Staff queue. The actor header is a phase-1 auth placeholder."""
    requested = statuses.split(",") if statuses else ["placed", "preparing", "ready"]
    try:
        parsed = [OrderStatus(value) for value in requested]
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Unknown order status") from error
    return [OrderView.from_order(order) for order in service.list_by_statuses(parsed)]


@router.get("/{order_id}", response_model=OrderView)
def get_order(
    order_id: str,
    service: OrderServiceDep,
    token: Annotated[str, Query(min_length=1)],
) -> OrderView:
    """Customer status lookup with a signed order token."""
    service.verify_token(order_id, token)
    return OrderView.from_order(service.get(order_id))


@router.post("/{order_id}/discount", response_model=OrderView)
def apply_discount(
    order_id: str,
    body: DiscountRequest,
    service: OrderServiceDep,
    actor: ActorDep,
) -> OrderView:
    """Staff-only senior/PWD discount, before payment."""
    order = service.apply_discount(
        order_id=order_id,
        discount=body.discount,
        actor=actor,
        expected_version=body.expected_version,
    )
    return OrderView.from_order(order)


@router.post("/{order_id}/payments", response_model=OrderView)
def record_payment(
    order_id: str,
    body: PaymentRequest,
    service: OrderServiceDep,
    actor: ActorDep,
) -> OrderView:
    """Record counter tenders and mark the order paid."""
    order = service.record_payment(
        order_id=order_id,
        tenders=body.tenders,
        actor=actor,
        expected_version=body.expected_version,
    )
    return OrderView.from_order(order)


@router.post("/{order_id}/payments/qr", response_model=QrPayment)
def create_qr_payment(
    order_id: str,
    service: OrderServiceDep,
    origin: str | None = None,
) -> QrPayment:
    """Create a demo GCash/Maya QR intent for an unpaid order."""
    order = service.get(order_id)
    if order.payment_status is not PaymentStatus.UNPAID:
        raise HTTPException(status_code=409, detail="Order is already paid")
    if order.status is OrderStatus.CANCELLED:
        raise HTTPException(status_code=409, detail="Order is cancelled")
    provider = active_provider()
    if provider is not None:
        return _gateway_checkout(provider, order, origin)
    secret = get_settings().order_token_secret
    return create_fake_qr(
        order.order_id,
        order.pricing.total,
        datetime.now(UTC),
        secret,
        origin=origin or "https://demo.paymongo.local",
        order_number=order.order_number_display,
    )


def _gateway_checkout(provider: PaymentProvider, order: Order, origin: str | None) -> QrPayment:
    """Hosted Stripe/PayMongo checkout; the QR opens it on the customer's phone."""
    base = (origin or "").rstrip("/")
    query = urlencode({"order": order.order_id, "n": order.order_number_display})
    try:
        checkout = provider.create_checkout(
            order_id=order.order_id,
            order_number=str(order.order_number_display),
            amount=order.pricing.total,
            success_url=f"{base}/pay/?{query}&return=1",
            cancel_url=f"{base}/pay/?{query}&cancelled=1",
        )
    except ProviderError as error:
        raise HTTPException(status_code=502, detail=f"Payment provider error: {error}") from error
    remember_session(order.order_id, checkout.provider, checkout.session_id)
    return checkout_qr(
        checkout.provider, checkout.session_id, checkout.url, order.pricing.total, datetime.now(UTC)
    )


@router.post("/{order_id}/payments/qr/simulate", response_model=OrderView)
def simulate_qr_payment(
    order_id: str,
    body: SimulateQrRequest,
    service: OrderServiceDep,
) -> OrderView:
    """Local-only fake of the PayMongo payment.paid webhook."""
    if not get_settings().payments_fake_enabled:
        raise HTTPException(status_code=404, detail="Not found")
    if not verify_intent(order_id, body.intent_id, get_settings().order_token_secret):
        raise HTTPException(status_code=403, detail="Invalid payment link")
    order = service.get(order_id)
    if order.payment_status is PaymentStatus.PAID:
        return OrderView.from_order(order)
    paid = service.record_payment(
        order_id=order_id,
        tenders=[
            PaymentTender(
                method=PaymentMethod.GCASH,
                amount=order.pricing.total,
                reference=body.intent_id,
            )
        ],
        actor=Actor(id="paymongo-fake", role=Role.SYSTEM),
        expected_version=order.version,
    )
    return OrderView.from_order(paid)


@router.post("/{order_id}/transitions", response_model=TransitionResponse)
def transition_order(
    order_id: str,
    body: TransitionRequest,
    service: OrderServiceDep,
    actor: ActorDep,
) -> TransitionResponse:
    """Phase 1 staff endpoint. Cognito replaces the actor header in phase 2."""
    if body.event is OrderEvent.REFUND:
        refund_gateway_payments(service.get(order_id))
    order = service.transition(
        order_id=order_id,
        event=body.event,
        actor=actor,
        expected_version=body.expected_version,
        reason=body.reason,
    )
    return TransitionResponse(order=OrderView.from_order(order))

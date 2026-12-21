"""Hosted-checkout payments (Stripe test/live, PayMongo test/live): verify, webhook, refund.

Paid state only ever comes from the provider, via a server-side session retrieve or a webhook with
a verified signature. The browser return page just asks the server to verify.
"""

from __future__ import annotations

import logging
import time
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from kiosk.adapters.dynamodb.table import get_table
from kiosk.api.deps import get_order_service
from kiosk.api.schemas import OrderView
from kiosk.domain.orders.models import Order, PaymentStatus
from kiosk.domain.orders.service import OrderService
from kiosk.domain.orders.state_machine import Actor, Role
from kiosk.domain.payment_config import active_provider, provider_by_name
from kiosk.domain.payment_providers import (
    InvalidSignatureError,
    PaidSession,
    PaymentProvider,
    ProviderError,
)
from kiosk.domain.payments import PaymentMethod, PaymentTender

logger = logging.getLogger(__name__)
router = APIRouter(tags=["payments"])
OrderServiceDep = Annotated[OrderService, Depends(get_order_service)]
SESSION_TTL_SECONDS = 24 * 3600


def remember_session(order_id: str, provider: str, session_id: str) -> None:
    get_table().put_item(
        Item={
            "PK": f"PAYSESSION#{order_id}",
            "SK": "CURRENT",
            "provider": provider,
            "sessionId": session_id,
            "expiresAt": int(time.time()) + SESSION_TTL_SECONDS,
        }
    )


def _stored_session(order_id: str) -> dict[str, str] | None:
    item = get_table().get_item(Key={"PK": f"PAYSESSION#{order_id}", "SK": "CURRENT"}).get("Item")
    return {k: str(v) for k, v in item.items()} if item else None


def settle(service: OrderService, provider: PaymentProvider, paid: PaidSession) -> Order | None:
    """Record a provider-confirmed payment once. Returns the order, or None if it does not match."""
    order = service.get(paid.order_id)
    if order.payment_status is PaymentStatus.PAID:
        return order
    if order.payment_status is not PaymentStatus.UNPAID or paid.amount != order.pricing.total:
        logger.warning("payment does not match order", extra={"order": paid.order_id})
        return None
    return service.record_payment(
        order_id=order.order_id,
        tenders=[
            PaymentTender(
                method=PaymentMethod(paid.method),
                amount=order.pricing.total,
                reference=f"{provider.name}:{paid.reference}",
            )
        ],
        actor=Actor(id=f"{provider.name}-webhook", role=Role.SYSTEM),
        expected_version=order.version,
    )


@router.get("/v1/orders/{order_id}/payments/verify", response_model=OrderView)
def verify_checkout(order_id: str, service: OrderServiceDep) -> OrderView:
    """Return page and kiosk poll: ask the provider whether this order's checkout is paid."""
    order = service.get(order_id)
    provider = active_provider()
    stored = _stored_session(order_id)
    if order.payment_status is PaymentStatus.UNPAID and provider and stored:
        if stored["provider"] != provider.name:
            return OrderView.from_order(order)
        try:
            paid = provider.retrieve_paid(stored["sessionId"])
        except ProviderError as error:
            raise HTTPException(status_code=502, detail=str(error)) from error
        if paid is not None and paid.order_id == order_id:
            order = settle(service, provider, paid) or order
    return OrderView.from_order(order)


@router.post("/v1/payments/webhook/{provider_name}")
async def webhook(
    provider_name: str,
    request: Request,
    service: OrderServiceDep,
    stripe_signature: Annotated[str | None, Header()] = None,
    paymongo_signature: Annotated[str | None, Header()] = None,
) -> dict[str, bool]:
    """Provider callback. Rejected unless the signature verifies against the webhook secret."""
    provider = provider_by_name(provider_name)
    if provider is None:
        raise HTTPException(status_code=404, detail="Not found")
    signature = stripe_signature if provider_name == "stripe" else paymongo_signature
    try:
        paid = provider.parse_webhook(await request.body(), signature or "")
    except InvalidSignatureError as error:
        raise HTTPException(status_code=400, detail="Invalid signature") from error
    if paid is not None:
        settle(service, provider, paid)
    return {"received": True}


def refund_gateway_payments(order: Order) -> None:
    """Refund provider-collected tenders (reference provider:id); 502 if the provider fails."""
    for payment in order.payments:
        name, _, ref = (payment.reference or "").partition(":")
        provider = provider_by_name(name)
        if provider is None or not ref:
            continue
        try:
            provider.refund(ref, payment.amount)
        except ProviderError as error:
            raise HTTPException(
                status_code=502, detail=f"Provider refund failed: {error}"
            ) from error

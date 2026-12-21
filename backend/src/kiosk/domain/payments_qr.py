"""QR payment intent behind a provider boundary.

The fake provider produces a scannable QR that points at a demo URL. The
PayMongo adapter replaces this module without changing the order flow.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
from datetime import datetime, timedelta
from urllib.parse import urlencode

import qrcode  # type: ignore[import-untyped]
import qrcode.image.svg  # type: ignore[import-untyped]

from kiosk.domain.base import CamelModel


class QrPayment(CamelModel):
    intent_id: str
    provider: str = "fake"
    amount: int
    qr_image_url: str
    expires_at: datetime
    checkout_url: str | None = None


def intent_for(order_id: str, secret: str) -> str:
    """A payment intent id only the server can mint for this order (pay links cannot be forged)."""
    digest = hmac.new(secret.encode(), f"qr:{order_id}".encode(), hashlib.sha256).hexdigest()
    return f"pi_{digest[:24]}"


def verify_intent(order_id: str, intent_id: str, secret: str) -> bool:
    return hmac.compare_digest(intent_for(order_id, secret), intent_id)


def qr_data_uri(payload: str) -> str:
    image = qrcode.make(payload, image_factory=qrcode.image.svg.SvgPathImage)
    buffer = io.BytesIO()
    image.save(buffer)
    return f"data:image/svg+xml;base64,{base64.b64encode(buffer.getvalue()).decode()}"


def checkout_qr(
    provider: str, session_id: str, checkout_url: str, amount: int, now: datetime
) -> QrPayment:
    """A QR of the provider's hosted checkout page (GCash/Maya/card in test or live mode)."""
    return QrPayment(
        intent_id=session_id,
        provider=provider,
        amount=amount,
        qr_image_url=qr_data_uri(checkout_url),
        expires_at=now + timedelta(minutes=30),
        checkout_url=checkout_url,
    )


def create_fake_qr(
    order_id: str,
    amount: int,
    now: datetime,
    secret: str,
    origin: str = "https://demo.paymongo.local",
    order_number: str = "",
) -> QrPayment:
    """The QR opens the demo pay page on this deployment; paying there marks the order paid."""
    intent_id = intent_for(order_id, secret)
    query = urlencode({"order": order_id, "intent": intent_id, "amount": amount, "n": order_number})
    payload = f"{origin.rstrip('/')}/pay/?{query}"
    return QrPayment(
        intent_id=intent_id,
        amount=amount,
        qr_image_url=qr_data_uri(payload),
        expires_at=now + timedelta(minutes=30),
    )

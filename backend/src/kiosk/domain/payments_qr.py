"""QR payment intent behind a provider boundary.

The fake provider produces a scannable QR that points at a demo URL. The
PayMongo adapter replaces this module without changing the order flow.
"""

from __future__ import annotations

import base64
import io
from datetime import datetime, timedelta

import qrcode  # type: ignore[import-untyped]
import qrcode.image.svg  # type: ignore[import-untyped]

from kiosk.adapters.ids import new_id
from kiosk.domain.base import CamelModel


class QrPayment(CamelModel):
    intent_id: str
    provider: str = "fake"
    amount: int
    qr_image_url: str
    expires_at: datetime


def create_fake_qr(order_id: str, amount: int, now: datetime) -> QrPayment:
    intent_id = new_id("pi")
    payload = f"https://demo.paymongo.local/qr/{intent_id}?order={order_id}&amount={amount}"
    image = qrcode.make(payload, image_factory=qrcode.image.svg.SvgPathImage)
    buffer = io.BytesIO()
    image.save(buffer)
    encoded = base64.b64encode(buffer.getvalue()).decode()
    return QrPayment(
        intent_id=intent_id,
        amount=amount,
        qr_image_url=f"data:image/svg+xml;base64,{encoded}",
        expires_at=now + timedelta(minutes=30),
    )

"""Signed, short-lived order status tokens."""

from __future__ import annotations

import base64
import hashlib
import hmac
from datetime import UTC, datetime, timedelta

from kiosk.domain.errors import UnauthorizedError


def _b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def _unb64(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


class OrderTokenCodec:
    """HMAC-SHA256 token scoped to one order id."""

    def __init__(self, secret: str) -> None:
        if len(secret) < 8:
            raise ValueError("order token secret is too short")
        self._secret = secret.encode()

    def _sign(self, payload: str) -> str:
        return hmac.new(self._secret, payload.encode(), hashlib.sha256).hexdigest()

    def issue(self, order_id: str, now: datetime, ttl_hours: int) -> tuple[str, datetime]:
        expires_at = now + timedelta(hours=ttl_hours)
        payload = f"{order_id}|{int(expires_at.timestamp())}"
        token = f"{_b64(payload.encode())}.{self._sign(payload)}"
        return token, expires_at

    def verify(self, token: str, order_id: str, now: datetime) -> None:
        try:
            encoded, signature = token.split(".", 1)
            payload = _unb64(encoded).decode()
            token_order_id, expires_raw = payload.split("|", 1)
            expires_at = datetime.fromtimestamp(int(expires_raw), tz=UTC)
        except (ValueError, UnicodeDecodeError) as error:
            raise UnauthorizedError("invalid order token") from error
        if not hmac.compare_digest(signature, self._sign(payload)):
            raise UnauthorizedError("invalid order token")
        if token_order_id != order_id:
            raise UnauthorizedError("order token does not match")
        if expires_at <= now:
            raise UnauthorizedError("order token has expired")

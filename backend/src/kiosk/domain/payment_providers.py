"""Hosted-checkout payment providers behind one interface: stripe and paymongo (test or live keys).

`mock` is the built-in demo QR (see payments_qr.py). The real providers use the hosted checkout
page, so the kiosk never handles card or wallet data. Paid status is always confirmed server side
(retrieve the session, or a signature-verified webhook), never trusted from the browser redirect.

HTTP goes through an injectable function so every call shape is unit tested without a network.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

from kiosk.domain.errors import ValidationError

HttpFn = Callable[[str, str, dict[str, str], bytes | None], tuple[int, dict[str, Any]]]
WEBHOOK_TOLERANCE_SECONDS = 300
HTTP_TIMEOUT_SECONDS = 15


class ProviderError(Exception):
    """The provider rejected a call or could not be reached."""


class InvalidSignatureError(Exception):
    """A webhook failed signature verification."""


@dataclass(frozen=True)
class Checkout:
    provider: str
    session_id: str
    url: str


@dataclass(frozen=True)
class PaidSession:
    """A confirmed payment for one order. `reference` is what refunds need."""

    order_id: str
    amount: int
    method: str  # gcash | maya | other
    reference: str


class PaymentProvider(Protocol):
    name: str

    def create_checkout(
        self, *, order_id: str, order_number: str, amount: int, success_url: str, cancel_url: str
    ) -> Checkout: ...

    def retrieve_paid(self, session_id: str) -> PaidSession | None: ...

    def parse_webhook(self, payload: bytes, signature: str) -> PaidSession | None: ...

    def refund(self, reference: str, amount: int) -> str: ...


def urllib_http(
    method: str, url: str, headers: dict[str, str], body: bytes | None
) -> tuple[int, dict[str, Any]]:
    if not url.startswith("https://"):
        raise ProviderError("payment provider URL must be https")
    request = urllib.request.Request(url, data=body, method=method, headers=headers)  # noqa: S310
    try:
        # nosemgrep
        with urllib.request.urlopen(  # noqa: S310  # nosec B310
            request, timeout=HTTP_TIMEOUT_SECONDS
        ) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            return error.code, json.loads(raw) if raw else {}
        except ValueError:
            return error.code, {}
    except (urllib.error.URLError, TimeoutError) as error:
        raise ProviderError("payment provider unreachable") from error


def _default_http(
    method: str, url: str, headers: dict[str, str], body: bytes | None
) -> tuple[int, dict[str, Any]]:
    return urllib_http(method, url, headers, body)  # looked up at call time so tests can patch


def _parse_signature_header(header: str) -> dict[str, str]:
    parts: dict[str, str] = {}
    for item in header.split(","):
        key, _, value = item.strip().partition("=")
        if key:
            parts[key] = value
    return parts


def _check_hmac(secret: str, timestamp: str, payload: bytes, candidates: list[str]) -> None:
    try:
        age = abs(time.time() - int(timestamp))
    except ValueError as error:
        raise InvalidSignatureError("bad timestamp") from error
    if age > WEBHOOK_TOLERANCE_SECONDS:
        raise InvalidSignatureError("stale webhook")
    signed = timestamp.encode() + b"." + payload
    expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, candidate) for candidate in candidates if candidate):
        raise InvalidSignatureError("signature mismatch")


def _mask(error: dict[str, Any]) -> str:
    errors = error.get("errors")
    if isinstance(errors, list) and errors and isinstance(errors[0], dict):
        return str(errors[0].get("detail", "provider error"))[:200]
    inner = error.get("error")
    if isinstance(inner, dict):
        return str(inner.get("message", "provider error"))[:200]
    return "provider error"


class StripeProvider:
    """Stripe Checkout Sessions. A `sk_test_` key is sandbox mode; no money moves."""

    name = "stripe"
    api = "https://api.stripe.com/v1"

    def __init__(
        self, secret_key: str, webhook_secret: str | None = None, http: HttpFn | None = None
    ) -> None:
        self._key = secret_key
        self._webhook_secret = webhook_secret or ""
        self._http: HttpFn = http or _default_http

    def _call(self, method: str, path: str, form: dict[str, str] | None = None) -> dict[str, Any]:
        token = base64.b64encode(f"{self._key}:".encode()).decode()
        headers = {"Authorization": f"Basic {token}"}
        body = None
        if form is not None:
            body = urllib.parse.urlencode(form).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        status, data = self._http(method, f"{self.api}{path}", headers, body)
        if status >= 400:
            raise ProviderError(_mask(data))
        return data

    def create_checkout(
        self, *, order_id: str, order_number: str, amount: int, success_url: str, cancel_url: str
    ) -> Checkout:
        form = {
            "mode": "payment",
            "success_url": success_url,
            "cancel_url": cancel_url,
            "client_reference_id": order_id,
            "line_items[0][quantity]": "1",
            "line_items[0][price_data][currency]": "php",
            "line_items[0][price_data][unit_amount]": str(amount),
            "line_items[0][price_data][product_data][name]": f"Order #{order_number}",
            "payment_intent_data[metadata][order_id]": order_id,
            "metadata[order_id]": order_id,
        }
        data = self._call("POST", "/checkout/sessions", form)
        return Checkout("stripe", str(data["id"]), str(data["url"]))

    def _paid(self, session: dict[str, Any]) -> PaidSession | None:
        if session.get("payment_status") != "paid":
            return None
        return PaidSession(
            order_id=str(session.get("client_reference_id") or ""),
            amount=int(session.get("amount_total") or 0),
            method="other",
            reference=str(session.get("payment_intent") or session.get("id")),
        )

    def retrieve_paid(self, session_id: str) -> PaidSession | None:
        return self._paid(self._call("GET", f"/checkout/sessions/{urllib.parse.quote(session_id)}"))

    def parse_webhook(self, payload: bytes, signature: str) -> PaidSession | None:
        parts = _parse_signature_header(signature)
        if not self._webhook_secret:
            raise InvalidSignatureError("webhook secret not configured")
        _check_hmac(self._webhook_secret, parts.get("t", ""), payload, [parts.get("v1", "")])
        event = json.loads(payload)
        if event.get("type") not in {
            "checkout.session.completed",
            "checkout.session.async_payment_succeeded",
        }:
            return None
        return self._paid(event["data"]["object"])

    def refund(self, reference: str, amount: int) -> str:
        data = self._call("POST", "/refunds", {"payment_intent": reference, "amount": str(amount)})
        return str(data["id"])


class PayMongoProvider:
    """PayMongo Checkout Sessions (GCash, Maya, card); sk_test_ keys work, live needs approval."""

    name = "paymongo"
    api = "https://api.paymongo.com/v1"
    methods = ("gcash", "paymaya", "card")

    def __init__(
        self, secret_key: str, webhook_secret: str | None = None, http: HttpFn | None = None
    ) -> None:
        self._key = secret_key
        self._webhook_secret = webhook_secret or ""
        self._http: HttpFn = http or _default_http

    def _call(self, method: str, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
        token = base64.b64encode(f"{self._key}:".encode()).decode()
        headers = {"Authorization": f"Basic {token}", "Content-Type": "application/json"}
        raw = json.dumps(body).encode() if body is not None else None
        status, data = self._http(method, f"{self.api}{path}", headers, raw)
        if status >= 400:
            raise ProviderError(_mask(data))
        return data

    def create_checkout(
        self, *, order_id: str, order_number: str, amount: int, success_url: str, cancel_url: str
    ) -> Checkout:
        attributes = {
            "line_items": [
                {
                    "currency": "PHP",
                    "amount": amount,
                    "name": f"Order #{order_number}",
                    "quantity": 1,
                }
            ],
            "payment_method_types": list(self.methods),
            "success_url": success_url,
            "cancel_url": cancel_url,
            "reference_number": order_id,
            "description": f"Order #{order_number}",
            "send_email_receipt": False,
            "show_description": True,
            "metadata": {"order_id": order_id},
        }
        data = self._call("POST", "/checkout_sessions", {"data": {"attributes": attributes}})[
            "data"
        ]
        return Checkout("paymongo", str(data["id"]), str(data["attributes"]["checkout_url"]))

    @staticmethod
    def _method(payment: dict[str, Any]) -> str:
        source = str(payment.get("source", {}).get("type", ""))
        return {"gcash": "gcash", "paymaya": "maya"}.get(source, "other")

    def _paid(self, attributes: dict[str, Any]) -> PaidSession | None:
        for payment in attributes.get("payments") or []:
            inner = payment.get("attributes", payment)
            if inner.get("status") == "paid":
                return PaidSession(
                    order_id=str(attributes.get("reference_number") or ""),
                    amount=int(inner.get("amount") or 0),
                    method=self._method(inner),
                    reference=str(payment.get("id", "")),
                )
        return None

    def retrieve_paid(self, session_id: str) -> PaidSession | None:
        data = self._call("GET", f"/checkout_sessions/{urllib.parse.quote(session_id)}")["data"]
        return self._paid(data["attributes"])

    def parse_webhook(self, payload: bytes, signature: str) -> PaidSession | None:
        parts = _parse_signature_header(signature)
        if not self._webhook_secret:
            raise InvalidSignatureError("webhook secret not configured")
        # te = test-mode signature, li = live-mode signature; the one for the other mode is empty
        _check_hmac(
            self._webhook_secret,
            parts.get("t", ""),
            payload,
            [parts.get("te", ""), parts.get("li", "")],
        )
        event = json.loads(payload)["data"]["attributes"]
        if event.get("type") != "checkout_session.payment.paid":
            return None
        return self._paid(event["data"]["attributes"])

    def refund(self, reference: str, amount: int) -> str:
        body = {
            "data": {
                "attributes": {
                    "amount": amount,
                    "payment_id": reference,
                    "reason": "requested_by_customer",
                }
            }
        }
        return str(self._call("POST", "/refunds", body)["data"]["id"])


def build_provider(
    name: str, *, stripe_key: str, stripe_webhook: str, paymongo_key: str, paymongo_webhook: str
) -> PaymentProvider | None:
    """None means the built-in mock. A real provider without its key is a configuration error."""
    if name == "mock":
        return None
    if name == "stripe" and stripe_key:
        return StripeProvider(stripe_key, stripe_webhook)
    if name == "paymongo" and paymongo_key:
        return PayMongoProvider(paymongo_key, paymongo_webhook)
    raise ValidationError(f"Payment provider '{name}' is not configured")

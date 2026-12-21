"""Stripe and PayMongo request shapes, paid detection, webhook signatures, refunds (no network)."""

import hashlib
import hmac
import json
import time
from typing import Any
from urllib.parse import parse_qs

import pytest

from kiosk.domain.errors import ValidationError
from kiosk.domain.payment_providers import (
    InvalidSignatureError,
    PayMongoProvider,
    ProviderError,
    StripeProvider,
    build_provider,
)


class FakeHttp:
    def __init__(self, *responses: tuple[int, dict[str, Any]]) -> None:
        self.responses = list(responses)
        self.calls: list[tuple[str, str, dict[str, str], bytes | None]] = []

    def __call__(
        self, method: str, url: str, headers: dict[str, str], body: bytes | None
    ) -> tuple[int, dict[str, Any]]:
        self.calls.append((method, url, headers, body))
        return self.responses.pop(0)


def _sign(secret: str, payload: bytes, stamp: int | None = None) -> tuple[str, str]:
    stamp = stamp if stamp is not None else int(time.time())
    digest = hmac.new(secret.encode(), f"{stamp}.".encode() + payload, hashlib.sha256).hexdigest()
    return str(stamp), digest


CHECKOUT = {
    "order_id": "ord_1",
    "order_number": "007",
    "amount": 12500,
    "success_url": "https://k/pay/?return=1",
    "cancel_url": "https://k/pay/?cancelled=1",
}


def test_stripe_checkout_request_is_a_php_hosted_session() -> None:
    http = FakeHttp(
        (200, {"id": "cs_test_1", "url": "https://checkout.stripe.com/c/pay/cs_test_1"})
    )
    checkout = StripeProvider("sk_test_abc", http=http).create_checkout(**CHECKOUT)
    method, url, headers, body = http.calls[0]
    form = parse_qs((body or b"").decode())
    assert (method, url) == ("POST", "https://api.stripe.com/v1/checkout/sessions")
    assert headers["Authorization"].startswith("Basic ")
    assert form["line_items[0][price_data][currency]"] == ["php"]
    assert form["line_items[0][price_data][unit_amount]"] == ["12500"]
    assert form["client_reference_id"] == ["ord_1"]
    assert checkout.session_id == "cs_test_1"
    assert checkout.url.startswith("https://checkout.stripe.com/")


def test_stripe_paid_detection_and_errors() -> None:
    paid = {
        "payment_status": "paid",
        "client_reference_id": "ord_1",
        "amount_total": 12500,
        "payment_intent": "pi_1",
    }
    provider = StripeProvider(
        "sk_test_abc", http=FakeHttp((200, paid), (200, {**paid, "payment_status": "unpaid"}))
    )
    result = provider.retrieve_paid("cs_1")
    assert result is not None and (result.order_id, result.amount, result.reference) == (
        "ord_1",
        12500,
        "pi_1",
    )
    assert provider.retrieve_paid("cs_1") is None
    failing = StripeProvider("sk_test_abc", http=FakeHttp((401, {"error": {"message": "bad key"}})))
    with pytest.raises(ProviderError, match="bad key"):
        failing.retrieve_paid("cs_1")


def test_stripe_webhook_signature_and_event_filter() -> None:
    secret = "whsec_test"  # noqa: S105
    session = {
        "payment_status": "paid",
        "client_reference_id": "ord_1",
        "amount_total": 100,
        "payment_intent": "pi_9",
    }
    payload = json.dumps(
        {"type": "checkout.session.completed", "data": {"object": session}}
    ).encode()
    stamp, digest = _sign(secret, payload)
    provider = StripeProvider("sk_test_abc", secret)
    paid = provider.parse_webhook(payload, f"t={stamp},v1={digest}")
    assert paid is not None and paid.reference == "pi_9"
    other = json.dumps({"type": "charge.refunded", "data": {"object": {}}}).encode()
    stamp, digest = _sign(secret, other)
    assert provider.parse_webhook(other, f"t={stamp},v1={digest}") is None
    with pytest.raises(InvalidSignatureError):
        provider.parse_webhook(payload, f"t={stamp},v1={'0' * 64}")
    old_stamp, old_digest = _sign(secret, payload, int(time.time()) - 3600)
    with pytest.raises(InvalidSignatureError, match="stale"):
        provider.parse_webhook(payload, f"t={old_stamp},v1={old_digest}")
    with pytest.raises(InvalidSignatureError):
        StripeProvider("sk_test_abc").parse_webhook(payload, "t=1,v1=x")


def test_stripe_refund_targets_the_payment_intent() -> None:
    http = FakeHttp((200, {"id": "re_1"}))
    assert StripeProvider("sk_test_abc", http=http).refund("pi_1", 5000) == "re_1"
    form = parse_qs((http.calls[0][3] or b"").decode())
    assert form == {"payment_intent": ["pi_1"], "amount": ["5000"]}


def test_paymongo_checkout_request_offers_gcash_maya_and_card() -> None:
    http = FakeHttp(
        (200, {"data": {"id": "cs_pm1", "attributes": {"checkout_url": "https://pm.link/cs_pm1"}}})
    )
    checkout = PayMongoProvider("sk_test_abc", http=http).create_checkout(**CHECKOUT)
    method, url, headers, body = http.calls[0]
    attrs = json.loads(body or b"{}")["data"]["attributes"]
    assert (method, url) == ("POST", "https://api.paymongo.com/v1/checkout_sessions")
    assert headers["Authorization"].startswith("Basic ")
    assert attrs["payment_method_types"] == ["gcash", "paymaya", "card"]
    assert attrs["line_items"][0]["amount"] == 12500
    assert attrs["line_items"][0]["currency"] == "PHP"
    assert attrs["reference_number"] == "ord_1"
    assert (checkout.session_id, checkout.url) == ("cs_pm1", "https://pm.link/cs_pm1")


def _pm_session(status: str, source: str = "gcash") -> dict[str, Any]:
    return {
        "data": {
            "attributes": {
                "reference_number": "ord_1",
                "payments": [
                    {
                        "id": "pay_1",
                        "attributes": {
                            "status": status,
                            "amount": 12500,
                            "source": {"type": source},
                        },
                    }
                ],
            }
        }
    }


def test_paymongo_paid_detection_maps_wallets() -> None:
    http = FakeHttp(
        (200, _pm_session("paid", "paymaya")),
        (200, _pm_session("pending")),
        (200, {"data": {"attributes": {}}}),
    )
    provider = PayMongoProvider("sk_test_abc", http=http)
    paid = provider.retrieve_paid("cs_pm1")
    assert paid is not None and (paid.method, paid.reference, paid.order_id) == (
        "maya",
        "pay_1",
        "ord_1",
    )
    assert provider.retrieve_paid("cs_pm1") is None
    assert provider.retrieve_paid("cs_pm1") is None


def test_paymongo_webhook_accepts_test_and_live_signature_slots() -> None:
    secret = "whsk_test"  # noqa: S105
    inner = _pm_session("paid")["data"]
    payload = json.dumps(
        {"data": {"attributes": {"type": "checkout_session.payment.paid", "data": inner}}}
    ).encode()
    stamp, digest = _sign(secret, payload)
    provider = PayMongoProvider("sk_test_abc", secret)
    assert provider.parse_webhook(payload, f"t={stamp},te={digest},li=") is not None
    assert provider.parse_webhook(payload, f"t={stamp},te=,li={digest}") is not None
    with pytest.raises(InvalidSignatureError):
        provider.parse_webhook(payload, f"t={stamp},te=deadbeef,li=")
    ignored = json.dumps(
        {"data": {"attributes": {"type": "source.chargeable", "data": {}}}}
    ).encode()
    stamp, digest = _sign(secret, ignored)
    assert provider.parse_webhook(ignored, f"t={stamp},te={digest},li=") is None


def test_paymongo_refund_uses_the_payment_id() -> None:
    http = FakeHttp((200, {"data": {"id": "rfd_1"}}))
    assert PayMongoProvider("sk_test_abc", http=http).refund("pay_1", 5000) == "rfd_1"
    attrs = json.loads(http.calls[0][3] or b"{}")["data"]["attributes"]
    assert attrs == {"amount": 5000, "payment_id": "pay_1", "reason": "requested_by_customer"}


def test_build_provider_selects_or_rejects() -> None:
    kwargs = {
        "stripe_key": "",
        "stripe_webhook": "",
        "paymongo_key": "sk_test_x",
        "paymongo_webhook": "",
    }
    assert build_provider("mock", **kwargs) is None
    provider = build_provider("paymongo", **kwargs)
    assert provider is not None and provider.name == "paymongo"
    with pytest.raises(ValidationError):
        build_provider("stripe", **kwargs)

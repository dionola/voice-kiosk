"""Hosted checkout end to end through the API with a fake provider HTTP layer."""

import hashlib
import hmac
import json
import time
from typing import Any

import pytest
from fastapi.testclient import TestClient

from kiosk.config import get_settings
from kiosk.domain import payment_providers


class Gateway:
    """Pretends to be api.paymongo.com."""

    def __init__(self) -> None:
        self.paid = False
        self.refunds: list[dict[str, Any]] = []

    def __call__(
        self, method: str, url: str, headers: dict[str, str], body: bytes | None
    ) -> tuple[int, dict[str, Any]]:
        if url.endswith("/checkout_sessions") and method == "POST":
            reference = json.loads(body or b"{}")["data"]["attributes"]["reference_number"]
            self.reference = reference
            attrs = {"checkout_url": "https://pm.link/cs_1"}
            return 200, {"data": {"id": "cs_1", "attributes": attrs}}
        if url.endswith("/refunds"):
            self.refunds.append(json.loads(body or b"{}"))
            return 200, {"data": {"id": "rfd_1"}}
        payments = (
            [
                {
                    "id": "pay_1",
                    "attributes": {
                        "status": "paid",
                        "amount": self.amount,
                        "source": {"type": "gcash"},
                    },
                }
            ]
            if self.paid
            else []
        )
        return 200, {
            "data": {"attributes": {"reference_number": self.reference, "payments": payments}}
        }


@pytest.fixture
def gateway(monkeypatch: pytest.MonkeyPatch) -> Gateway:
    gateway = Gateway()
    monkeypatch.setenv("PAYMENT_PROVIDER", "paymongo")
    monkeypatch.setenv("PAYMONGO_SECRET_KEY", "sk_test_x")
    monkeypatch.setenv("PAYMONGO_WEBHOOK_SECRET", "whsk_test")
    monkeypatch.setattr(payment_providers, "urllib_http", gateway)
    get_settings.cache_clear()
    return gateway


def _order(client: TestClient) -> dict[str, Any]:
    session = client.post("/v1/sessions").json()["sessionId"]
    client.post(
        f"/v1/sessions/{session}/cart/lines", json={"itemId": "1-pc-chickenjoy", "quantity": 1}
    )
    created = client.post(
        "/v1/orders",
        json={"sessionId": session, "orderType": "dine-in"},
        headers={"Idempotency-Key": "gw-key"},
    )
    return created.json()["order"]


def test_checkout_then_server_side_verify_marks_paid(client: TestClient, gateway: Gateway) -> None:
    order = _order(client)
    gateway.amount = order["pricing"]["total"]
    qr = client.post(
        f"/v1/orders/{order['orderId']}/payments/qr", params={"origin": "https://k.example"}
    )
    assert qr.status_code == 200, qr.text
    body = qr.json()
    assert (body["provider"], body["checkoutUrl"]) == ("paymongo", "https://pm.link/cs_1")
    assert body["qrImageUrl"].startswith("data:image/svg+xml")
    pending = client.get(f"/v1/orders/{order['orderId']}/payments/verify")
    assert pending.json()["paymentStatus"] == "unpaid"
    gateway.paid = True
    paid = client.get(f"/v1/orders/{order['orderId']}/payments/verify")
    assert paid.json()["paymentStatus"] == "paid"
    assert paid.json()["payments"][0]["reference"] == "paymongo:pay_1"
    assert paid.json()["payments"][0]["method"] == "gcash"
    # the browser cannot fake it: the demo simulate endpoint does not accept a gateway session id
    again = client.get(f"/v1/orders/{order['orderId']}/payments/verify")
    assert again.json()["paymentStatus"] == "paid"


def test_webhook_requires_a_valid_signature(client: TestClient, gateway: Gateway) -> None:
    order = _order(client)
    gateway.amount = order["pricing"]["total"]
    gateway.reference = order["orderId"]
    inner = {
        "reference_number": order["orderId"],
        "payments": [
            {
                "id": "pay_7",
                "attributes": {
                    "status": "paid",
                    "amount": gateway.amount,
                    "source": {"type": "paymaya"},
                },
            }
        ],
    }
    payload = json.dumps(
        {
            "data": {
                "attributes": {
                    "type": "checkout_session.payment.paid",
                    "data": {"attributes": inner},
                }
            }
        }
    ).encode()
    stamp = str(int(time.time()))
    digest = hmac.new(b"whsk_test", f"{stamp}.".encode() + payload, hashlib.sha256).hexdigest()
    bad = client.post(
        "/v1/payments/webhook/paymongo",
        content=payload,
        headers={"Paymongo-Signature": f"t={stamp},te=00,li="},
    )
    assert bad.status_code == 400
    wrong_provider = client.post("/v1/payments/webhook/stripe", content=payload)
    assert wrong_provider.status_code == 404
    ok = client.post(
        "/v1/payments/webhook/paymongo",
        content=payload,
        headers={"Paymongo-Signature": f"t={stamp},te={digest},li="},
    )
    assert ok.status_code == 200
    view = client.get(f"/v1/orders/{order['orderId']}/payments/verify").json()
    assert view["paymentStatus"] == "paid"
    assert view["payments"][0]["method"] == "maya"


def test_refund_calls_the_provider(client: TestClient, gateway: Gateway) -> None:
    order = _order(client)
    gateway.amount = order["pricing"]["total"]
    client.post(f"/v1/orders/{order['orderId']}/payments/qr")
    gateway.paid = True
    paid = client.get(f"/v1/orders/{order['orderId']}/payments/verify").json()
    refunded = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "refund", "expectedVersion": paid["version"], "reason": "test"},
        headers={"X-Actor-Role": "manager", "X-Actor-Id": "m1"},
    )
    assert refunded.status_code == 200, refunded.text
    assert gateway.refunds[0]["data"]["attributes"]["payment_id"] == "pay_1"


def test_mock_provider_is_unchanged(client: TestClient) -> None:
    order = _order(client)
    qr = client.post(f"/v1/orders/{order['orderId']}/payments/qr").json()
    assert qr["provider"] == "fake" and qr["checkoutUrl"] is None

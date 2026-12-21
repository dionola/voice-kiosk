"""Manager audit feed."""

from fastapi.testclient import TestClient

MANAGER = {"X-Actor-Role": "manager"}
CASHIER = {"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"}


def _order(client: TestClient) -> dict:
    session = client.post("/v1/sessions").json()
    client.post(
        f"/v1/sessions/{session['sessionId']}/cart/lines",
        json={"itemId": "yumburger", "quantity": 1},
    )
    return client.post(
        "/v1/orders",
        json={"sessionId": session["sessionId"], "orderType": "dine-in"},
        headers={"Idempotency-Key": "audit-order-1"},
    ).json()["order"]


def test_audit_feed_lists_order_events(client: TestClient) -> None:
    order = _order(client)
    client.post(
        f"/v1/orders/{order['orderId']}/payments",
        json={
            "tenders": [{"method": "cash", "amount": order["pricing"]["total"]}],
            "expectedVersion": order["version"],
        },
        headers=CASHIER,
    )
    client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "start_preparing", "expectedVersion": order["version"] + 1},
        headers=CASHIER,
    )

    response = client.get("/v1/audit", params={"date": order["businessDate"]}, headers=MANAGER)
    assert response.status_code == 200, response.text
    entries = response.json()
    events = [entry["event"] for entry in entries]
    assert "order.placed" in events
    assert "order.start_preparing" in events
    entry = next(item for item in entries if item["event"] == "order.start_preparing")
    assert entry["orderNumberDisplay"] == order["orderNumberDisplay"]
    assert entry["actorRole"] == "cashier"
    assert entry["fromStatus"] == "placed"
    assert entry["toStatus"] == "preparing"


def test_audit_requires_manager(client: TestClient) -> None:
    assert client.get("/v1/audit", headers=CASHIER).status_code == 403

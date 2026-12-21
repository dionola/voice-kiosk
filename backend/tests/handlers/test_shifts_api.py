"""Shift X/Z readings over HTTP."""

from fastapi.testclient import TestClient

MANAGER = {"X-Actor-Role": "manager", "X-Actor-Id": "manager-1"}
CASHIER = {"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"}


def _paid_order(client: TestClient) -> dict:
    session = client.post("/v1/sessions").json()
    client.post(
        f"/v1/sessions/{session['sessionId']}/cart/lines",
        json={"itemId": "yumburger", "quantity": 1},
    )
    order = client.post(
        "/v1/orders",
        json={"sessionId": session["sessionId"], "orderType": "dine-in"},
        headers={"Idempotency-Key": "shift-order-1"},
    ).json()["order"]
    paid = client.post(
        f"/v1/orders/{order['orderId']}/payments",
        json={
            "tenders": [{"method": "cash", "amount": order["pricing"]["total"]}],
            "expectedVersion": order["version"],
        },
        headers=CASHIER,
    )
    assert paid.status_code == 200, paid.text
    return paid.json()


def test_shift_lifecycle_and_cash_variance(client: TestClient) -> None:
    assert client.get("/v1/shifts/current").json() is None

    opened = client.post(
        "/v1/shifts/open",
        json={"openingFloat": 100000, "openedBy": "cashier-1"},
        headers=CASHIER,
    )
    assert opened.status_code == 201, opened.text
    shift_id = opened.json()["id"]

    duplicate = client.post(
        "/v1/shifts/open",
        json={"openingFloat": 0, "openedBy": "cashier-1"},
        headers=CASHIER,
    )
    assert duplicate.status_code == 409

    order = _paid_order(client)
    summary = client.get("/v1/shifts/current/summary", headers=MANAGER)
    assert summary.status_code == 200, summary.text
    body = summary.json()
    assert body["orderCount"] == 1
    assert body["cashSales"] == order["pricing"]["total"]
    assert body["grossSales"] == order["pricing"]["total"]

    closed = client.post(
        "/v1/shifts/close",
        json={"countedCash": 100000 + order["pricing"]["total"] - 500, "closedBy": "manager-1"},
        headers=MANAGER,
    )
    assert closed.status_code == 200, closed.text
    shift = closed.json()
    assert shift["status"] == "closed"
    assert shift["expectedCash"] == 100000 + order["pricing"]["total"]
    assert shift["variance"] == -500

    assert client.get("/v1/shifts/current").json() is None
    z = client.get(f"/v1/shifts/{shift_id}/summary", headers=MANAGER)
    assert z.status_code == 200
    assert z.json()["orderCount"] == 1


def test_shift_roles_and_errors(client: TestClient) -> None:
    close_without_open = client.post(
        "/v1/shifts/close",
        json={"countedCash": 0, "closedBy": "manager-1"},
        headers=MANAGER,
    )
    assert close_without_open.status_code == 404

    client.post("/v1/shifts/open", json={"openingFloat": 0}, headers=CASHIER)
    assert client.get("/v1/shifts/current/summary", headers=CASHIER).status_code == 403
    assert (
        client.post(
            "/v1/shifts/close",
            json={"countedCash": 0, "closedBy": "manager-1"},
            headers=CASHIER,
        ).status_code
        == 403
    )
    kitchen = client.post(
        "/v1/shifts/open",
        json={"openingFloat": 0},
        headers={"X-Actor-Role": "kitchen"},
    )
    assert kitchen.status_code == 403
    assert client.get("/v1/shifts/missing/summary", headers=MANAGER).status_code == 404

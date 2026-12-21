"""Manager daily report endpoint."""

from fastapi.testclient import TestClient


def _paid_order(client: TestClient, key: str) -> dict:
    session = client.post("/v1/sessions").json()
    client.post(
        f"/v1/sessions/{session['sessionId']}/cart/lines",
        json={"itemId": "1-pc-chickenjoy", "quantity": 1},
    )
    created = client.post(
        "/v1/orders",
        json={"sessionId": session["sessionId"], "orderType": "dine-in"},
        headers={"Idempotency-Key": key},
    ).json()["order"]
    client.post(
        f"/v1/orders/{created['orderId']}/payments",
        json={
            "tenders": [{"method": "cash", "amount": created["pricing"]["total"]}],
            "expectedVersion": created["version"],
        },
        headers={"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"},
    )
    return created


def test_daily_report_requires_manager(client: TestClient) -> None:
    response = client.get(
        "/v1/reports/daily",
        params={"date": "2026-12-04"},
        headers={"X-Actor-Role": "cashier"},
    )
    assert response.status_code == 403


def test_daily_report_includes_sales_and_payments(client: TestClient) -> None:
    created = _paid_order(client, "report-key-1")

    response = client.get(
        "/v1/reports/daily",
        params={"date": created["businessDate"]},
        headers={"X-Actor-Role": "manager"},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["businessDate"] == created["businessDate"]
    assert body["orderCount"] == 1
    assert body["grossSales"] == 8500
    assert body["total"] == 8500
    assert body["payments"] == [{"method": "cash", "amount": 8500}]
    assert body["items"][0]["itemId"] == "1-pc-chickenjoy"
    assert body["items"][0]["quantity"] == 1


def test_daily_report_defaults_to_today(client: TestClient) -> None:
    created = _paid_order(client, "report-key-default")

    response = client.get("/v1/reports/daily", headers={"X-Actor-Role": "manager"})

    assert response.status_code == 200, response.text
    assert response.json()["businessDate"] == created["businessDate"]
    assert response.json()["orderCount"] == 1

"""Order HTTP surface and the phase-1 transition guard."""

from fastapi.testclient import TestClient


def _order(client: TestClient, key: str = "order-key-1") -> dict:
    session = client.post("/v1/sessions").json()
    session_id = session["sessionId"]
    added = client.post(
        f"/v1/sessions/{session_id}/cart/lines",
        json={"itemId": "1-pc-chickenjoy", "quantity": 1},
    )
    assert added.status_code == 200
    response = client.post(
        "/v1/orders",
        json={"sessionId": session_id, "orderType": "dine-in"},
        headers={"Idempotency-Key": key},
    )
    assert response.status_code == 201, response.text
    created = response.json()
    created["_sessionId"] = session_id
    return created


def test_create_order_and_read_with_token(client: TestClient) -> None:
    created = _order(client)
    order = created["order"]
    assert order["orderNumberDisplay"] == "001"
    assert order["status"] == "placed"
    assert order["paymentStatus"] == "unpaid"
    token = created["token"]
    read = client.get(f"/v1/orders/{order['orderId']}", params={"token": token})
    assert read.status_code == 200
    assert read.json()["orderId"] == order["orderId"]


def test_order_idempotency_and_conflicts(client: TestClient) -> None:
    created = _order(client)
    again = client.post(
        "/v1/orders",
        json={"sessionId": created["_sessionId"], "orderType": "dine-in"},
        headers={"Idempotency-Key": "order-key-1"},
    )
    assert again.status_code == 201
    assert again.json()["order"]["orderId"] == created["order"]["orderId"]
    other_session = client.post("/v1/sessions").json()["sessionId"]
    client.post(
        f"/v1/sessions/{other_session}/cart/lines",
        json={"itemId": "jolly-spaghetti", "quantity": 1},
    )
    conflict = client.post(
        "/v1/orders",
        json={"sessionId": other_session, "orderType": "dine-in"},
        headers={"Idempotency-Key": "order-key-1"},
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "CONFLICT"


def test_staff_order_list(client: TestClient) -> None:
    created = _order(client, "list-key")
    response = client.get(
        "/v1/orders",
        params={"statuses": "placed,preparing,ready"},
        headers={"X-Actor-Role": "cashier"},
    )
    assert response.status_code == 200
    assert [order["orderId"] for order in response.json()] == [created["order"]["orderId"]]
    invalid = client.get(
        "/v1/orders",
        params={"statuses": "nonsense"},
        headers={"X-Actor-Role": "cashier"},
    )
    assert invalid.status_code == 422
    assert client.get("/v1/orders").status_code == 422


def test_public_board_shows_preparing_numbers(client: TestClient) -> None:
    created = _order(client, "board-key")
    order = created["order"]
    paid = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "pay", "expectedVersion": order["version"]},
        headers={"X-Actor-Role": "cashier"},
    ).json()["order"]
    client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "start_preparing", "expectedVersion": paid["version"]},
        headers={"X-Actor-Role": "kitchen"},
    )
    board = client.get("/v1/board")
    assert board.status_code == 200
    assert board.json()[0]["orderNumberDisplay"] == "001"
    assert board.json()[0]["status"] == "preparing"


def test_discount_and_counter_payment(client: TestClient) -> None:
    created = _order(client, "pay-key")
    order = created["order"]
    discounted = client.post(
        f"/v1/orders/{order['orderId']}/discount",
        json={
            "discount": {
                "type": "senior",
                "idNumber": "SC-123",
                "name": "Lola",
                "covers": 1,
                "diners": 1,
            },
            "expectedVersion": order["version"],
        },
        headers={"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"},
    )
    assert discounted.status_code == 200, discounted.text
    assert discounted.json()["pricing"]["total"] == 6071
    paid = client.post(
        f"/v1/orders/{order['orderId']}/payments",
        json={
            "tenders": [{"method": "cash", "amount": 6071, "tendered": 7071}],
            "expectedVersion": discounted.json()["version"],
        },
        headers={"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"},
    )
    assert paid.status_code == 200, paid.text
    body = paid.json()
    assert body["paymentStatus"] == "paid"
    assert body["payments"][0]["change"] == 1000
    read = client.get(f"/v1/orders/{order['orderId']}", params={"token": created["token"]})
    assert read.status_code == 200
    assert read.json()["payments"][0]["amount"] == 6071
    assert read.json()["discount"]["idNumber"] == "SC-123"


def test_qr_payment_simulation(client: TestClient) -> None:
    created = _order(client, "qr-key")
    order = created["order"]
    qr = client.post(f"/v1/orders/{order['orderId']}/payments/qr")
    assert qr.status_code == 200
    intent = qr.json()
    assert intent["qrImageUrl"].startswith("data:image/svg+xml;base64,")
    paid = client.post(
        f"/v1/orders/{order['orderId']}/payments/qr/simulate",
        json={"intentId": intent["intentId"]},
    )
    assert paid.status_code == 200
    assert paid.json()["paymentStatus"] == "paid"
    assert paid.json()["payments"][0]["method"] == "gcash"


def test_sms_notification_on_ready(client: TestClient) -> None:
    session = client.post("/v1/sessions").json()["sessionId"]
    client.post(
        f"/v1/sessions/{session}/cart/lines",
        json={"itemId": "jolly-spaghetti", "quantity": 1},
    )
    created = client.post(
        "/v1/orders",
        json={
            "sessionId": session,
            "orderType": "take-out",
            "customerPhone": "+639171234567",
            "smsConsent": True,
        },
        headers={"Idempotency-Key": "sms-key"},
    )
    order = created.json()["order"]
    paid = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "pay", "expectedVersion": order["version"]},
        headers={"X-Actor-Role": "cashier"},
    ).json()["order"]
    preparing = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "start_preparing", "expectedVersion": paid["version"]},
        headers={"X-Actor-Role": "kitchen"},
    ).json()["order"]
    ready = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "mark_ready", "expectedVersion": preparing["version"]},
        headers={"X-Actor-Role": "kitchen"},
    ).json()["order"]
    assert ready["notifications"][0]["toMasked"] == "••••4567"
    assert ready["notifications"][0]["status"] == "sent"


def test_order_validation_and_token_rejection(client: TestClient) -> None:
    created = _order(client)
    order_id = created["order"]["orderId"]
    assert client.get(f"/v1/orders/{order_id}", params={"token": "bad"}).status_code == 401
    assert client.get(f"/v1/orders/{order_id}").status_code == 422
    missing_key = client.post(
        "/v1/orders",
        json={"sessionId": "sess", "orderType": "dine-in"},
    )
    assert missing_key.status_code == 422
    empty_session = client.post("/v1/sessions").json()["sessionId"]
    empty = client.post(
        "/v1/orders",
        json={"sessionId": empty_session, "orderType": "take-out"},
        headers={"Idempotency-Key": "empty-key"},
    )
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "VALIDATION_ERROR"


def test_transition_flow_and_role_guard(client: TestClient) -> None:
    created = _order(client)
    order = created["order"]
    version = order["version"]
    paid = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "pay", "expectedVersion": version},
        headers={"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"},
    )
    assert paid.status_code == 200, paid.text
    assert paid.json()["order"]["paymentStatus"] == "paid"
    version = paid.json()["order"]["version"]
    forbidden = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "mark_ready", "expectedVersion": version},
        headers={"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"},
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["error"]["code"] == "INVALID_TRANSITION"
    prepared = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "start_preparing", "expectedVersion": version},
        headers={"X-Actor-Role": "kitchen", "X-Actor-Id": "kitchen-1"},
    )
    assert prepared.status_code == 200
    version = prepared.json()["order"]["version"]
    ready = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "mark_ready", "expectedVersion": version},
        headers={"X-Actor-Role": "kitchen", "X-Actor-Id": "kitchen-1"},
    )
    assert ready.status_code == 200
    assert ready.json()["order"]["status"] == "ready"
    stale = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "mark_served", "expectedVersion": version},
        headers={"X-Actor-Role": "cashier", "X-Actor-Id": "cashier-1"},
    )
    assert stale.status_code == 409
    missing_actor = client.post(
        f"/v1/orders/{order['orderId']}/transitions",
        json={"event": "mark_served", "expectedVersion": ready.json()["order"]["version"]},
    )
    assert missing_actor.status_code == 422

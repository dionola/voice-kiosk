"""Session and cart HTTP surface."""

from fastapi.testclient import TestClient


def _session(client: TestClient) -> str:
    response = client.post("/v1/sessions")
    assert response.status_code == 201
    return response.json()["sessionId"]


def test_empty_cart_is_priced_to_zero(client: TestClient) -> None:
    session_id = _session(client)
    response = client.get(f"/v1/sessions/{session_id}/cart")
    assert response.status_code == 200
    body = response.json()
    assert body["pricing"]["total"] == 0
    assert body["pricing"]["lines"] == []


def test_add_update_and_remove_line(client: TestClient) -> None:
    session_id = _session(client)
    added = client.post(
        f"/v1/sessions/{session_id}/cart/lines",
        json={"itemId": "1-pc-chickenjoy", "quantity": 2},
    )
    assert added.status_code == 200
    line = added.json()["pricing"]["lines"][0]
    assert line["optionIds"] == ["regular-chickenjoy"]
    assert added.json()["pricing"]["subtotal"] == 17000
    line_id = line["lineId"]
    updated = client.patch(
        f"/v1/sessions/{session_id}/cart/lines/{line_id}",
        json={"quantity": 3, "notes": "no onions"},
    )
    assert updated.status_code == 200
    assert updated.json()["pricing"]["lines"][0]["quantity"] == 3
    removed = client.delete(f"/v1/sessions/{session_id}/cart/lines/{line_id}")
    assert removed.status_code == 200
    assert removed.json()["pricing"]["lines"] == []
    cleared = client.delete(f"/v1/sessions/{session_id}/cart")
    assert cleared.status_code == 200


def test_cart_errors_use_the_envelope(client: TestClient) -> None:
    session_id = _session(client)
    missing = client.get("/v1/sessions/sess_missing/cart")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "NOT_FOUND"
    invalid = client.post(
        f"/v1/sessions/{session_id}/cart/lines",
        json={"itemId": "missing", "quantity": 1},
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "VALIDATION_ERROR"
    bad_quantity = client.post(
        f"/v1/sessions/{session_id}/cart/lines",
        json={"itemId": "1-pc-chickenjoy", "quantity": 0},
    )
    assert bad_quantity.status_code == 422
    assert bad_quantity.json()["error"]["code"] == "VALIDATION_ERROR"

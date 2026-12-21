"""Health and the shared error envelope."""

from fastapi.testclient import TestClient


def test_health_returns_build_identity(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["env"] == "test"
    assert response.headers["x-request-id"].startswith("req_")


def test_request_id_is_echoed(client: TestClient) -> None:
    response = client.get("/health", headers={"x-request-id": "req_custom"})
    assert response.headers["x-request-id"] == "req_custom"


def test_unknown_route_uses_error_envelope(client: TestClient) -> None:
    response = client.get("/nope")
    assert response.status_code == 404
    error = response.json()["error"]
    assert error["code"] == "NOT_FOUND"
    assert error["requestId"].startswith("req_")


def test_validation_error_uses_error_envelope(client: TestClient) -> None:
    response = client.get("/v1/menu/search", params={"q": ""})
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "VALIDATION_ERROR"
    assert error["details"]

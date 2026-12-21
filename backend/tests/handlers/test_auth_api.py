"""Local staff auth and role resolution."""

from fastapi.testclient import TestClient

from kiosk.config import Settings
from kiosk.handlers.api import create_app

MANAGER = {"email": "manager@jollibee.test", "password": "manager123"}
CASHIER = {"email": "cashier@jollibee.test", "password": "cashier123"}


def test_login_me_and_logout(client: TestClient) -> None:
    assert client.get("/v1/auth/me").json() is None

    wrong = client.post("/v1/auth/login", json={"email": MANAGER["email"], "password": "nope12"})
    assert wrong.status_code == 403

    logged_in = client.post("/v1/auth/login", json=MANAGER)
    assert logged_in.status_code == 200, logged_in.text
    assert logged_in.json()["role"] == "manager"
    assert client.get("/v1/auth/me").json()["email"] == MANAGER["email"]

    client.post("/v1/auth/logout")
    assert client.get("/v1/auth/me").json() is None


def test_cookie_drives_manager_role(client: TestClient) -> None:
    client.post("/v1/auth/login", json=MANAGER)
    patched = client.patch("/v1/menu/items/yumburger", json={"available": True})
    assert patched.status_code == 200, patched.text

    client.post("/v1/auth/logout")
    client.post("/v1/auth/login", json=CASHIER)
    denied = client.patch("/v1/menu/items/yumburger", json={"available": True})
    assert denied.status_code == 403


def test_auth_required_rejects_header_only(client: TestClient) -> None:
    strict = TestClient(create_app(Settings(auth_required=True)))
    header_only = strict.patch(
        "/v1/menu/items/yumburger",
        json={"available": True},
        headers={"X-Actor-Role": "manager"},
    )
    assert header_only.status_code == 403

    strict.post("/v1/auth/login", json=MANAGER)
    with_cookie = strict.patch("/v1/menu/items/yumburger", json={"available": True})
    assert with_cookie.status_code == 200, with_cookie.text

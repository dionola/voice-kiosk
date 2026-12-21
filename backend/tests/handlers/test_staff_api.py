"""Manager staff directory."""

from fastapi.testclient import TestClient

MANAGER = {"X-Actor-Role": "manager"}
CASHIER = {"X-Actor-Role": "cashier"}


def test_manager_creates_and_updates_staff(client: TestClient) -> None:
    listed = client.get("/v1/staff", headers=MANAGER)
    assert listed.status_code == 200, listed.text
    emails = [member["email"] for member in listed.json()]
    assert "manager@jollibee.test" in emails
    assert "cashier@jollibee.test" in emails

    created = client.post(
        "/v1/staff",
        json={"email": "kitchen2@jollibee.test", "password": "kitchen123", "role": "kitchen"},
        headers=MANAGER,
    )
    assert created.status_code == 201, created.text
    assert created.json()["role"] == "kitchen"

    duplicate = client.post(
        "/v1/staff",
        json={"email": "kitchen2@jollibee.test", "password": "kitchen123", "role": "cashier"},
        headers=MANAGER,
    )
    assert duplicate.status_code == 409

    login = client.post(
        "/v1/auth/login",
        json={"email": "kitchen2@jollibee.test", "password": "kitchen123"},
    )
    assert login.status_code == 200
    client.post("/v1/auth/logout")

    updated = client.patch(
        "/v1/staff/kitchen2@jollibee.test",
        json={"role": "cashier", "password": "newpass123"},
        headers=MANAGER,
    )
    assert updated.status_code == 200
    assert updated.json()["role"] == "cashier"

    old = client.post(
        "/v1/auth/login",
        json={"email": "kitchen2@jollibee.test", "password": "kitchen123"},
    )
    assert old.status_code == 403
    new = client.post(
        "/v1/auth/login",
        json={"email": "kitchen2@jollibee.test", "password": "newpass123"},
    )
    assert new.status_code == 200


def test_staff_requires_manager(client: TestClient) -> None:
    assert client.get("/v1/staff", headers=CASHIER).status_code == 403
    assert (
        client.post(
            "/v1/staff",
            json={"email": "x@jollibee.test", "password": "password1", "role": "cashier"},
            headers=CASHIER,
        ).status_code
        == 403
    )
    missing = client.patch(
        "/v1/staff/nobody@jollibee.test",
        json={"role": "cashier"},
        headers=MANAGER,
    )
    assert missing.status_code == 404

"""Menu read model and search."""

from datetime import datetime
from zoneinfo import ZoneInfo

from boto3.dynamodb.table import TableResource
from fastapi.testclient import TestClient

from kiosk.handlers.api import create_app


def test_menu_has_expected_shape(client: TestClient) -> None:
    response = client.get("/v1/menu")
    assert response.status_code == 200
    menu = response.json()
    assert menu["version"] == "1.0+2026-01-28"
    assert menu["currency"] == "PHP"
    assert len(menu["categories"]) == 11
    assert len(menu["optionGroups"]) == 5
    assert len(menu["items"]) == 105
    chicken = next(item for item in menu["items"] if item["id"] == "1-pc-chickenjoy")
    assert chicken["price"] == 8500
    assert chicken["station"] == "fry"
    assert chicken["discountEligible"] is True
    assert "chickenjoy" in chicken["aliases"]


def test_get_item(client: TestClient) -> None:
    response = client.get("/v1/menu/items/1-pc-chickenjoy")
    assert response.status_code == 200
    assert response.json()["name"] == "1-pc. Chickenjoy"


def test_missing_item_returns_404(client: TestClient) -> None:
    response = client.get("/v1/menu/items/does-not-exist")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_search_by_alias(client: TestClient) -> None:
    response = client.get("/v1/menu/search", params={"q": "spag", "limit": 3})
    assert response.status_code == 200
    ids = [item["id"] for item in response.json()]
    assert "jolly-spaghetti" in ids


def test_search_limit_and_empty_result(client: TestClient) -> None:
    response = client.get("/v1/menu/search", params={"q": "zzzz", "limit": 3})
    assert response.status_code == 200
    assert response.json() == []


def test_manager_can_toggle_availability(client: TestClient) -> None:
    response = client.patch(
        "/v1/menu/items/1-pc-chickenjoy",
        json={"available": False},
        headers={"X-Actor-Role": "manager"},
    )
    assert response.status_code == 200
    assert response.json()["available"] is False
    forbidden = client.patch(
        "/v1/menu/items/1-pc-chickenjoy",
        json={"available": True},
        headers={"X-Actor-Role": "cashier"},
    )
    assert forbidden.status_code == 403
    missing = client.patch(
        "/v1/menu/items/does-not-exist",
        json={"available": False},
        headers={"X-Actor-Role": "manager"},
    )
    assert missing.status_code == 404


def test_manager_can_create_and_archive_item(client: TestClient) -> None:
    created = client.post(
        "/v1/menu/items",
        json={
            "categoryId": "chickenjoy",
            "name": "2-pc. Chickenjoy",
            "price": 13900,
            "description": "Limited run",
        },
        headers={"X-Actor-Role": "manager"},
    )
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["name"] == "2-pc. Chickenjoy"
    assert item["available"] is True
    assert client.get(f"/v1/menu/items/{item['id']}").json()["price"] == 13900

    archived = client.delete(
        f"/v1/menu/items/{item['id']}",
        headers={"X-Actor-Role": "manager"},
    )
    assert archived.status_code == 200
    assert archived.json()["archived"] is True
    menu = client.get("/v1/menu").json()
    assert all(candidate["id"] != item["id"] for candidate in menu["items"])


def test_manager_can_attach_modifier_groups(client: TestClient) -> None:
    patched = client.patch(
        "/v1/menu/items/yumburger",
        json={"optionGroupIds": ["add-drink", "add-fries"]},
        headers={"X-Actor-Role": "manager"},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["optionGroupIds"] == ["add-drink", "add-fries"]
    read = client.get("/v1/menu/items/yumburger").json()
    assert read["optionGroupIds"] == ["add-drink", "add-fries"]


def test_create_item_validation_and_roles(client: TestClient) -> None:
    forbidden = client.post(
        "/v1/menu/items",
        json={"categoryId": "chickenjoy", "name": "Nope", "price": 100},
        headers={"X-Actor-Role": "cashier"},
    )
    bad_category = client.post(
        "/v1/menu/items",
        json={"categoryId": "missing", "name": "Nope", "price": 100},
        headers={"X-Actor-Role": "manager"},
    )
    missing = client.delete(
        "/v1/menu/items/does-not-exist",
        headers={"X-Actor-Role": "manager"},
    )
    assert forbidden.status_code == 403
    assert bad_category.status_code == 404
    assert missing.status_code == 404


def test_manager_edits_modifier_group(client: TestClient) -> None:
    response = client.patch(
        "/v1/menu/option-groups/add-drink",
        json={
            "name": "Add a drink?",
            "required": True,
            "minSelect": 1,
            "maxSelect": 1,
            "options": [
                {"id": "coke", "name": "Coke", "priceDelta": 5000},
                {"id": "juice", "name": "Juice", "priceDelta": 6000},
            ],
        },
        headers={"X-Actor-Role": "manager"},
    )
    assert response.status_code == 200, response.text
    group = response.json()
    assert group["name"] == "Add a drink?"
    assert group["required"] is True
    assert [option["id"] for option in group["options"]] == ["coke", "juice"]
    menu = client.get("/v1/menu").json()
    assert menu["optionGroups"]["add-drink"]["name"] == "Add a drink?"

    invalid = client.patch(
        "/v1/menu/option-groups/add-drink",
        json={"required": True, "minSelect": 0},
        headers={"X-Actor-Role": "manager"},
    )
    forbidden = client.patch(
        "/v1/menu/option-groups/add-drink",
        json={"name": "Nope"},
        headers={"X-Actor-Role": "cashier"},
    )
    missing = client.patch(
        "/v1/menu/option-groups/missing",
        json={"name": "Nope"},
        headers={"X-Actor-Role": "manager"},
    )
    assert invalid.status_code == 422
    assert forbidden.status_code == 403
    assert missing.status_code == 404


def test_schedule_blocks_items_outside_the_window(client: TestClient) -> None:
    today = (datetime.now(ZoneInfo("Asia/Manila")).weekday() + 1) % 7
    tomorrow = (today + 1) % 7
    scheduled = client.patch(
        "/v1/menu/items/yumburger",
        json={"schedule": {"days": [tomorrow], "startMinute": 0, "endMinute": 1439}},
        headers={"X-Actor-Role": "manager"},
    )
    assert scheduled.status_code == 200, scheduled.text
    assert scheduled.json()["schedule"]["days"] == [tomorrow]

    session = client.post("/v1/sessions").json()
    blocked = client.post(
        f"/v1/sessions/{session['sessionId']}/cart/lines",
        json={"itemId": "yumburger", "quantity": 1},
    )
    assert blocked.status_code == 422

    cleared = client.patch(
        "/v1/menu/items/yumburger",
        json={"schedule": {"days": [], "startMinute": 0, "endMinute": 0}},
        headers={"X-Actor-Role": "manager"},
    )
    assert cleared.status_code == 200
    allowed = client.post(
        f"/v1/sessions/{session['sessionId']}/cart/lines",
        json={"itemId": "yumburger", "quantity": 1},
    )
    assert allowed.status_code == 200


def test_menu_not_published(table: TableResource) -> None:
    with TestClient(create_app()) as client:
        response = client.get("/v1/menu")
        search = client.get("/v1/menu/search", params={"q": "spag"})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    assert search.status_code == 404

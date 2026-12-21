"""Agent chat endpoint against the server-owned cart."""

from fastapi.testclient import TestClient


def _session(client: TestClient) -> str:
    return client.post("/v1/sessions").json()["sessionId"]


def _chat(client: TestClient, session_id: str, message: str, confirm: bool = False) -> dict:
    response = client.post(
        "/v1/agent/chat",
        json={"sessionId": session_id, "message": message, "confirm": confirm},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_agent_adds_items_and_prices_them(client: TestClient) -> None:
    session_id = _session(client)
    reply = _chat(client, session_id, "2 yumburger")
    assert "added 2 x Yumburger" in reply["message"]
    assert reply["cart"]["pricing"]["lines"][0]["quantity"] == 2
    assert reply["cart"]["pricing"]["total"] > 0


def test_agent_preview_does_not_mutate_the_cart(client: TestClient) -> None:
    session_id = _session(client)
    response = client.post(
        "/v1/agent/chat",
        json={"sessionId": session_id, "message": "2 yumburger", "preview": True},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["preview"][0]["itemId"] == "yumburger"
    assert body["preview"][0]["quantity"] == 2
    assert body["cart"]["pricing"]["lines"] == []
    assert "Does that look right" in body["message"]


def test_agent_asks_for_ambiguous_items(client: TestClient) -> None:
    session_id = _session(client)
    reply = _chat(client, session_id, "chickenjoy")
    assert reply["clarification"]
    assert "Which one" in reply["message"]
    assert reply["cart"]["pricing"]["lines"] == []


def test_agent_confirms_before_checkout(client: TestClient) -> None:
    session_id = _session(client)
    _chat(client, session_id, "1 yumburger")
    preview = _chat(client, session_id, "checkout")
    assert preview["needsConfirmation"] is True
    assert preview["order"] is None

    placed = _chat(client, session_id, "checkout", confirm=True)
    assert placed["order"]["status"] == "placed"
    assert placed["order"]["source"] == "agent"
    assert placed["orderToken"]

    status = client.post(
        "/v1/agent/chat",
        json={
            "sessionId": session_id,
            "message": "status",
            "orderId": placed["order"]["orderId"],
        },
    ).json()
    assert "placed" in status["message"]


def test_agent_reports_unknown_and_empty_cart(client: TestClient) -> None:
    session_id = _session(client)
    unknown = _chat(client, session_id, "sushi")
    assert "couldn't find" in unknown["message"]
    empty = _chat(client, session_id, "checkout")
    assert "empty" in empty["message"]

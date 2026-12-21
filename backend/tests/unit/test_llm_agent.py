"""Bedrock tool-use agent, driven by a scripted fake client (no network, no model)."""

from __future__ import annotations

from typing import Any

import pytest

from kiosk.domain.agent.llm import LlmAgent
from kiosk.domain.agent.llm_prompt import TOOLS
from kiosk.domain.agent.service import AgentService
from kiosk.domain.cart.service import CartService
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.orders.service import OrderService


def use(name: str, tool_id: str = "t1", **args: Any) -> dict[str, Any]:
    return {"toolUse": {"toolUseId": tool_id, "name": name, "input": args}}


def tool_turn(*uses: dict[str, Any]) -> dict[str, Any]:
    return {"output": {"message": {"content": list(uses)}}, "stopReason": "tool_use"}


def final(text: str) -> dict[str, Any]:
    return {"output": {"message": {"content": [{"text": text}]}}, "stopReason": "end_turn"}


class FakeBedrock:
    """Returns scripted responses in order and records every request."""

    def __init__(self, *responses: dict[str, Any]) -> None:
        self.responses = list(responses)
        self.requests: list[dict[str, Any]] = []

    def converse(self, **request: Any) -> dict[str, Any]:
        self.requests.append(request)
        return self.responses.pop(0)

    def tool_results(self) -> list[dict[str, Any]]:
        """Every toolResult block the agent sent back to the model."""
        out: list[dict[str, Any]] = []
        history = self.requests[-1]["messages"]  # each request carries the whole conversation
        for message in history:
            if message["role"] == "user":
                out += [b["toolResult"] for b in message["content"] if "toolResult" in b]
        return out


@pytest.fixture(autouse=True)
def _fresh_plan_cache() -> None:
    LlmAgent._cache.clear()


def build(
    cart_service: CartService,
    order_service: OrderService,
    catalog: Catalog,
    fake: FakeBedrock,
) -> tuple[AgentService, str]:
    llm = LlmAgent(catalog, cart_service, order_service, "test-model")
    llm._client = fake
    session = cart_service.create_session()
    return AgentService(cart_service, order_service, catalog, llm=llm), session.session_id


def test_tool_loop_searches_then_adds(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(use("search_menu", query="2 pc chickenjoy")),
        tool_turn(
            use(
                "add_item",
                itemId="2-pc-chickenjoy",
                quantity=1,
                optionIds=["spicy-chickenjoy"],
            )
        ),
        final("Added your spicy 2-pc Chickenjoy."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    outcome = agent.handle(session_id=sid, message="two piece chickenjoy spicy")

    assert len(fake.requests) == 3
    assert "Added 2-pc. Chickenjoy (Spicy Chickenjoy)." in outcome.message
    assert "Total:" in outcome.message
    line = cart_service.get(sid).lines[0]
    assert (line.item_id, line.quantity, list(line.option_ids)) == (
        "2-pc-chickenjoy",
        1,
        ["spicy-chickenjoy"],
    )
    assert fake.requests[0]["toolConfig"]["tools"]
    assert fake.requests[0]["inferenceConfig"]["temperature"] == 0


def test_model_cannot_set_prices_or_use_unknown_ids(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    schema_fields = {
        spec["toolSpec"]["name"]: set(spec["toolSpec"]["inputSchema"]["json"]["properties"])
        for spec in TOOLS["tools"]
    }
    assert not any("price" in name.lower() for names in schema_fields.values() for name in names)

    fake = FakeBedrock(
        tool_turn(use("add_item", "a", itemId="made-up-burger", quantity=1, price=1)),
        tool_turn(use("add_item", "b", itemId="yumburger", quantity=2, price=1, totalPrice=1)),
        final("Added two Yumburgers."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    agent.handle(session_id=sid, message="2 yumburger")

    errors = [r for r in fake.tool_results() if r.get("status") == "error"]
    assert errors and "Unknown itemId" in errors[0]["content"][0]["text"]
    cart = cart_service.get(sid)
    assert [(line.item_id, line.quantity) for line in cart.lines] == [("yumburger", 2)]
    assert cart_service.price(cart).total == 4600 * 2  # catalog price, not the model's 1


def test_invalid_option_and_unknown_tool_are_reported_to_the_model(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(
            use("add_item", "a", itemId="yumburger", quantity=1, optionIds=["nope"]),
            use("teleport", "b"),
            use("update_line", "c", lineId="missing"),
        ),
        final("Sorry, I could not do that."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    outcome = agent.handle(session_id=sid, message="yumburger with nope")

    assert [r["status"] for r in fake.tool_results()] == ["error", "error", "error"]
    assert cart_service.get(sid).lines == []
    assert outcome.message == "Sorry, I could not do that."


def test_search_normalises_number_words_and_pieces(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(use("search_menu", query="two pieces chicken joy")),
        final("Found it."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    agent.handle(session_id=sid, message="two pieces chicken joy", preview=True)

    result = fake.tool_results()[0]["content"][0]["json"]
    assert result["items"][0]["id"] == "2-pc-chickenjoy"
    assert result["items"][0]["pricePesos"] == 169
    assert result["items"][0]["optionGroups"]


def test_search_by_category_and_empty_query(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(use("search_menu", "a", category="burgers"), use("search_menu", "b")),
        final("Here are the burgers."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    agent.handle(session_id=sid, message="what burgers", preview=True)

    first, second = (r["content"][0]["json"]["items"] for r in fake.tool_results())
    assert first and {i["category"] for i in first} == {"burgers"}
    assert second == []


def test_preview_then_confirm_reuses_the_plan(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(use("add_item", itemId="yumburger", quantity=1)),
        final("Added a Yumburger."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    preview = agent.handle(session_id=sid, message="yumburger", preview=True)
    assert preview.preview and preview.preview[0].action == "add"
    assert cart_service.get(sid).lines == []  # a preview never touches the real cart

    applied = agent.handle(session_id=sid, message="yumburger")
    assert len(fake.requests) == 2  # the second call did not ask the model again
    assert [line.item_id for line in cart_service.get(sid).lines] == ["yumburger"]
    assert applied.mutations == ["added 1 x Yumburger"]


def test_update_and_remove_existing_lines(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    session = cart_service.create_session()
    sid = session.session_id
    chicken = cart_service.add_line(sid, "1-pc-chickenjoy", 1).lines[0]
    cart_service.add_line(sid, "pineapple-juice", 1, ["pineapple-juice-large-size"])
    juice = cart_service.get(sid).lines[1]
    fake = FakeBedrock(
        tool_turn(
            use("remove_line", "a", lineId=juice.line_id),
            use(
                "update_line",
                "b",
                lineId=chicken.line_id,
                quantity=2,
                optionIds=["regular-chickenjoy", "regular-fries"],
                notes="extra gravy",
            ),
        ),
        final("Swapped the juice for fries."),
    )
    llm = LlmAgent(catalog, cart_service, order_service, "m")
    llm._client = fake
    agent = AgentService(cart_service, order_service, catalog, llm=llm)

    outcome = agent.handle(session_id=sid, message="actually chickenjoy with fries, no juice")

    cart = cart_service.get(sid)
    assert len(cart.lines) == 1
    line = cart.lines[0]
    assert line.quantity == 2 and line.notes == "extra gravy"
    assert "regular-fries" in line.option_ids
    assert "Updated" in outcome.message and "Removed" in outcome.message
    # the model was shown the existing cart, with the options it may change
    first_prompt = fake.requests[0]["messages"][0]["content"][0]["text"]
    assert chicken.line_id in first_prompt and "canBeModifiedWith" in first_prompt


def test_clarification_offers_up_to_four_real_items(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    ids = ["1-pc-chickenjoy", "2-pc-chickenjoy", "yumburger", "nope", "coke", "sprite"]
    fake = FakeBedrock(
        tool_turn(use("ask_clarification", question="Which one?", itemIds=ids)),
        final("Which chickenjoy do you want?"),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    outcome = agent.handle(session_id=sid, message="chickenjoy", preview=True)

    assert [item.id for item in outcome.clarification] == [*ids[:3], "coke"]
    assert outcome.message == "Which chickenjoy do you want?"


def test_checkout_requires_confirmation_then_places_order(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    session = cart_service.create_session()
    sid = session.session_id
    cart_service.add_line(sid, "yumburger", 1)
    script = [tool_turn(use("checkout", orderType="take-out")), final("Ready to place it.")]
    fake = FakeBedrock(*script, *script)
    llm = LlmAgent(catalog, cart_service, order_service, "m")
    llm._client = fake
    agent = AgentService(cart_service, order_service, catalog, llm=llm)

    preview = agent.handle(session_id=sid, message="checkout", preview=True)
    assert preview.needs_confirmation and preview.message == "Ready to place the order?"

    unconfirmed = agent.handle(session_id=sid, message="checkout")
    assert unconfirmed.needs_confirmation and unconfirmed.order is None
    assert "46.00" in unconfirmed.message

    placed = agent.handle(session_id=sid, message="checkout", confirm=True)
    assert placed.order is not None and placed.order.source.value == "agent"
    assert placed.order.order_type.value == "take-out"
    assert placed.order_token
    assert "is placed" in placed.message


def test_checkout_with_empty_cart_does_not_order(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(tool_turn(use("checkout")), final("Ready."))
    agent, sid = build(cart_service, order_service, catalog, fake)

    outcome = agent.handle(session_id=sid, message="pay", confirm=True)

    assert outcome.order is None and "cart is empty" in outcome.message


def test_reply_hides_thinking_and_third_person_text(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(final("<thinking>The customer wants nothing.</thinking>  Okay!"))
    agent, sid = build(cart_service, order_service, catalog, fake)
    assert agent.handle(session_id=sid, message="hi", preview=True).message == "Okay!"

    LlmAgent._cache.clear()
    fake = FakeBedrock(final("The customer is greeting us."))
    agent, sid = build(cart_service, order_service, catalog, fake)
    outcome = agent.handle(session_id=sid, message="hello", preview=True)
    assert outcome.message == "I didn't catch that."


def test_loop_is_bounded(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(*[tool_turn(use("search_menu", query="yum")) for _ in range(20)])
    agent, sid = build(cart_service, order_service, catalog, fake)

    agent.handle(session_id=sid, message="yum", preview=True)

    assert len(fake.requests) == 8


def test_model_failure_falls_back_to_the_offline_planner(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    class Broken:
        def converse(self, **_: Any) -> dict[str, Any]:
            raise RuntimeError("bedrock unavailable")

    llm = LlmAgent(catalog, cart_service, order_service, "m")
    llm._client = Broken()
    agent = AgentService(cart_service, order_service, catalog, llm=llm)
    sid = cart_service.create_session().session_id

    outcome = agent.handle(session_id=sid, message="2 yumburger")

    assert "added 2 x Yumburger" in outcome.message
    assert cart_service.get(sid).lines[0].quantity == 2


def test_bedrock_client_is_created_lazily(
    monkeypatch: pytest.MonkeyPatch,
    cart_service: CartService,
    order_service: OrderService,
    catalog: Catalog,
) -> None:
    created: list[str] = []
    monkeypatch.setattr(
        "kiosk.domain.agent.llm.boto3.client", lambda name: created.append(name) or object()
    )
    llm = LlmAgent(catalog, cart_service, order_service, "m")
    assert llm._bedrock() is llm._bedrock()
    assert created == ["bedrock-runtime"]


def _lines(cart_service: CartService, sid: str) -> list[tuple[str, int, list[str]]]:
    return [(x.item_id, x.quantity, list(x.option_ids)) for x in cart_service.get(sid).lines]


def test_drink_with_a_main_becomes_the_bundled_option_and_states_the_saving(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(
            use(
                "add_item",
                "a",
                itemId="2-pc-chickenjoy",
                quantity=1,
                optionIds=["spicy-chickenjoy"],
            )
        ),
        # the model still adds the juice as its own item (large): the server folds it into the combo
        tool_turn(
            use(
                "add_item",
                "b",
                itemId="pineapple-juice",
                quantity=1,
                optionIds=["pineapple-juice-large-size"],
            )
        ),
        final("Done."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    outcome = agent.handle(
        session_id=sid, message="two piece spicy chickenjoy with large pineapple juice"
    )

    assert _lines(cart_service, sid) == [
        ("2-pc-chickenjoy", 1, ["spicy-chickenjoy", "pineapple-juice"])
    ]
    assert "Pineapple Juice (combo, standard size, saves ₱41)" in outcome.message
    # 169.00 + 25.00 bundled, not 169.00 + 87.00
    assert cart_service.price(cart_service.get(sid)).total == 16900 + 2500


def test_drink_named_before_the_main_is_still_bundled(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(use("add_item", "a", itemId="coke", quantity=1, optionIds=["coke-large-size"])),
        tool_turn(use("add_item", "b", itemId="yumburger", quantity=1)),
        final("Done."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    outcome = agent.handle(session_id=sid, message="a large coke and a yumburger")

    assert _lines(cart_service, sid) == [("yumburger", 1, ["coke-large"])]
    assert "Coke - Large (combo, saves" in outcome.message


def test_separate_flag_quantity_mismatch_and_no_main_keep_the_drink_on_its_own(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(use("add_item", "a", itemId="pineapple-juice", quantity=1)),
        tool_turn(use("add_item", "b", itemId="yumburger", quantity=2)),
        tool_turn(use("add_item", "c", itemId="coke", quantity=1, separate=True)),
        final("Done."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    agent.handle(session_id=sid, message="a pineapple juice, 2 yumburgers and a coke separately")

    assert sorted(i for i, _, _ in _lines(cart_service, sid)) == [
        "coke",
        "pineapple-juice",
        "yumburger",
    ]


def test_combo_preview_text_for_the_voice_screen(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    fake = FakeBedrock(
        tool_turn(use("add_item", "a", itemId="1-pc-chickenjoy", quantity=1)),
        tool_turn(use("add_item", "b", itemId="coke", quantity=1)),
        final("Done."),
    )
    agent, sid = build(cart_service, order_service, catalog, fake)

    outcome = agent.handle(session_id=sid, message="chickenjoy and a coke", preview=True)

    assert len(outcome.preview) == 1
    assert outcome.preview[0].options[-1].startswith("Coke - Regular (combo, saves ₱")
    assert cart_service.get(sid).lines == []  # preview does not touch the cart

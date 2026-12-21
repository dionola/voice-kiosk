"""Taglish normalisation, planner and local agent runtime."""

from __future__ import annotations

import pytest

from kiosk.domain.agent.nlp import (
    clean_item_phrase,
    extract_note,
    extract_quantity,
    normalize_quantity,
)
from kiosk.domain.agent.planner import (
    AddItem,
    Checkout,
    Clarify,
    OrderStatus,
    RemoveItem,
    Unknown,
    plan,
)
from kiosk.domain.agent.service import AgentService
from kiosk.domain.cart.service import CartService
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.orders.models import OrderType
from kiosk.domain.orders.service import OrderService


def test_taglish_numbers_notes_and_cleanup() -> None:
    assert normalize_quantity("dalawang Chickenjoy") == "2 chickenjoy"
    assert normalize_quantity("sampung yumburger") == "10 yumburger"
    note, rest = extract_note("isang chickenjoy walang sibuyas")
    assert note == "no onions"
    assert "sibuyas" not in rest
    quantity, rest = extract_quantity("3 yumburger")
    assert quantity == 3
    assert "3" not in rest
    assert clean_item_phrase("order ng 1 jolly spaghetti please") == "1 jolly spaghetti"


def test_plan_adds_quantities_and_notes(catalog: Catalog) -> None:
    actions = plan("dalawang yumburger tapos jolly spaghetti walang cheese", catalog)
    assert isinstance(actions[0], AddItem)
    assert actions[0].item_id == "yumburger"
    assert actions[0].quantity == 2
    assert isinstance(actions[1], AddItem)
    assert actions[1].notes == "no cheese"


def test_plan_accepts_exact_item_names_with_quantities(catalog: Catalog) -> None:
    single = plan("1-pc. Chickenjoy", catalog)[0]
    assert isinstance(single, AddItem)
    assert single.item_id == "1-pc-chickenjoy"
    assert single.quantity == 1
    double = plan("2 1-pc chickenjoy", catalog)[0]
    assert isinstance(double, AddItem)
    assert double.quantity == 2


def test_plan_clarifies_ambiguous_and_reports_unknown(catalog: Catalog) -> None:
    ambiguous = plan("chickenjoy", catalog)
    assert isinstance(ambiguous[0], Clarify)
    assert len(ambiguous[0].options) > 1
    unknown = plan("sushi", catalog)
    assert isinstance(unknown[0], Unknown)
    assert unknown[0].suggestions


def test_plan_commands(catalog: Catalog) -> None:
    assert isinstance(plan("tanggalin ang jolly spaghetti", catalog)[0], RemoveItem)
    assert isinstance(plan("checkout", catalog)[0], Checkout)
    assert plan("take out checkout", catalog)[0].order_type is OrderType.TAKE_OUT
    assert isinstance(plan("status ng order", catalog)[0], OrderStatus)


def test_agent_adds_removes_and_summarises(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    session = cart_service.create_session()
    agent = AgentService(cart_service, order_service, catalog)

    added = agent.handle(session_id=session.session_id, message="2 yumburger")
    assert "added 2 x Yumburger" in added.message
    cart, pricing = agent.cart_snapshot(session.session_id)
    assert cart.lines[0].quantity == 2
    assert pricing.total > 0

    removed = agent.handle(session_id=session.session_id, message="tanggalin ang yumburger")
    assert removed.mutations == ["removed Yumburger"]
    assert agent.cart_snapshot(session.session_id)[0].lines == []


def test_agent_clarifies_and_rejects(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    session = cart_service.create_session()
    agent = AgentService(cart_service, order_service, catalog)

    ambiguous = agent.handle(session_id=session.session_id, message="chickenjoy")
    assert ambiguous.clarification
    assert "Which one" in ambiguous.message

    unknown = agent.handle(session_id=session.session_id, message="sushi")
    assert "couldn't find" in unknown.message


def test_agent_requires_confirmation_then_places_order(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    session = cart_service.create_session()
    cart_service.add_line(session.session_id, "1-pc-chickenjoy", 1)
    agent = AgentService(cart_service, order_service, catalog)

    preview = agent.handle(session_id=session.session_id, message="checkout")
    assert preview.needs_confirmation is True
    assert preview.order is None

    placed = agent.handle(session_id=session.session_id, message="checkout", confirm=True)
    assert placed.order is not None
    assert placed.order.source.value == "agent"
    assert placed.order_token

    status = agent.handle(
        session_id=session.session_id,
        message="status",
        order_id=placed.order.order_id,
    )
    assert "placed" in status.message


def test_agent_empty_checkout_and_bad_status(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    session = cart_service.create_session()
    agent = AgentService(cart_service, order_service, catalog)

    empty = agent.handle(session_id=session.session_id, message="checkout")
    assert "empty" in empty.message

    bad = agent.handle(session_id=session.session_id, message="status", order_id="ord_missing")
    assert "couldn't find" in bad.message

    missing_id = agent.handle(session_id=session.session_id, message="status")
    assert "order number" in missing_id.message


def test_agent_surfaces_domain_errors(
    cart_service: CartService, order_service: OrderService, catalog: Catalog
) -> None:
    session = cart_service.create_session()
    agent = AgentService(cart_service, order_service, catalog)
    outcome = agent.handle(session_id=session.session_id, message="99 yumburger")
    assert "added 99 x Yumburger" in outcome.message
    overflow = agent.handle(session_id=session.session_id, message="99 yumburger")
    assert "Quantity" in overflow.message


@pytest.mark.parametrize(
    ("utterance", "kind"),
    [
        ("ano nasa cart", "cart"),
        ("2 yumburger", "add"),
    ],
)
def test_agent_show_cart(
    cart_service: CartService,
    order_service: OrderService,
    catalog: Catalog,
    utterance: str,
    kind: str,
) -> None:
    session = cart_service.create_session()
    agent = AgentService(cart_service, order_service, catalog)
    outcome = agent.handle(session_id=session.session_id, message=utterance)
    if kind == "cart":
        assert "unchanged" in outcome.message
    else:
        assert "added" in outcome.message

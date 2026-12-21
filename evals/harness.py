"""Shared wiring for deterministic eval runners (text and voice)."""

from __future__ import annotations

import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))
sys.path.insert(0, str(ROOT / "backend"))

TABLE_NAME = "kiosk-evals"
BRANCH_ID = "demo"
MENU_PATH = ROOT / "backend" / "data" / "menu.json"
TEXT_CASES_PATH = ROOT / "evals" / "text" / "cases.jsonl"
VOICE_MANIFEST_PATH = ROOT / "evals" / "voice" / "manifest.jsonl"
TEXT_RESULTS_PATH = ROOT / "evals" / "results" / "latest.json"
VOICE_RESULTS_PATH = ROOT / "evals" / "results" / "voice-latest.json"


def canonical(lines: list[dict[str, Any]]) -> list[tuple[str, int, str]]:
    return sorted(
        (str(line["itemId"]), int(line["quantity"]), str(line.get("notes") or "")) for line in lines
    )


def services() -> tuple[Any, Any, Any]:
    """Build the agent, cart service and moto mock for one eval process."""
    from moto import mock_aws

    from kiosk.adapters.clock import FixedClock
    from kiosk.adapters.dynamodb.audit_repository import AuditRepository
    from kiosk.adapters.dynamodb.cart_repository import CartRepository
    from kiosk.adapters.dynamodb.counter_repository import CounterRepository
    from kiosk.adapters.dynamodb.menu_repository import MenuRepository
    from kiosk.adapters.dynamodb.order_repository import OrderRepository
    from kiosk.adapters.dynamodb.table import create_table_if_missing, get_table
    from kiosk.adapters.events_bus import InMemoryEventPublisher
    from kiosk.adapters.tokens import OrderTokenCodec
    from kiosk.domain.agent.service import AgentService
    from kiosk.domain.cart.service import CartService
    from kiosk.domain.menu.catalog import Catalog
    from kiosk.domain.notifications import FakeSmsProvider
    from kiosk.domain.orders.commands import OrderServiceConfig, OrderServiceDeps
    from kiosk.domain.orders.service import OrderService

    os.environ.setdefault("AWS_DEFAULT_REGION", "ap-southeast-1")
    os.environ.setdefault("AWS_ACCESS_KEY_ID", "testing")
    os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "testing")
    os.environ["KIOSK_TABLE_NAME"] = TABLE_NAME
    os.environ["BRANCH_ID"] = BRANCH_ID
    os.environ["MENU_DATA_PATH"] = str(MENU_PATH)

    mock = mock_aws()
    mock.start()
    create_table_if_missing(TABLE_NAME, region_name="ap-southeast-1")
    table = get_table()
    catalog = Catalog.from_file(MENU_PATH)
    MenuRepository(table, BRANCH_ID).put_menu(catalog)
    clock = FixedClock(datetime(2026, 12, 4, 3, 0, tzinfo=UTC))
    carts = CartService(CartRepository(table, BRANCH_ID), catalog, clock, BRANCH_ID, ttl_hours=2)
    orders = OrderService(
        OrderServiceDeps(
            orders=OrderRepository(table, BRANCH_ID),
            carts=CartRepository(table, BRANCH_ID),
            counter=CounterRepository(table, BRANCH_ID),
            audit=AuditRepository(table, BRANCH_ID),
            catalog=catalog,
            clock=clock,
            tokens=OrderTokenCodec("eval-secret"),
            sms=FakeSmsProvider(),
            publisher=InMemoryEventPublisher(),
            config=OrderServiceConfig(
                branch_id=BRANCH_ID,
                timezone_name="Asia/Manila",
                token_ttl_hours=24,
            ),
        )
    )
    return AgentService(carts, orders, catalog), carts, mock


def run_utterance(agent: Any, carts: Any, case: dict[str, Any]) -> tuple[list[tuple[str, int, str]], bool, bool]:
    """Run one case, returning (cart, clarified, unknown)."""
    session = carts.create_session()
    for line in case.get("initial_cart", []):
        carts.add_line(session.session_id, line["itemId"], line["quantity"])
    outcome = agent.handle(session_id=session.session_id, message=case["utterance"])
    cart = carts.get(session.session_id)
    actual = canonical(
        [
            {"itemId": line.item_id, "quantity": line.quantity, "notes": line.notes}
            for line in cart.lines
        ]
    )
    return actual, bool(outcome.clarification), "couldn't find" in outcome.message

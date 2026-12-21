"""Test wiring: moto, a real table, and a seeded menu."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from boto3.dynamodb.table import TableResource
from fastapi.testclient import TestClient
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
from kiosk.config import get_settings
from kiosk.domain.cart.service import CartService
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.notifications import FakeSmsProvider
from kiosk.domain.orders.commands import OrderServiceConfig, OrderServiceDeps
from kiosk.domain.orders.service import OrderService
from kiosk.handlers.api import create_app

TABLE_NAME = "kiosk-test"
BRANCH_ID = "demo"
MENU_PATH = Path(__file__).resolve().parents[1] / "data" / "menu.json"


@pytest.fixture(autouse=True)
def _environment(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-southeast-1")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    monkeypatch.setenv("AWS_SECURITY_TOKEN", "testing")
    monkeypatch.setenv("AWS_SESSION_TOKEN", "testing")
    monkeypatch.setenv("KIOSK_TABLE_NAME", TABLE_NAME)
    monkeypatch.setenv("BRANCH_ID", BRANCH_ID)
    monkeypatch.setenv("MENU_DATA_PATH", str(MENU_PATH))
    monkeypatch.setenv("LOG_LEVEL", "WARNING")
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "false")  # tests/unit/test_rate_limit.py turns it on
    get_settings.cache_clear()
    get_table.cache_clear()
    yield
    get_settings.cache_clear()
    get_table.cache_clear()


@pytest.fixture
def table() -> Iterator[TableResource]:
    with mock_aws():
        create_table_if_missing(TABLE_NAME, region_name="ap-southeast-1")
        yield get_table()


@pytest.fixture
def catalog() -> Catalog:
    return Catalog.from_file(MENU_PATH)


@pytest.fixture
def seeded(table: TableResource, catalog: Catalog) -> MenuRepository:
    repository = MenuRepository(table, BRANCH_ID)
    repository.put_menu(catalog)
    return repository


@pytest.fixture
def client(seeded: MenuRepository) -> Iterator[TestClient]:
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture
def now() -> datetime:
    return datetime(2026, 12, 4, 3, 0, tzinfo=UTC)


@pytest.fixture
def clock(now: datetime) -> FixedClock:
    return FixedClock(now)


@pytest.fixture
def tokens() -> OrderTokenCodec:
    return OrderTokenCodec("test-secret-123")


@pytest.fixture
def cart_store(table: TableResource) -> CartRepository:
    return CartRepository(table, BRANCH_ID)


@pytest.fixture
def order_store(table: TableResource) -> OrderRepository:
    return OrderRepository(table, BRANCH_ID)


@pytest.fixture
def counter(table: TableResource) -> CounterRepository:
    return CounterRepository(table, BRANCH_ID)


@pytest.fixture
def audit(table: TableResource) -> AuditRepository:
    return AuditRepository(table, BRANCH_ID)


@pytest.fixture
def cart_service(
    cart_store: CartRepository,
    catalog: Catalog,
    clock: FixedClock,
) -> CartService:
    return CartService(cart_store, catalog, clock, BRANCH_ID, ttl_hours=2)


@pytest.fixture
def order_service(  # noqa: PLR0917
    order_store: OrderRepository,
    cart_store: CartRepository,
    counter: CounterRepository,
    audit: AuditRepository,
    catalog: Catalog,
    clock: FixedClock,
    tokens: OrderTokenCodec,
) -> OrderService:
    return OrderService(
        OrderServiceDeps(
            orders=order_store,
            carts=cart_store,
            counter=counter,
            audit=audit,
            catalog=catalog,
            clock=clock,
            tokens=tokens,
            sms=FakeSmsProvider(),
            publisher=InMemoryEventPublisher(),
            config=OrderServiceConfig(
                branch_id=BRANCH_ID,
                timezone_name="Asia/Manila",
                token_ttl_hours=24,
            ),
        )
    )


@pytest.fixture
def empty_cart_session(cart_service: CartService) -> object:
    return cart_service.create_session()

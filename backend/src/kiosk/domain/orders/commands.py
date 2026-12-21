"""Grouped inputs so use-case signatures stay readable."""

from __future__ import annotations

from dataclasses import dataclass

from kiosk.adapters.clock import Clock
from kiosk.adapters.tokens import OrderTokenCodec
from kiosk.domain.discounts import DiscountGrant
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.notifications import SmsProvider
from kiosk.domain.orders.models import OrderSource, OrderType
from kiosk.domain.ports import AuditLog, CartStore, Counter, EventPublisher, OrderStore


@dataclass(frozen=True)
class CreateOrder:
    session_id: str
    order_type: OrderType
    source: OrderSource
    idempotency_key: str
    correlation_id: str
    table_id: str | None = None
    discount: DiscountGrant | None = None
    pay_later_allowed: bool = False
    customer_phone: str | None = None
    sms_consent: bool = False


@dataclass(frozen=True)
class OrderServiceConfig:
    branch_id: str
    timezone_name: str
    token_ttl_hours: int


@dataclass(frozen=True)
class OrderServiceDeps:
    orders: OrderStore
    carts: CartStore
    counter: Counter
    audit: AuditLog
    catalog: Catalog
    clock: Clock
    tokens: OrderTokenCodec
    sms: SmsProvider
    publisher: EventPublisher
    config: OrderServiceConfig

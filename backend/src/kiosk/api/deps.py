"""FastAPI dependencies. Thin wiring only."""

from typing import Annotated

from fastapi import Depends, Header

from kiosk.adapters.clock import Clock, SystemClock
from kiosk.adapters.dynamodb.ai_budget import AiBudget
from kiosk.adapters.dynamodb.audit_repository import AuditRepository
from kiosk.adapters.dynamodb.cart_repository import CartRepository
from kiosk.adapters.dynamodb.counter_repository import CounterRepository
from kiosk.adapters.dynamodb.menu_repository import MenuRepository
from kiosk.adapters.dynamodb.order_repository import OrderRepository
from kiosk.adapters.dynamodb.shift_repository import ShiftRepository
from kiosk.adapters.dynamodb.staff_repository import StaffRepository
from kiosk.adapters.dynamodb.table import get_table
from kiosk.adapters.events_bus import InMemoryEventPublisher
from kiosk.adapters.tokens import OrderTokenCodec
from kiosk.config import get_settings
from kiosk.domain.agent.llm import LlmAgent
from kiosk.domain.agent.service import AgentService
from kiosk.domain.auth.service import AuthService
from kiosk.domain.cart.service import CartService
from kiosk.domain.errors import NotFoundError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.errors import MenuNotFoundError
from kiosk.domain.notifications import FakeSmsProvider
from kiosk.domain.orders.commands import OrderServiceConfig, OrderServiceDeps
from kiosk.domain.orders.service import OrderService
from kiosk.domain.orders.state_machine import Actor, Role
from kiosk.domain.shifts.service import ShiftService


def get_audit_repository() -> AuditRepository:
    settings = get_settings()
    return AuditRepository(get_table(), settings.branch_id)


def get_menu_repository() -> MenuRepository:
    """Return a repository bound to the configured branch."""
    settings = get_settings()
    return MenuRepository(get_table(), settings.branch_id)


def get_catalog() -> Catalog:
    """Load a consistent catalog snapshot for the request."""
    try:
        return get_menu_repository().get_catalog()
    except MenuNotFoundError as error:
        raise NotFoundError("Menu is not published") from error


def get_clock() -> Clock:
    return SystemClock()


def get_ai_budget(clock: Annotated[Clock, Depends(get_clock)]) -> AiBudget:
    return AiBudget(get_table(), get_settings(), clock)


def get_cart_service(
    catalog: Annotated[Catalog, Depends(get_catalog)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> CartService:
    settings = get_settings()
    store = CartRepository(get_table(), settings.branch_id)
    return CartService(
        store,
        catalog,
        clock,
        branch_id=settings.branch_id,
        ttl_hours=settings.cart_ttl_hours,
        timezone_name=settings.business_timezone,
    )


def get_tokens() -> OrderTokenCodec:
    return OrderTokenCodec(get_settings().order_token_secret)


def get_order_service(
    catalog: Annotated[Catalog, Depends(get_catalog)],
    clock: Annotated[Clock, Depends(get_clock)],
    tokens: Annotated[OrderTokenCodec, Depends(get_tokens)],
) -> OrderService:
    settings = get_settings()
    branch = settings.branch_id
    return OrderService(
        OrderServiceDeps(
            orders=OrderRepository(get_table(), branch),
            carts=CartRepository(get_table(), branch),
            counter=CounterRepository(get_table(), branch),
            audit=AuditRepository(get_table(), branch),
            catalog=catalog,
            clock=clock,
            tokens=tokens,
            sms=FakeSmsProvider(),
            publisher=InMemoryEventPublisher(),
            config=OrderServiceConfig(
                branch_id=branch,
                timezone_name=settings.business_timezone,
                token_ttl_hours=settings.order_token_ttl_hours,
            ),
        )
    )


def get_shift_service(
    orders: Annotated[OrderService, Depends(get_order_service)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> ShiftService:
    settings = get_settings()
    return ShiftService(
        ShiftRepository(get_table(), settings.branch_id),
        orders,
        clock,
        settings.branch_id,
        settings.business_timezone,
    )


def get_actor(
    x_actor_role: Annotated[Role, Header(alias="X-Actor-Role")],
    x_actor_id: Annotated[str, Header(alias="X-Actor-Id")] = "anonymous",
) -> Actor:
    """Phase 1 placeholder. Phase 2 replaces this with Cognito claims."""
    return Actor(id=x_actor_id, role=x_actor_role)


def get_agent_service(
    catalog: Annotated[Catalog, Depends(get_catalog)],
    carts: Annotated[CartService, Depends(get_cart_service)],
    orders: Annotated[OrderService, Depends(get_order_service)],
    budget: Annotated[AiBudget, Depends(get_ai_budget)],
) -> AgentService:
    """Past the monthly AI budget the agent runs without a model: orders still work."""
    settings = get_settings()
    llm = (
        LlmAgent(catalog, carts, orders, settings.agent_model_id, budget.record_chat)
        if settings.agent_provider == "bedrock" and budget.available()
        else None
    )
    return AgentService(carts, orders, catalog, llm)


def get_auth_service() -> AuthService:
    settings = get_settings()
    return AuthService(
        StaffRepository(get_table(), settings.branch_id),
        settings.auth_secret,
        settings.branch_id,
        seed_defaults=settings.is_local or settings.seed_demo_staff,
    )

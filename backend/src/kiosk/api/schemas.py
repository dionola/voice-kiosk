"""HTTP request/response models. Domain models stay free of transport concerns."""

from __future__ import annotations

from datetime import datetime

from pydantic import Field

from kiosk.domain.base import CamelModel
from kiosk.domain.cart.models import Cart
from kiosk.domain.discounts import DiscountGrant
from kiosk.domain.menu.models import AvailabilitySchedule, MenuItem
from kiosk.domain.notifications import Notification, mask_phone
from kiosk.domain.orders.models import (
    Order,
    OrderEvent,
    OrderSource,
    OrderStatus,
    OrderType,
    PaymentStatus,
)
from kiosk.domain.orders.state_machine import Role
from kiosk.domain.payments import Payment, PaymentTender
from kiosk.domain.pricing import PriceBreakdown


class SessionResponse(CamelModel):
    session_id: str
    branch_id: str
    expires_at: datetime


class CartLineRequest(CamelModel):
    item_id: str
    quantity: int = Field(ge=1, le=99)
    option_ids: list[str] = Field(default_factory=list)
    notes: str | None = Field(default=None, max_length=200)


class CartLinePatch(CamelModel):
    quantity: int | None = Field(default=None, ge=1, le=99)
    option_ids: list[str] | None = None
    notes: str | None = Field(default=None, max_length=200)


class CartView(CamelModel):
    session_id: str
    branch_id: str
    version: int
    expires_at: datetime
    pricing: PriceBreakdown

    @classmethod
    def from_cart(cls, cart: Cart, pricing: PriceBreakdown) -> CartView:
        return cls(
            session_id=cart.session_id,
            branch_id=cart.branch_id,
            version=cart.version,
            expires_at=cart.expires_at,
            pricing=pricing,
        )


class OrderCreateRequest(CamelModel):
    session_id: str
    order_type: OrderType
    source: OrderSource = OrderSource.KIOSK
    table_id: str | None = Field(default=None, max_length=40)
    discount: DiscountGrant | None = None
    customer_phone: str | None = Field(default=None, max_length=20)
    sms_consent: bool = False


class OrderView(CamelModel):
    order_id: str
    order_number: int
    order_number_display: str
    branch_id: str
    status: OrderStatus
    payment_status: PaymentStatus
    order_type: OrderType
    source: OrderSource
    table_id: str | None
    business_date: str
    pricing: PriceBreakdown
    discount: DiscountGrant | None
    payments: list[Payment]
    notifications: list[Notification]
    customer_phone_masked: str | None
    sms_consent: bool
    pay_later_allowed: bool
    cancel_reason: str | None
    created_at: datetime
    updated_at: datetime
    version: int

    @classmethod
    def from_order(cls, order: Order) -> OrderView:
        return cls(
            order_id=order.order_id,
            order_number=order.order_number,
            order_number_display=order.order_number_display,
            branch_id=order.branch_id,
            status=order.status,
            payment_status=order.payment_status,
            order_type=order.order_type,
            source=order.source,
            table_id=order.table_id,
            business_date=order.business_date,
            pricing=order.pricing,
            discount=order.discount,
            payments=order.payments,
            notifications=order.notifications,
            customer_phone_masked=(
                mask_phone(order.customer_phone) if order.customer_phone else None
            ),
            sms_consent=order.sms_consent,
            pay_later_allowed=order.pay_later_allowed,
            cancel_reason=order.cancel_reason,
            created_at=order.created_at,
            updated_at=order.updated_at,
            version=order.version,
        )


class OrderCreatedResponse(CamelModel):
    order: OrderView
    token: str
    token_expires_at: datetime


class TransitionRequest(CamelModel):
    event: OrderEvent
    expected_version: int = Field(ge=1)
    reason: str | None = Field(default=None, max_length=300)


class TransitionResponse(CamelModel):
    order: OrderView


class DiscountRequest(CamelModel):
    discount: DiscountGrant
    expected_version: int


class PaymentRequest(CamelModel):
    tenders: list[PaymentTender]
    expected_version: int


class SimulateQrRequest(CamelModel):
    intent_id: str


class MenuItemUpdate(CamelModel):
    name: str | None = None
    description: str | None = None
    price: int | None = Field(default=None, ge=0)
    image: str | None = None
    available: bool | None = None
    archived: bool | None = None
    option_group_ids: list[str] | None = None
    schedule: AvailabilitySchedule | None = None


class MenuItemCreate(CamelModel):
    category_id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=160)
    price: int = Field(ge=0)
    description: str | None = Field(default=None, max_length=600)
    image: str | None = Field(default=None, max_length=500)
    available: bool = True
    sequence: int | None = Field(default=None, ge=0)
    option_group_ids: list[str] = Field(default_factory=list)
    schedule: AvailabilitySchedule | None = None


class BoardOrderView(CamelModel):
    order_id: str
    order_number: int
    order_number_display: str
    status: str
    updated_at: datetime


class AgentChatRequest(CamelModel):
    session_id: str
    message: str = Field(min_length=1, max_length=500)
    confirm: bool = False
    preview: bool = False
    order_id: str | None = None


class AgentPreviewItem(CamelModel):
    action: str  # "add" | "remove" | "change"
    item_id: str
    name: str
    quantity: int
    notes: str | None = None
    options: list[str] = Field(default_factory=list)


class AgentReply(CamelModel):
    message: str
    cart: CartView
    mutations: list[str] = Field(default_factory=list)
    clarification: list[MenuItem] = Field(default_factory=list)
    needs_confirmation: bool = False
    order: OrderView | None = None
    order_token: str | None = None
    preview: list[AgentPreviewItem] = Field(default_factory=list)


class OpenShiftRequest(CamelModel):
    opening_float: int = Field(default=0, ge=0)
    opened_by: str = Field(default="manager", max_length=80)


class CloseShiftRequest(CamelModel):
    counted_cash: int = Field(ge=0)
    closed_by: str = Field(default="manager", max_length=80)


class OptionInput(CamelModel):
    id: str | None = Field(default=None, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    price_delta: int = Field(default=0, ge=0)
    image: str | None = Field(default=None, max_length=300)


class OptionGroupUpdate(CamelModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    required: bool | None = None
    min_select: int | None = Field(default=None, ge=0)
    max_select: int | None = Field(default=None, ge=1)
    default_option_id: str | None = None
    options: list[OptionInput] | None = None


class LoginRequest(CamelModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=6, max_length=200)


class AuditEntry(CamelModel):
    id: str
    order_id: str
    order_number_display: str | None = None
    event: str
    actor_id: str
    actor_role: str
    from_status: str | None = None
    to_status: str | None = None
    reason: str | None = None
    occurred_at: datetime


class StaffMember(CamelModel):
    staff_id: str
    email: str
    role: Role
    branch_id: str


class StaffCreateRequest(CamelModel):
    email: str = Field(min_length=5, max_length=200)
    password: str = Field(min_length=8, max_length=200)
    role: Role


class StaffUpdateRequest(CamelModel):
    role: Role | None = None
    password: str | None = Field(default=None, min_length=8, max_length=200)

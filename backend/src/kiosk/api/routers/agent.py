"""Text ordering agent (local deterministic runtime)."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends

from kiosk.api.deps import get_agent_service
from kiosk.api.rate_limit import rate_limited
from kiosk.api.schemas import AgentChatRequest, AgentPreviewItem, AgentReply, CartView, OrderView
from kiosk.domain.agent.service import AgentService
from kiosk.domain.errors import NotFoundError
from kiosk.domain.pricing import PriceBreakdown

router = APIRouter(prefix="/v1/agent", tags=["agent"])
AgentServiceDep = Annotated[AgentService, Depends(get_agent_service)]


def _empty_cart(session_id: str, order: object | None) -> CartView:
    """Checkout deletes the cart; the chat still needs a cart snapshot."""
    branch_id = getattr(order, "branch_id", "")
    created_at = getattr(order, "created_at", None)
    if created_at is None:
        created_at = datetime.now(UTC)
    return CartView(
        session_id=session_id,
        branch_id=branch_id,
        version=0,
        expires_at=created_at,
        pricing=PriceBreakdown(
            subtotal=0,
            vatable_sale=0,
            vat_exempt_sale=0,
            vat_amount=0,
            discount=0,
            total=0,
            lines=[],
        ),
    )


@router.post("/chat", response_model=AgentReply, dependencies=[Depends(rate_limited("chat"))])
def chat(body: AgentChatRequest, service: AgentServiceDep) -> AgentReply:
    """Handle one conversational turn against the server-owned cart."""
    outcome = service.handle(
        session_id=body.session_id,
        message=body.message,
        confirm=body.confirm,
        preview=body.preview,
        order_id=body.order_id,
    )
    try:
        cart, pricing = service.cart_snapshot(body.session_id)
        cart_view = CartView.from_cart(cart, pricing)
    except NotFoundError:
        cart_view = _empty_cart(body.session_id, outcome.order)
    return AgentReply(
        message=outcome.message,
        cart=cart_view,
        mutations=outcome.mutations,
        clarification=outcome.clarification,
        needs_confirmation=outcome.needs_confirmation,
        order=OrderView.from_order(outcome.order) if outcome.order else None,
        order_token=outcome.order_token,
        preview=[
            AgentPreviewItem(
                action=item.action,
                item_id=item.item_id,
                name=item.name,
                quantity=item.quantity,
                notes=item.notes,
                options=item.options,
            )
            for item in outcome.preview
        ],
    )

"""Session and server-owned cart endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, status

from kiosk.api.deps import get_cart_service
from kiosk.api.schemas import CartLinePatch, CartLineRequest, CartView, SessionResponse
from kiosk.domain.cart.models import Cart
from kiosk.domain.cart.service import CartService

router = APIRouter(prefix="/v1/sessions", tags=["cart"])
CartServiceDep = Annotated[CartService, Depends(get_cart_service)]


def _view(cart: Cart, service: CartService) -> CartView:
    return CartView.from_cart(cart, service.price(cart))


@router.post("", response_model=SessionResponse, status_code=status.HTTP_201_CREATED)
def create_session(service: CartServiceDep) -> SessionResponse:
    """Create an empty kiosk/phone session."""
    cart = service.create_session()
    return SessionResponse(
        session_id=cart.session_id,
        branch_id=cart.branch_id,
        expires_at=cart.expires_at,
    )


@router.get("/{session_id}/cart", response_model=CartView)
def get_cart(session_id: str, service: CartServiceDep) -> CartView:
    """Return the cart priced from the current catalog."""
    return _view(service.get(session_id), service)


@router.post("/{session_id}/cart/lines", response_model=CartView)
def add_line(session_id: str, body: CartLineRequest, service: CartServiceDep) -> CartView:
    """Add a line, applying required option defaults and merging identical lines."""
    cart = service.add_line(
        session_id,
        body.item_id,
        body.quantity,
        body.option_ids,
        body.notes,
    )
    return _view(cart, service)


@router.patch("/{session_id}/cart/lines/{line_id}", response_model=CartView)
def update_line(
    session_id: str,
    line_id: str,
    body: CartLinePatch,
    service: CartServiceDep,
) -> CartView:
    """Change quantity, options or notes on one line."""
    cart = service.update_line(
        session_id,
        line_id,
        quantity=body.quantity,
        option_ids=body.option_ids,
        notes=body.notes,
    )
    return _view(cart, service)


@router.delete("/{session_id}/cart/lines/{line_id}", response_model=CartView)
def remove_line(session_id: str, line_id: str, service: CartServiceDep) -> CartView:
    """Remove one line."""
    return _view(service.remove_line(session_id, line_id), service)


@router.delete("/{session_id}/cart", response_model=CartView)
def clear_cart(session_id: str, service: CartServiceDep) -> CartView:
    """Empty the cart without deleting the session."""
    return _view(service.clear(session_id), service)

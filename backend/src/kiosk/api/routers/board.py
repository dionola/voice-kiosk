"""Public order-status board: numbers only, no PII."""

from typing import Annotated

from fastapi import APIRouter, Depends

from kiosk.api.deps import get_order_service
from kiosk.api.schemas import BoardOrderView
from kiosk.domain.orders.models import OrderStatus
from kiosk.domain.orders.service import OrderService

router = APIRouter(prefix="/v1/board", tags=["board"])
OrderServiceDep = Annotated[OrderService, Depends(get_order_service)]


@router.get("", response_model=list[BoardOrderView])
def board(service: OrderServiceDep) -> list[BoardOrderView]:
    """Preparing and ready numbers for the public screen."""
    orders = service.list_by_statuses(
        [OrderStatus.PREPARING, OrderStatus.READY], limit=100
    )
    return [
        BoardOrderView(
            order_id=order.order_id,
            order_number=order.order_number,
            order_number_display=order.order_number_display,
            status=order.status.value,
            updated_at=order.updated_at,
        )
        for order in orders
    ]

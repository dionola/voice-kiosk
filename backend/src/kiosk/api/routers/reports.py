"""Manager reporting endpoints."""

from datetime import datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Query

from kiosk.api.deps import get_order_service
from kiosk.domain.orders.service import OrderService
from kiosk.domain.orders.state_machine import Role
from kiosk.domain.reports import DailyReport, build_daily_report

router = APIRouter(prefix="/v1/reports", tags=["reports"])
OrderServiceDep = Annotated[OrderService, Depends(get_order_service)]


@router.get("/daily", response_model=DailyReport)
def daily(
    service: OrderServiceDep,
    x_actor_role: Annotated[Role, Header(alias="X-Actor-Role")],
    date: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
) -> DailyReport:
    """One business day of sales, manager only."""
    if x_actor_role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    business_date = date or datetime.now(ZoneInfo("Asia/Manila")).date().isoformat()
    return build_daily_report(business_date, service.list_by_day(business_date))

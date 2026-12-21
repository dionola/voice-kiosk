"""Manager audit feed (branch/day)."""

from datetime import datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Query

from kiosk.adapters.dynamodb.audit_repository import AuditRepository
from kiosk.api.deps import get_audit_repository, get_order_service
from kiosk.api.schemas import AuditEntry
from kiosk.domain.errors import NotFoundError
from kiosk.domain.orders.service import OrderService
from kiosk.domain.orders.state_machine import Role

router = APIRouter(prefix="/v1/audit", tags=["audit"])
AuditDep = Annotated[AuditRepository, Depends(get_audit_repository)]
OrdersDep = Annotated[OrderService, Depends(get_order_service)]


@router.get("", response_model=list[AuditEntry])
def list_audit(
    audit: AuditDep,
    orders: OrdersDep,
    x_actor_role: Annotated[Role, Header(alias="X-Actor-Role")],
    date: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None,
) -> list[AuditEntry]:
    """Most recent audit entries for one business day (manager only)."""
    if x_actor_role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    day = date or datetime.now(ZoneInfo("Asia/Manila")).date().isoformat()
    entries: list[AuditEntry] = []
    for row in audit.list_by_day(day):
        display: str | None = None
        try:
            display = orders.get(row["orderId"]).order_number_display
        except NotFoundError:
            display = None
        entries.append(
            AuditEntry(
                id=row["SK"],
                order_id=row["orderId"],
                order_number_display=display,
                event=row["event"],
                actor_id=row["actorId"],
                actor_role=row["actorRole"],
                from_status=row.get("fromStatus"),
                to_status=row.get("toStatus"),
                reason=row.get("reason"),
                occurred_at=row["occurredAt"],
            )
        )
    return entries

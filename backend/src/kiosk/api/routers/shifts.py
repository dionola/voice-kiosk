"""Shift open/close and X/Z readings."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException

from kiosk.api.deps import get_shift_service
from kiosk.api.schemas import CloseShiftRequest, OpenShiftRequest
from kiosk.domain.errors import ConflictError, NotFoundError
from kiosk.domain.orders.state_machine import Role
from kiosk.domain.shifts.models import Shift, ShiftSummary
from kiosk.domain.shifts.service import ShiftService

router = APIRouter(prefix="/v1/shifts", tags=["shifts"])
ShiftServiceDep = Annotated[ShiftService, Depends(get_shift_service)]
RoleHeader = Annotated[Role, Header(alias="X-Actor-Role")]


@router.get("/current", response_model=Shift | None)
def current_shift(service: ShiftServiceDep) -> Shift | None:
    """The open shift, or null between shifts."""
    return service.current()


@router.get("/current/summary", response_model=ShiftSummary)
def current_summary(service: ShiftServiceDep, role: RoleHeader) -> ShiftSummary:
    """X reading for the open shift (manager only)."""
    if role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    shift = service.current()
    if shift is None:
        raise HTTPException(status_code=404, detail="No open shift")
    return service.summary(shift)


@router.post("/open", response_model=Shift, status_code=201)
def open_shift(body: OpenShiftRequest, service: ShiftServiceDep, role: RoleHeader) -> Shift:
    """Open a shift with the counted opening float."""
    if role not in {Role.CASHIER, Role.MANAGER}:
        raise HTTPException(status_code=403, detail="cashier or manager only")
    try:
        return service.open(body.opening_float, body.opened_by)
    except ConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@router.post("/close", response_model=Shift)
def close_shift(body: CloseShiftRequest, service: ShiftServiceDep, role: RoleHeader) -> Shift:
    """Close the open shift and record cash variance (manager only)."""
    if role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    try:
        return service.close(body.counted_cash, body.closed_by)
    except NotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@router.get("/{shift_id}/summary", response_model=ShiftSummary)
def shift_summary(shift_id: str, service: ShiftServiceDep, role: RoleHeader) -> ShiftSummary:
    """Z reading for a closed shift (manager only)."""
    if role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    try:
        return service.summary_for(shift_id)
    except NotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error

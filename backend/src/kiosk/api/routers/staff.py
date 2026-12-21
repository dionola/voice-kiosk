"""Manager staff directory (local adapter)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException

from kiosk.api.deps import get_auth_service
from kiosk.api.schemas import StaffCreateRequest, StaffMember, StaffUpdateRequest
from kiosk.domain.auth.models import StaffAccount
from kiosk.domain.auth.service import AuthService
from kiosk.domain.errors import ConflictError, NotFoundError
from kiosk.domain.orders.state_machine import Role

router = APIRouter(prefix="/v1/staff", tags=["staff"])
AuthDep = Annotated[AuthService, Depends(get_auth_service)]
RoleHeader = Annotated[Role, Header(alias="X-Actor-Role")]
STAFF_ROLES = {Role.CASHIER, Role.KITCHEN, Role.MANAGER}


def _member(account: StaffAccount) -> StaffMember:
    return StaffMember(
        staff_id=account.id,
        email=account.email,
        role=account.role,
        branch_id=account.branch_id,
    )


def _require_manager(role: Role) -> None:
    if role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")


@router.get("", response_model=list[StaffMember])
def list_staff(service: AuthDep, role: RoleHeader) -> list[StaffMember]:
    _require_manager(role)
    return [_member(account) for account in service.list_staff()]


@router.post("", response_model=StaffMember, status_code=201)
def create_staff(body: StaffCreateRequest, service: AuthDep, role: RoleHeader) -> StaffMember:
    _require_manager(role)
    if body.role not in STAFF_ROLES:
        raise HTTPException(status_code=422, detail="role must be cashier, kitchen or manager")
    try:
        return _member(service.create_staff(body.email, body.password, body.role))
    except ConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@router.patch("/{email}", response_model=StaffMember)
def update_staff(
    email: str,
    body: StaffUpdateRequest,
    service: AuthDep,
    role: RoleHeader,
) -> StaffMember:
    _require_manager(role)
    if body.role is not None and body.role not in STAFF_ROLES:
        raise HTTPException(status_code=422, detail="role must be cashier, kitchen or manager")
    try:
        return _member(service.update_staff(email, body.role, body.password))
    except NotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error

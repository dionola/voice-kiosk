"""Manager editing for modifier groups."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException

from kiosk.adapters.dynamodb.menu_repository import MenuRepository
from kiosk.api.deps import get_menu_repository
from kiosk.api.schemas import OptionGroupUpdate
from kiosk.domain.menu.errors import MenuNotFoundError
from kiosk.domain.menu.models import OptionGroup
from kiosk.domain.orders.state_machine import Role

router = APIRouter(prefix="/v1/menu/option-groups", tags=["menu"])
Repository = Annotated[MenuRepository, Depends(get_menu_repository)]


def _fields(body: OptionGroupUpdate) -> dict[str, object]:
    fields = body.model_dump(exclude_unset=True, by_alias=False)
    if body.options is not None:
        fields["options"] = [option.model_dump(by_alias=False) for option in body.options]
    return fields


@router.patch("/{group_id}", response_model=OptionGroup)
def update_group(
    group_id: str,
    body: OptionGroupUpdate,
    repository: Repository,
    x_actor_role: Annotated[Role, Header(alias="X-Actor-Role")],
) -> OptionGroup:
    """Manager-only modifier group edit."""
    if x_actor_role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    fields = _fields(body)
    if not fields:
        raise HTTPException(status_code=422, detail="No fields to update")
    try:
        return repository.update_option_group(group_id, fields)
    except MenuNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

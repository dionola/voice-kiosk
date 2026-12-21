"""Public menu read endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query

from kiosk.adapters.dynamodb.menu_repository import MenuRepository
from kiosk.api.deps import get_menu_repository
from kiosk.api.schemas import MenuItemCreate, MenuItemUpdate
from kiosk.domain.menu.errors import MenuNotFoundError
from kiosk.domain.menu.models import Menu, MenuItem
from kiosk.domain.orders.state_machine import Role

router = APIRouter(prefix="/v1/menu", tags=["menu"])

Repository = Annotated[MenuRepository, Depends(get_menu_repository)]


@router.get("", response_model=Menu)
def get_menu(repository: Repository) -> Menu:
    """Return the published menu for the configured branch."""
    try:
        return repository.get_menu()
    except MenuNotFoundError as error:
        raise HTTPException(status_code=404, detail="Menu is not published") from error


@router.get("/items/{item_id}", response_model=MenuItem)
def get_item(item_id: str, repository: Repository) -> MenuItem:
    """Return one menu item."""
    item = repository.get_item(item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Menu item not found")
    return item


@router.post("/items", response_model=MenuItem, status_code=201)
def create_item(
    body: MenuItemCreate,
    repository: Repository,
    x_actor_role: Annotated[Role, Header(alias="X-Actor-Role")],
) -> MenuItem:
    """Manager-only menu item creation."""
    if x_actor_role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    fields = body.model_dump(exclude_none=True)
    try:
        return repository.create_item(fields)
    except MenuNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error


@router.delete("/items/{item_id}", response_model=MenuItem)
def archive_item(
    item_id: str,
    repository: Repository,
    x_actor_role: Annotated[Role, Header(alias="X-Actor-Role")],
) -> MenuItem:
    """Manager-only archive (soft delete)."""
    if x_actor_role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    try:
        return repository.archive_item(item_id)
    except MenuNotFoundError as error:
        raise HTTPException(status_code=404, detail="Menu item not found") from error


@router.patch("/items/{item_id}", response_model=MenuItem)
def update_item(
    item_id: str,
    body: MenuItemUpdate,
    repository: Repository,
    x_actor_role: Annotated[Role, Header(alias="X-Actor-Role")],
) -> MenuItem:
    """Manager-only menu edit."""
    if x_actor_role is not Role.MANAGER:
        raise HTTPException(status_code=403, detail="manager only")
    fields = body.model_dump(exclude_unset=True, exclude_none=True)
    if not fields:
        raise HTTPException(status_code=422, detail="No fields to update")
    try:
        return repository.update_item(item_id, fields)
    except MenuNotFoundError as error:
        raise HTTPException(status_code=404, detail="Menu item not found") from error


@router.get("/search", response_model=list[MenuItem])
def search_menu(
    repository: Repository,
    q: Annotated[str, Query(min_length=1, max_length=80)],
    limit: Annotated[int, Query(ge=1, le=20)] = 5,
) -> list[MenuItem]:
    """Search by item name or alias. Used by the agent and admin."""
    try:
        return repository.get_catalog().search(q, limit=limit)
    except MenuNotFoundError as error:
        raise HTTPException(status_code=404, detail="Menu is not published") from error

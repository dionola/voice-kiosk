"""Health and build identity."""

from fastapi import APIRouter
from pydantic import BaseModel

from kiosk import __version__
from kiosk.config import get_settings

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    status: str
    version: str
    commit: str
    env: str


@router.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Liveness probe with the deployed build identity."""
    settings = get_settings()
    return HealthResponse(
        status="ok",
        version=__version__,
        commit=settings.git_commit,
        env=settings.app_env,
    )

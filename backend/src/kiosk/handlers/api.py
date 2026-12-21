"""FastAPI app for local development and the API Gateway Lambda."""

from __future__ import annotations

import logging
from functools import lru_cache
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from mangum import Mangum

from kiosk import __version__
from kiosk.api.auth_middleware import StaffSessionMiddleware
from kiosk.api.deps import get_auth_service
from kiosk.api.errors import install_error_handlers
from kiosk.api.middleware import install_request_id
from kiosk.api.routers import (
    agent,
    audit,
    auth,
    board,
    cart,
    events,
    health,
    menu,
    menu_option_groups,
    orders,
    payments,
    reports,
    shifts,
    staff,
    voice,
)
from kiosk.config import Settings, get_settings


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the app. Tests call this with a controlled environment."""
    resolved = settings or get_settings()
    logging.basicConfig(level=resolved.log_level)
    app = FastAPI(title="Kiosk API", version=__version__)
    app.state.settings = resolved
    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved.cors_origin_list,
        allow_origin_regex=r"http://localhost:\d+" if resolved.is_local else None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["x-request-id"],
    )
    install_request_id(app)
    app.add_middleware(
        StaffSessionMiddleware,
        service=get_auth_service(),
        required=resolved.auth_required,
    )
    install_error_handlers(app)
    app.include_router(health.router)
    app.include_router(menu.router)
    app.include_router(menu_option_groups.router)
    app.include_router(cart.router)
    app.include_router(orders.router)
    app.include_router(payments.router)
    app.include_router(board.router)
    app.include_router(events.router)
    app.include_router(reports.router)
    app.include_router(auth.router)
    app.include_router(audit.router)
    app.include_router(agent.router)
    app.include_router(shifts.router)
    app.include_router(staff.router)
    app.include_router(voice.router)
    return app


app = create_app()


@lru_cache(maxsize=1)
def get_handler() -> Mangum:
    """Construct Mangum on first invocation, not at import time."""
    return Mangum(app, lifespan="off")


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    return get_handler()(event, context)

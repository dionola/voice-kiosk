"""Map a staff cookie to the actor headers the routes already understand."""

from __future__ import annotations

from typing import Any

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from kiosk.domain.auth.service import AuthService
from kiosk.domain.orders.state_machine import Role

COOKIE_NAME = "kiosk_staff"
MANAGER_PREFIXES = (
    "/v1/reports",
    "/v1/menu/option-groups",
    "/v1/shifts/close",
    "/v1/shifts/current/summary",
)


def _requires_manager(request: Request) -> bool:
    path = request.url.path
    if path.startswith("/v1/menu/items") and request.method in {"POST", "PATCH", "DELETE"}:
        return True
    return any(path.startswith(prefix) for prefix in MANAGER_PREFIXES)


class StaffSessionMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: Any, service: AuthService, required: bool) -> None:
        super().__init__(app)
        self._service = service
        self._required = required

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        session = self._service.session_from_token(request.cookies.get(COOKIE_NAME))
        if session is not None:
            headers = [
                (key, value)
                for key, value in request.scope["headers"]
                if key not in {b"x-actor-role", b"x-actor-id"}
            ]
            headers.append((b"x-actor-role", session.role.value.encode()))
            headers.append((b"x-actor-id", session.staff_id.encode()))
            request.scope["headers"] = headers
        if self._required and _requires_manager(request):
            if session is None or session.role is not Role.MANAGER:
                return JSONResponse(
                    {"detail": "Manager sign-in required"},
                    status_code=403,
                )
        return await call_next(request)

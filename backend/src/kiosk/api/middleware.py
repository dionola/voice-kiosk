"""Request correlation id."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import Response


def install_request_id(app: FastAPI) -> None:
    """Stamp every request with an id and return it to the caller."""

    @app.middleware("http")
    async def add_request_id(request: Request, call_next: Any) -> Response:
        incoming = request.headers.get("x-request-id")
        request.state.request_id = incoming or f"req_{uuid4().hex}"
        response: Response = await call_next(request)
        response.headers["x-request-id"] = request.state.request_id
        return response

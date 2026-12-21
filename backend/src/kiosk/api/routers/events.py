"""Local SSE stream for POS/kitchen/board. AppSync replaces this in AWS."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from kiosk.adapters.events_bus import bus

router = APIRouter(prefix="/v1/events", tags=["events"])


async def _stream(branch: str | None) -> AsyncIterator[str]:
    queue = bus.subscribe()
    try:
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=15)
            except TimeoutError:
                yield ": ping\n\n"
                continue
            if branch and event.get("branchId") != branch:
                continue
            yield f"data: {json.dumps(event)}\n\n"
    finally:
        bus.unsubscribe(queue)


@router.get("")
async def events(branch: str | None = Query(default=None)) -> StreamingResponse:
    return StreamingResponse(
        _stream(branch),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

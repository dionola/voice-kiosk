"""In-process event bus for local SSE. Production uses AppSync Events."""

from __future__ import annotations

import asyncio
from typing import Any


class EventBus:
    """Fan out order changes to local SSE subscribers."""

    def __init__(self) -> None:
        self._subscribers: dict[asyncio.Queue[dict[str, Any]], asyncio.AbstractEventLoop] = {}

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._subscribers[queue] = asyncio.get_running_loop()
        return queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.pop(queue, None)

    def publish(self, event: dict[str, Any]) -> None:
        for queue, loop in list(self._subscribers.items()):
            loop.call_soon_threadsafe(queue.put_nowait, event)


bus = EventBus()


class InMemoryEventPublisher:
    """Publisher handed to the order service in local/dev."""

    def publish(self, event: dict[str, Any]) -> None:
        bus.publish(event)

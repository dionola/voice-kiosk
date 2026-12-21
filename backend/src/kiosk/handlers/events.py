"""DynamoDB Streams -> EventBridge order event publisher."""

from __future__ import annotations

import json
from typing import Any

import boto3

from kiosk.config import get_settings
from kiosk.domain.events import order_events_from_stream


def build_entries(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Turn stream records into EventBridge entries."""
    entries: list[dict[str, Any]] = []
    for record in records:
        for event in order_events_from_stream(record):
            entries.append(
                {
                    "Source": "kiosk.orders",
                    "DetailType": event.event_type,
                    "Detail": json.dumps(event.detail()),
                    "Time": event.occurred_at,
                }
            )
    return entries


def _chunks(entries: list[dict[str, Any]], size: int = 10) -> list[list[dict[str, Any]]]:
    return [entries[index : index + size] for index in range(0, len(entries), size)]


def handler(
    event: dict[str, Any],
    _context: object = None,
    client: Any = None,
) -> dict[str, int]:
    """Publish in batches of 10 (the EventBridge limit)."""
    settings = get_settings()
    entries = build_entries(event.get("Records", []))
    if not entries:
        return {"published": 0}
    if client is None:
        client = boto3.client("events", region_name=settings.aws_region)
    published = 0
    for batch in _chunks(entries):
        response = client.put_events(
            Entries=[{**entry, "EventBusName": settings.event_bus_name} for entry in batch]
        )
        if response.get("FailedEntryCount", 0):
            raise RuntimeError(f"EventBridge rejected {response['Entries']}")
        published += len(batch)
    return {"published": published}

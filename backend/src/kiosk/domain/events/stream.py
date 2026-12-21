"""Map DynamoDB Stream records to order domain events."""

from __future__ import annotations

from datetime import datetime
from typing import Any, cast

from boto3.dynamodb.types import TypeDeserializer

from kiosk.domain.events.models import OrderEventEnvelope

_DESERIALIZER = TypeDeserializer()


def _image(record: dict[str, Any], key: str) -> dict[str, Any] | None:
    image = record.get("dynamodb", {}).get(key)
    if not image:
        return None
    return cast(dict[str, Any], _DESERIALIZER.deserialize({"M": image}))


def _parse(record: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None] | None:
    if record.get("eventName") not in {"INSERT", "MODIFY"}:
        return None
    new = _image(record, "NewImage")
    if new is None or new.get("entity") != "ORDER":
        return None
    return new, _image(record, "OldImage")


def _envelope(
    new: dict[str, Any],
    old: dict[str, Any] | None,
    event_type: str,
    *,
    status: bool = False,
    payment: bool = False,
) -> OrderEventEnvelope:
    return OrderEventEnvelope(
        event_id=f"{new['order_id']}:{new['version']}:{event_type}",
        event_type=event_type,
        occurred_at=datetime.fromisoformat(new["updated_at"]),
        correlation_id=new["correlation_id"],
        branch_id=new["branch_id"],
        order_id=new["order_id"],
        order_number=new["order_number_display"],
        previous_status=old.get("status") if old and status else None,
        status=new["status"],
        previous_payment_status=old.get("payment_status") if old and payment else None,
        payment_status=new["payment_status"],
        version=int(new["version"]),
    )


def _status_changed(new: dict[str, Any], old: dict[str, Any] | None) -> bool:
    return old is None or new.get("status") != old.get("status")


def _payment_changed(new: dict[str, Any], old: dict[str, Any] | None) -> bool:
    return old is None or new.get("payment_status") != old.get("payment_status")


def _payment_event(new: dict[str, Any], old: dict[str, Any] | None) -> str:
    current = new.get("payment_status")
    if current == "paid":
        return "order.paid"
    if current == "refunded":
        return "order.refunded"
    if current == "voided":
        return "order.voided"
    return f"order.payment_{old.get('payment_status') if old else 'none'}_to_{current}"


def order_events_from_stream(record: dict[str, Any]) -> list[OrderEventEnvelope]:
    """Return zero or more events for one stream record."""
    parsed = _parse(record)
    if parsed is None:
        return []
    new, old = parsed
    if record["eventName"] == "INSERT":
        return [_envelope(new, None, "order.placed")]
    events: list[OrderEventEnvelope] = []
    if _status_changed(new, old):
        events.append(_envelope(new, old, "order.status_changed", status=True))
    if _payment_changed(new, old):
        events.append(_envelope(new, old, _payment_event(new, old), payment=True))
    return events

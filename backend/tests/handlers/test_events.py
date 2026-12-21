"""Stream-to-EventBridge mapping and batching."""

from __future__ import annotations

from typing import Any

import pytest
from boto3.dynamodb.types import TypeSerializer

from kiosk.domain.events import order_events_from_stream
from kiosk.domain.orders.models import OrderStatus, PaymentStatus
from kiosk.handlers.events import handler
from tests.factories import make_order

SERIALIZER = TypeSerializer()


def _image(order) -> dict[str, Any]:
    payload = order.model_dump(mode="json")
    payload["entity"] = "ORDER"
    return SERIALIZER.serialize(payload)["M"]


def _record(old, new, event_name: str = "MODIFY") -> dict[str, Any]:
    dynamodb: dict[str, Any] = {"NewImage": _image(new)}
    if old is not None:
        dynamodb["OldImage"] = _image(old)
    return {"eventName": event_name, "dynamodb": dynamodb}


def test_insert_is_order_placed() -> None:
    order = make_order()
    events = order_events_from_stream(_record(None, order, "INSERT"))
    assert len(events) == 1
    assert events[0].event_type == "order.placed"
    assert events[0].order_id == order.order_id
    assert events[0].version == 1


def test_status_change_and_payment_change() -> None:
    old = make_order()
    paid = old.model_copy(update={"payment_status": PaymentStatus.PAID, "version": 2})
    payment_events = order_events_from_stream(_record(old, paid))
    assert [event.event_type for event in payment_events] == ["order.paid"]
    ready = paid.model_copy(update={"status": OrderStatus.READY, "version": 3})
    status_events = order_events_from_stream(_record(paid, ready))
    assert [event.event_type for event in status_events] == ["order.status_changed"]
    both = old.model_copy(
        update={
            "status": OrderStatus.CANCELLED,
            "payment_status": PaymentStatus.VOIDED,
            "version": 4,
        }
    )
    assert [event.event_type for event in order_events_from_stream(_record(old, both))] == [
        "order.status_changed",
        "order.voided",
    ]


def test_irrelevant_records_are_ignored() -> None:
    order = make_order()
    assert order_events_from_stream(_record(None, order, "REMOVE")) == []
    assert order_events_from_stream({"eventName": "INSERT", "dynamodb": {}}) == []
    menu = {"entity": "MENU_ITEM", "order_id": "x"}
    record = {
        "eventName": "INSERT",
        "dynamodb": {"NewImage": SERIALIZER.serialize(menu)["M"]},
    }
    assert order_events_from_stream(record) == []
    unchanged = order.model_copy(update={"version": 2})
    assert order_events_from_stream(_record(order, unchanged)) == []


class FakeEvents:
    def __init__(self, fail: bool = False) -> None:
        self.calls: list[list[dict[str, Any]]] = []
        self.fail = fail

    def put_events(self, Entries: list[dict[str, Any]]) -> dict[str, Any]:
        self.calls.append(Entries)
        return {"FailedEntryCount": 1 if self.fail else 0, "Entries": []}


def test_handler_batches_ten() -> None:
    client = FakeEvents()
    order = make_order()
    records = [_record(None, order, "INSERT") for _ in range(12)]
    result = handler({"Records": records}, client=client)
    assert result == {"published": 12}
    assert [len(call) for call in client.calls] == [10, 2]
    assert client.calls[0][0]["DetailType"] == "order.placed"


def test_handler_empty_and_failure() -> None:
    assert handler({"Records": []}) == {"published": 0}
    with pytest.raises(RuntimeError):
        handler(
            {"Records": [_record(None, make_order(), "INSERT")]},
            client=FakeEvents(fail=True),
        )

"""Atomic per-branch, per-day order and Z-reading counters."""

from __future__ import annotations

from typing import Any


class CounterRepository:
    """DynamoDB ADD is the simplest correct counter."""

    def __init__(self, table: Any, branch_id: str) -> None:
        self._table = table
        self._branch_id = branch_id

    def next_value(self, business_date: str, kind: str = "ORDER") -> int:
        response = self._table.update_item(
            Key={
                "PK": f"BRANCH#{self._branch_id}#COUNTER#{business_date}",
                "SK": kind,
            },
            UpdateExpression="ADD #value :one",
            ExpressionAttributeNames={"#value": "value"},
            ExpressionAttributeValues={":one": 1},
            ReturnValues="UPDATED_NEW",
        )
        return int(response["Attributes"]["value"])

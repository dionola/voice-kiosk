"""Immutable audit entries for every order transition."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from uuid import uuid4

from boto3.dynamodb.conditions import Key

from kiosk.domain.orders.audit import AuditRecord


class AuditRepository:
    """Audit lives beside the order and in a branch/day feed."""

    def __init__(self, table: Any, branch_id: str) -> None:
        self._table = table
        self._branch_id = branch_id

    def record(self, entry: AuditRecord) -> None:
        timestamp = entry.occurred_at.isoformat()
        item = {
            "PK": f"BRANCH#{self._branch_id}#ORDER#{entry.order_id}",
            "SK": f"AUDIT#{timestamp}#{entry.event}#{uuid4().hex[:8]}",
            "entity": "AUDIT",
            "orderId": entry.order_id,
            "businessDate": entry.business_date,
            "event": entry.event,
            "actorId": entry.actor_id,
            "actorRole": entry.actor_role,
            "reason": entry.reason,
            "fromStatus": entry.from_status,
            "toStatus": entry.to_status,
            "occurredAt": timestamp,
            "GSI1PK": f"BRANCH#{self._branch_id}#AUDIT#{entry.business_date}",
            "GSI1SK": f"{timestamp}#{entry.order_id}",
            "expiresAt": int((entry.occurred_at + timedelta(days=90)).timestamp()),
        }
        self._table.put_item(Item=item)

    def list_for_order(self, order_id: str) -> list[dict[str, Any]]:
        response = self._table.query(
            KeyConditionExpression=Key("PK").eq(f"BRANCH#{self._branch_id}#ORDER#{order_id}")
            & Key("SK").begins_with("AUDIT#"),
            ScanIndexForward=True,
        )
        return list(response.get("Items", []))

    def list_by_day(self, business_date: str, limit: int = 100) -> list[dict[str, Any]]:
        response = self._table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(
                f"BRANCH#{self._branch_id}#AUDIT#{business_date}"
            ),
            ScanIndexForward=False,
            Limit=limit,
        )
        return list(response.get("Items", []))

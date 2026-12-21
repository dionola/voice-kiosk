"""DynamoDB persistence for order snapshots and their access patterns."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from kiosk.domain.errors import ConflictError
from kiosk.domain.orders.models import Order


class OrderRepository:
    """The order item plus GSI1 (status), GSI2 (day), GSI3 (session), GSI4 (number)."""

    def __init__(self, table: Any, branch_id: str) -> None:
        self._table = table
        self._branch_id = branch_id

    def _key(self, order_id: str) -> dict[str, str]:
        return {"PK": f"BRANCH#{self._branch_id}#ORDER#{order_id}", "SK": "ORDER"}

    def _item(self, order: Order) -> dict[str, Any]:
        payload = order.model_dump(mode="json")
        created = order.created_at.isoformat()
        payload.update(
            self._key(order.order_id),
            entity="ORDER",
            GSI1PK=f"BRANCH#{self._branch_id}#STATUS#{order.status.value}",
            GSI1SK=f"{created}#{order.order_id}",
            GSI2PK=f"BRANCH#{self._branch_id}#DAY#{order.business_date}",
            GSI2SK=f"{created}#{order.order_id}",
            GSI3PK=f"SESSION#{order.session_id}",
            GSI3SK=f"{created}#{order.order_id}",
            GSI4PK=f"BRANCH#{self._branch_id}#NUMBER#{order.business_date}",
            GSI4SK=f"{order.order_number:06d}",
            expiresAt=int((order.created_at + timedelta(days=90)).timestamp()),
        )
        return payload

    def get(self, order_id: str) -> Order | None:
        response = self._table.get_item(Key=self._key(order_id))
        row = response.get("Item")
        return Order.model_validate(row) if row else None

    def put(self, order: Order) -> None:
        try:
            self._table.put_item(
                Item=self._item(order),
                ConditionExpression="attribute_not_exists(PK)",
            )
        except ClientError as error:
            raise ConflictError("order already exists") from error

    def save(self, order: Order, expected_version: int) -> None:
        try:
            self._table.put_item(
                Item=self._item(order),
                ConditionExpression="version = :expected",
                ExpressionAttributeValues={":expected": expected_version},
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise ConflictError("order changed concurrently") from error
            raise

    def list_by_status(self, status: str, limit: int = 50) -> list[Order]:
        response = self._table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(f"BRANCH#{self._branch_id}#STATUS#{status}"),
            Limit=limit,
            ScanIndexForward=True,
        )
        return [Order.model_validate(row) for row in response.get("Items", [])]

    def list_by_day(self, business_date: str, limit: int = 200) -> list[Order]:
        response = self._table.query(
            IndexName="GSI2",
            KeyConditionExpression=Key("GSI2PK").eq(
                f"BRANCH#{self._branch_id}#DAY#{business_date}"
            ),
            Limit=limit,
        )
        return [Order.model_validate(row) for row in response.get("Items", [])]

    def find_by_number(self, business_date: str, order_number: int) -> Order | None:
        response = self._table.query(
            IndexName="GSI4",
            KeyConditionExpression=Key("GSI4PK").eq(
                f"BRANCH#{self._branch_id}#NUMBER#{business_date}"
            )
            & Key("GSI4SK").eq(f"{order_number:06d}"),
            Limit=1,
        )
        rows = response.get("Items", [])
        return Order.model_validate(rows[0]) if rows else None

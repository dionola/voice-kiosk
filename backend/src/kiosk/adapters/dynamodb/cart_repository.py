"""DynamoDB persistence for server-owned carts."""

from __future__ import annotations

from typing import Any

from botocore.exceptions import ClientError

from kiosk.domain.cart.models import Cart
from kiosk.domain.errors import ConflictError


class CartRepository:
    """A cart is one branch-scoped item with an optimistic version."""

    def __init__(self, table: Any, branch_id: str) -> None:
        self._table = table
        self._branch_id = branch_id

    def _key(self, session_id: str) -> dict[str, str]:
        return {"PK": f"BRANCH#{self._branch_id}#SESSION#{session_id}", "SK": "CART"}

    def _item(self, cart: Cart) -> dict[str, Any]:
        payload = cart.model_dump(mode="json")
        payload.update(
            self._key(cart.session_id),
            entity="CART",
            expiresAt=int(cart.expires_at.timestamp()),
        )
        return payload

    def get(self, session_id: str) -> Cart | None:
        response = self._table.get_item(Key=self._key(session_id))
        row = response.get("Item")
        return Cart.model_validate(row) if row else None

    def create(self, cart: Cart) -> None:
        try:
            self._table.put_item(
                Item=self._item(cart),
                ConditionExpression="attribute_not_exists(PK)",
            )
        except ClientError as error:
            raise ConflictError("cart already exists") from error

    def save(self, cart: Cart, expected_version: int) -> None:
        try:
            self._table.put_item(
                Item=self._item(cart),
                ConditionExpression="version = :expected",
                ExpressionAttributeValues={":expected": expected_version},
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise ConflictError("cart changed concurrently") from error
            raise

    def delete(self, session_id: str) -> None:
        self._table.delete_item(Key=self._key(session_id))

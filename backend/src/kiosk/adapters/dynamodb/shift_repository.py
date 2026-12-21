"""DynamoDB persistence for shift (X/Z) records."""

from __future__ import annotations

from typing import Any

from botocore.exceptions import ClientError

from kiosk.domain.errors import ConflictError
from kiosk.domain.shifts.models import Shift, ShiftStatus


class ShiftRepository:
    """One CURRENT row per branch plus immutable-ish history rows."""

    def __init__(self, table: Any, branch_id: str) -> None:
        self._table = table
        self._branch_id = branch_id
        self._pk = f"BRANCH#{branch_id}#SHIFT"

    def _current_key(self) -> dict[str, str]:
        return {"PK": self._pk, "SK": "CURRENT"}

    def _history_key(self, shift_id: str) -> dict[str, str]:
        return {"PK": self._pk, "SK": f"SHIFT#{shift_id}"}

    def _item(self, shift: Shift, key: dict[str, str]) -> dict[str, Any]:
        return {
            **key,
            "entity": "SHIFT",
            "branchId": self._branch_id,
            **shift.model_dump(by_alias=True, exclude_none=True, mode="json"),
        }

    def get_current(self) -> Shift | None:
        response = self._table.get_item(Key=self._current_key())
        row = response.get("Item")
        return Shift.model_validate(row) if row else None

    def open(self, shift: Shift) -> None:
        try:
            self._table.put_item(
                Item=self._item(shift, self._current_key()),
                ConditionExpression="attribute_not_exists(SK) OR #status = :closed",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={":closed": ShiftStatus.CLOSED.value},
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise ConflictError("A shift is already open") from error
            raise
        self._table.put_item(Item=self._item(shift, self._history_key(shift.id)))

    def close(self, shift: Shift) -> None:
        try:
            self._table.put_item(
                Item=self._item(shift, self._current_key()),
                ConditionExpression="#status = :open AND id = :id",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={":open": ShiftStatus.OPEN.value, ":id": shift.id},
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise ConflictError("Shift changed concurrently") from error
            raise
        self._table.put_item(Item=self._item(shift, self._history_key(shift.id)))

    def get(self, shift_id: str) -> Shift | None:
        response = self._table.get_item(Key=self._history_key(shift_id))
        row = response.get("Item")
        return Shift.model_validate(row) if row else None

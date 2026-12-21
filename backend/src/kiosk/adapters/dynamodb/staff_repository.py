"""DynamoDB persistence for local staff accounts."""

from __future__ import annotations

from typing import Any

from boto3.dynamodb.conditions import Key

from kiosk.domain.auth.models import StaffAccount


class StaffRepository:
    def __init__(self, table: Any, branch_id: str) -> None:
        self._table = table
        self._branch_id = branch_id
        self._pk = f"BRANCH#{branch_id}#STAFF"

    def get_by_email(self, email: str) -> StaffAccount | None:
        response = self._table.get_item(Key={"PK": self._pk, "SK": f"STAFF#{email.lower()}"})
        row = response.get("Item")
        return StaffAccount.model_validate(row) if row else None

    def put(self, account: StaffAccount) -> None:
        self._table.put_item(
            Item={
                "PK": self._pk,
                "SK": f"STAFF#{account.email.lower()}",
                "entity": "STAFF",
                "branchId": self._branch_id,
                **account.model_dump(by_alias=True, mode="json"),
            }
        )

    def count(self) -> int:
        response = self._table.query(
            KeyConditionExpression=Key("PK").eq(self._pk) & Key("SK").begins_with("STAFF#"),
            Select="COUNT",
        )
        return int(response.get("Count", 0))

    def list(self) -> list[StaffAccount]:
        response = self._table.query(
            KeyConditionExpression=Key("PK").eq(self._pk) & Key("SK").begins_with("STAFF#"),
        )
        return [StaffAccount.model_validate(row) for row in response.get("Items", [])]

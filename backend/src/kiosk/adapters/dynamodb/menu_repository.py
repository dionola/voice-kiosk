"""DynamoDB persistence for the branch menu."""

from __future__ import annotations

from typing import Any

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from kiosk.adapters.ids import new_id
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.errors import MenuNotFoundError
from kiosk.domain.menu.models import Category, Menu, MenuItem, Option, OptionGroup

MENU_META = "MENU_META"
MENU_CATEGORY = "MENU_CATEGORY"
MENU_OPTION_GROUP = "MENU_OPTION_GROUP"
MENU_ITEM = "MENU_ITEM"


def _with_keys(
    pk: str,
    sk: str,
    entity: str,
    branch_id: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    return {**payload, "PK": pk, "SK": sk, "entity": entity, "branchId": branch_id}


class MenuRepository:
    """Store the menu as branch-scoped DynamoDB items."""

    def __init__(self, table: Any, branch_id: str) -> None:
        self._table = table
        self._branch_id = branch_id
        self._pk = f"BRANCH#{branch_id}"

    def put_menu(self, catalog: Catalog) -> int:
        """Overwrite the branch menu with this snapshot. Returns item count."""
        menu = catalog.menu
        rows: list[dict[str, Any]] = [
            _with_keys(
                self._pk,
                "MENU#META",
                MENU_META,
                self._branch_id,
                {"version": menu.version, "currency": menu.currency},
            )
        ]
        rows.extend(
            _with_keys(
                self._pk,
                f"MENU#CAT#{category.id}",
                MENU_CATEGORY,
                self._branch_id,
                category.model_dump(by_alias=True, exclude_none=True),
            )
            for category in menu.categories
        )
        rows.extend(
            _with_keys(
                self._pk,
                f"MENU#OPT#{group.id}",
                MENU_OPTION_GROUP,
                self._branch_id,
                group.model_dump(by_alias=True, exclude_none=True),
            )
            for group in menu.option_groups.values()
        )
        rows.extend(
            _with_keys(
                self._pk,
                f"MENU#ITEM#{item.id}",
                MENU_ITEM,
                self._branch_id,
                item.model_dump(by_alias=True, exclude_none=True),
            )
            for item in menu.items
        )
        with self._table.batch_writer() as batch:
            for row in rows:
                batch.put_item(Item=row)
        return len(menu.items)

    def _query_menu(self) -> list[dict[str, Any]]:
        kwargs: dict[str, Any] = {
            "KeyConditionExpression": Key("PK").eq(self._pk) & Key("SK").begins_with("MENU#"),
        }
        rows: list[dict[str, Any]] = []
        while True:
            response = self._table.query(**kwargs)
            rows.extend(response.get("Items", []))
            last_key = response.get("LastEvaluatedKey")
            if not last_key:
                return rows
            kwargs["ExclusiveStartKey"] = last_key

    def get_menu(self) -> Menu:
        """Load and reassemble the branch menu."""
        rows = self._query_menu()
        meta = next((row for row in rows if row["entity"] == MENU_META), None)
        if meta is None:
            raise MenuNotFoundError(f"menu not found for branch {self._branch_id}")
        categories = sorted(
            (Category.model_validate(row) for row in rows if row["entity"] == MENU_CATEGORY),
            key=lambda category: (category.sequence, category.name),
        )
        groups = [
            OptionGroup.model_validate(row) for row in rows if row["entity"] == MENU_OPTION_GROUP
        ]
        items = sorted(
            (
                MenuItem.model_validate(row)
                for row in rows
                if row["entity"] == MENU_ITEM and not row.get("archived", False)
            ),
            key=lambda item: (item.sequence, item.name),
        )
        return Menu(
            version=str(meta["version"]),
            currency=str(meta.get("currency", "PHP")),
            categories=categories,
            option_groups={group.id: group for group in groups},
            items=items,
        )

    def update_item(self, item_id: str, fields: dict[str, object]) -> MenuItem:
        """Update selected menu fields without republishing the whole menu."""
        allowed = {
            "name",
            "description",
            "price",
            "image",
            "available",
            "archived",
            "option_group_ids",
            "schedule",
        }
        updates = {key: value for key, value in fields.items() if key in allowed}
        if not updates:
            raise ValueError("no fields to update")
        names = {f"#f{index}": key for index, key in enumerate(updates)}
        values = {f":v{index}": value for index, value in enumerate(updates.values())}
        assignments = [
            f"{name} = {value}" for name, value in zip(names.keys(), values.keys(), strict=True)
        ]
        try:
            response = self._table.update_item(
                Key={"PK": self._pk, "SK": f"MENU#ITEM#{item_id}"},
                UpdateExpression=f"SET {', '.join(assignments)}",
                ConditionExpression="attribute_exists(PK)",
                ExpressionAttributeNames=names,
                ExpressionAttributeValues=values,
                ReturnValues="ALL_NEW",
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise MenuNotFoundError(f"menu item {item_id} not found") from error
            raise
        return MenuItem.model_validate(response["Attributes"])

    def create_item(self, fields: dict[str, Any]) -> MenuItem:
        """Create one item in a category and persist it."""
        menu = self.get_menu()
        if not any(category.id == fields["category_id"] for category in menu.categories):
            raise MenuNotFoundError(f"category {fields['category_id']} not found")
        sequence = fields.get("sequence")
        if sequence is None:
            sequence = 1 + max(
                (item.sequence for item in menu.items if item.category_id == fields["category_id"]),
                default=0,
            )
        item = MenuItem(
            id=new_id("item"),
            category_id=str(fields["category_id"]),
            name=str(fields["name"]),
            description=fields.get("description"),
            price=int(fields["price"]),
            image=fields.get("image"),
            available=bool(fields.get("available", True)),
            sequence=int(sequence),
            option_group_ids=list(fields.get("option_group_ids", [])),
            schedule=fields.get("schedule"),
        )
        self._table.put_item(
            Item=_with_keys(
                self._pk,
                f"MENU#ITEM#{item.id}",
                MENU_ITEM,
                self._branch_id,
                item.model_dump(by_alias=True, exclude_none=True),
            )
        )
        return item

    def archive_item(self, item_id: str) -> MenuItem:
        """Hide an item from the menu without erasing its history."""
        return self.update_item(item_id, {"archived": True, "available": False})

    def get_catalog(self) -> Catalog:
        """Return the enriched catalog used by search and the agent."""
        return Catalog.from_menu(self.get_menu())

    def get_item(self, item_id: str) -> MenuItem | None:
        """Load one item."""
        response = self._table.get_item(Key={"PK": self._pk, "SK": f"MENU#ITEM#{item_id}"})
        row = response.get("Item")
        return MenuItem.model_validate(row) if row else None

    def delete_menu(self) -> None:
        """Remove all menu rows for the branch (seed/reset and tests)."""
        rows = self._query_menu()
        with self._table.batch_writer() as batch:
            for row in rows:
                batch.delete_item(Key={"PK": row["PK"], "SK": row["SK"]})

    def _updated_options(self, group: OptionGroup, raw_options: object) -> list[Option]:
        if not isinstance(raw_options, list):
            return group.options
        known = {option.id: option.image for option in group.options}
        return [
            Option(
                id=str(raw.get("id") or new_id("opt")),
                name=str(raw["name"]),
                price_delta=int(raw.get("price_delta", 0)),
                image=raw.get("image") or known.get(str(raw.get("id") or "")),
            )
            for raw in raw_options
        ]

    @staticmethod
    def _validate_group(
        min_select: int,
        max_select: int,
        required: bool,
        default_id: str | None,
        options: list[Option],
    ) -> None:
        if min_select > max_select:
            raise ValueError("minSelect cannot exceed maxSelect")
        if required and min_select == 0:
            raise ValueError("required groups need minSelect of at least 1")
        if default_id is not None and default_id not in {option.id for option in options}:
            raise ValueError("default option must be one of the group options")

    def update_option_group(self, group_id: str, fields: dict[str, Any]) -> OptionGroup:
        """Replace a modifier group's settings and option list."""
        group = self.get_menu().option_groups.get(group_id)
        if group is None:
            raise MenuNotFoundError(f"option group {group_id} not found")
        options = self._updated_options(group, fields.get("options"))
        min_select = int(fields.get("min_select", group.min_select))
        max_select = int(fields.get("max_select", group.max_select))
        required = bool(fields.get("required", group.required))
        default_id = fields.get("default_option_id", group.default_option_id)
        self._validate_group(min_select, max_select, required, default_id, options)
        updated = OptionGroup(
            id=group.id,
            name=str(fields.get("name", group.name)),
            kind=group.kind,
            required=required,
            min_select=min_select,
            max_select=max_select,
            default_option_id=default_id,
            options=options,
        )
        self._table.put_item(
            Item=_with_keys(
                self._pk,
                f"MENU#OPT#{group_id}",
                MENU_OPTION_GROUP,
                self._branch_id,
                updated.model_dump(by_alias=True, exclude_none=True),
            )
        )
        return updated

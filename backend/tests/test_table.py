"""Table lifecycle is idempotent."""

from boto3.dynamodb.table import TableResource

from kiosk.adapters.dynamodb.table import create_table_if_missing


def test_create_table_is_idempotent(table: TableResource) -> None:
    create_table_if_missing("kiosk-test", region_name="ap-southeast-1")
    assert table.table_name == "kiosk-test"

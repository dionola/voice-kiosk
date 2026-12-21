"""DynamoDB table creation and the shared resource handle."""

from __future__ import annotations

from functools import lru_cache
from typing import Any, cast

import boto3
from botocore.exceptions import ClientError

from kiosk.config import get_settings

GSI_DEFINITIONS: list[dict[str, Any]] = [
    {
        "IndexName": "GSI1",
        "KeySchema": [
            {"AttributeName": "GSI1PK", "KeyType": "HASH"},
            {"AttributeName": "GSI1SK", "KeyType": "RANGE"},
        ],
        "Projection": {"ProjectionType": "ALL"},
    },
    {
        "IndexName": "GSI2",
        "KeySchema": [
            {"AttributeName": "GSI2PK", "KeyType": "HASH"},
            {"AttributeName": "GSI2SK", "KeyType": "RANGE"},
        ],
        "Projection": {"ProjectionType": "ALL"},
    },
    {
        "IndexName": "GSI3",
        "KeySchema": [
            {"AttributeName": "GSI3PK", "KeyType": "HASH"},
            {"AttributeName": "GSI3SK", "KeyType": "RANGE"},
        ],
        "Projection": {"ProjectionType": "ALL"},
    },
    {
        "IndexName": "GSI4",
        "KeySchema": [
            {"AttributeName": "GSI4PK", "KeyType": "HASH"},
            {"AttributeName": "GSI4SK", "KeyType": "RANGE"},
        ],
        "Projection": {"ProjectionType": "ALL"},
    },
]

ATTRIBUTE_DEFINITIONS = [
    {"AttributeName": "PK", "AttributeType": "S"},
    {"AttributeName": "SK", "AttributeType": "S"},
    {"AttributeName": "GSI1PK", "AttributeType": "S"},
    {"AttributeName": "GSI1SK", "AttributeType": "S"},
    {"AttributeName": "GSI2PK", "AttributeType": "S"},
    {"AttributeName": "GSI2SK", "AttributeType": "S"},
    {"AttributeName": "GSI3PK", "AttributeType": "S"},
    {"AttributeName": "GSI3SK", "AttributeType": "S"},
    {"AttributeName": "GSI4PK", "AttributeType": "S"},
    {"AttributeName": "GSI4SK", "AttributeType": "S"},
]


def create_table_if_missing(
    table_name: str,
    endpoint_url: str | None = None,
    region_name: str = "ap-southeast-1",
) -> None:
    """Create the single table with its GSIs, stream and TTL if it does not exist."""
    client = boto3.client("dynamodb", endpoint_url=endpoint_url, region_name=region_name)
    try:
        client.describe_table(TableName=table_name)
        return
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceNotFoundException":
            raise

    client.create_table(
        TableName=table_name,
        BillingMode="PAY_PER_REQUEST",
        KeySchema=[
            {"AttributeName": "PK", "KeyType": "HASH"},
            {"AttributeName": "SK", "KeyType": "RANGE"},
        ],
        AttributeDefinitions=cast(Any, ATTRIBUTE_DEFINITIONS),
        GlobalSecondaryIndexes=cast(Any, GSI_DEFINITIONS),
        StreamSpecification={"StreamEnabled": True, "StreamViewType": "NEW_AND_OLD_IMAGES"},
    )
    client.get_waiter("table_exists").wait(TableName=table_name)
    client.update_time_to_live(
        TableName=table_name,
        TimeToLiveSpecification={"AttributeName": "expiresAt", "Enabled": True},
    )


@lru_cache(maxsize=1)
def get_table() -> Any:
    """Return the process-wide table handle.

    boto3's resource stubs omit the dynamic `query`/`get_item` methods, so the
    handle is intentionally typed as Any at this boundary.
    """
    settings = get_settings()
    resource = boto3.resource(
        "dynamodb",
        region_name=settings.aws_region,
        endpoint_url=settings.dynamodb_endpoint_url,
    )
    return resource.Table(settings.kiosk_table_name)

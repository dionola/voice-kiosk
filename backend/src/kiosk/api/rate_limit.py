"""Rate limits for the anonymous endpoints that spend money (model and speech calls).

Fixed-window counters in the existing DynamoDB table (atomic ADD, TTL cleans up), so there is
nothing extra to pay for or deploy. Each request is checked against, in order:

1. the caller's IP per minute, then per hour
2. one global counter for the whole day (the wallet cap)

The global counter is only charged for requests that passed the per-IP checks, so one noisy client
cannot use it up by being refused. A refusal is HTTP 429 with a friendly message and `Retry-After`.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request

from kiosk.adapters.clock import Clock
from kiosk.adapters.dynamodb.table import get_table
from kiosk.api.deps import get_clock
from kiosk.config import Settings, get_settings

logger = logging.getLogger(__name__)

MINUTE = 60
HOUR = 3600
DAY = 86400

# CloudFront is the only hop we trust. The Lambda function URL appends the address of whoever
# connected to it (CloudFront), and CloudFront appends the viewer, so it is second from the end.
TRUSTED_PROXY_HOPS = 1


@dataclass(frozen=True)
class Limits:
    """Allowed requests for one endpoint."""

    per_ip_minute: int
    per_ip_hour: int
    per_day: int


def client_ip(request: Request, hops: int = TRUSTED_PROXY_HOPS) -> str:
    """The caller's address, taking the entry `hops` from the right of X-Forwarded-For.

    Anything left of that is client-supplied and can be forged, so it is never trusted. Without the
    header (local dev, tests) the socket peer is used. Caveat: a caller that reaches the Lambda URL
    directly, skipping CloudFront, can choose its own bucket; the daily cap still bounds the cost.
    """
    forwarded = request.headers.get("x-forwarded-for", "")
    parts = [part.strip() for part in forwarded.split(",") if part.strip()]
    if parts:
        return parts[max(len(parts) - 1 - hops, 0)]
    return request.client.host if request.client else "unknown"


def _hit(table: Any, scope: str, who: str, window: int, now: int) -> int:
    """Count this request in its window and return the running total."""
    bucket = now // window
    response = table.update_item(
        Key={"PK": f"RATE#{scope}#{who}", "SK": f"W{window}#{bucket}"},
        UpdateExpression="ADD hits :one SET expiresAt = :ttl",
        ExpressionAttributeValues={":one": 1, ":ttl": (bucket + 2) * window},
        ReturnValues="UPDATED_NEW",
    )
    return int(response["Attributes"]["hits"])


def _refuse(message: str, retry_after: int) -> HTTPException:
    return HTTPException(
        status_code=429, detail=message, headers={"Retry-After": str(max(retry_after, 1))}
    )


def check(scope: str, ip: str, limits: Limits, now: int, table: Any) -> None:
    """Raise 429 when this request is over a limit."""
    if _hit(table, scope, ip, MINUTE, now) > limits.per_ip_minute:
        raise _refuse(
            "You're going a little fast. Please wait a minute and try again.",
            MINUTE - now % MINUTE,
        )
    if _hit(table, scope, ip, HOUR, now) > limits.per_ip_hour:
        raise _refuse(
            "That's a lot of requests from this device. Please try again in a while.",
            HOUR - now % HOUR,
        )
    if _hit(table, scope, "ALL", DAY, now) > limits.per_day:
        logger.warning("daily cap reached for %s", scope)
        raise _refuse(
            "The demo assistant has hit its daily limit. Please come back tomorrow, "
            "or order with the touch menu.",
            DAY - now % DAY,
        )


def limits_for(scope: str, settings: Settings) -> Limits:
    """Per-endpoint limits from settings."""
    if scope == "voice":
        return Limits(
            settings.rate_voice_per_ip_minute,
            settings.rate_voice_per_ip_hour,
            settings.rate_voice_per_day,
        )
    return Limits(
        settings.rate_chat_per_ip_minute,
        settings.rate_chat_per_ip_hour,
        settings.rate_chat_per_day,
    )


def rate_limited(scope: str) -> Callable[..., None]:
    """Build a FastAPI dependency that enforces the limits for `scope` ("chat" or "voice")."""

    def dependency(request: Request, clock: Annotated[Clock, Depends(get_clock)]) -> None:
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return
        check(
            scope,
            client_ip(request),
            limits_for(scope, settings),
            int(clock.now().timestamp()),
            get_table(),
        )

    return dependency

"""Resolve the active payment provider from env settings, optionally overridden by SSM."""

from __future__ import annotations

import time
from typing import Any

from kiosk.config import Settings, get_settings
from kiosk.domain.payment_providers import PaymentProvider, build_provider

_CACHE_SECONDS = 60
_cache: dict[str, Any] = {"at": 0.0, "values": {}}
_NAMES = (
    "provider",
    "stripe_secret_key",
    "stripe_webhook_secret",
    "paymongo_secret_key",
    "paymongo_webhook_secret",
)


def _ssm_values(prefix: str, region: str) -> dict[str, str]:
    """Read `<prefix>/<name>` parameters (SecureString allowed); cached for a minute."""
    now = time.monotonic()
    if _cache["values"] and now - float(_cache["at"]) < _CACHE_SECONDS:
        return dict(_cache["values"])
    import boto3  # noqa: PLC0415 - only needed when SSM is configured

    client = boto3.client("ssm", region_name=region)
    found: dict[str, str] = {}
    response = client.get_parameters_by_path(Path=prefix, WithDecryption=True)
    for parameter in response.get("Parameters", []):
        name = str(parameter["Name"]).rsplit("/", 1)[-1]
        if name in _NAMES:
            found[name] = str(parameter["Value"])
    _cache.update(at=now, values=found)
    return found


def active_provider(settings: Settings | None = None) -> PaymentProvider | None:
    """The configured hosted-checkout provider, or None for the built-in mock QR."""
    settings = settings or get_settings()
    values = {
        "provider": settings.payment_provider,
        "stripe_secret_key": settings.stripe_secret_key,
        "stripe_webhook_secret": settings.stripe_webhook_secret,
        "paymongo_secret_key": settings.paymongo_secret_key,
        "paymongo_webhook_secret": settings.paymongo_webhook_secret,
    }
    if settings.payment_ssm_prefix:
        values.update(
            {
                k: v
                for k, v in _ssm_values(settings.payment_ssm_prefix, settings.aws_region).items()
                if v
            }
        )
    return build_provider(
        values["provider"],
        stripe_key=values["stripe_secret_key"],
        stripe_webhook=values["stripe_webhook_secret"],
        paymongo_key=values["paymongo_secret_key"],
        paymongo_webhook=values["paymongo_webhook_secret"],
    )


def provider_by_name(name: str, settings: Settings | None = None) -> PaymentProvider | None:
    """The provider for webhook routing: only the active one is accepted."""
    active = active_provider(settings)
    return active if active is not None and active.name == name else None

"""Deterministic ids and request hashing."""

from __future__ import annotations

import hashlib
import json
from typing import Any
from uuid import uuid4


def new_id(prefix: str) -> str:
    """A random, prefixed identifier."""
    return f"{prefix}_{uuid4().hex}"


def order_id_for(branch_id: str, idempotency_key: str) -> str:
    """Deterministic order id makes duplicate submissions harmless."""
    digest = hashlib.sha256(f"{branch_id}:{idempotency_key}".encode()).hexdigest()
    return f"ord_{digest[:24]}"


def hash_value(value: str) -> str:
    """One-way hash for idempotency keys and PII references."""
    return hashlib.sha256(value.encode()).hexdigest()


def hash_payload(payload: Any) -> str:
    """Canonical request hash for idempotency conflict detection."""
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode()).hexdigest()

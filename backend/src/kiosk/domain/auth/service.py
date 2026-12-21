"""Local password auth and signed staff tokens (Cognito replaces this in AWS)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time

from kiosk.adapters.ids import new_id
from kiosk.domain.auth.models import StaffAccount, StaffSession
from kiosk.domain.errors import ConflictError, ForbiddenError, NotFoundError
from kiosk.domain.orders.state_machine import Role
from kiosk.domain.ports import StaffStore

TOKEN_TTL_SECONDS = 12 * 3600

DEFAULT_STAFF = (
    ("manager@jollibee.test", "manager123", Role.MANAGER, "staff_manager"),
    ("cashier@jollibee.test", "cashier123", Role.CASHIER, "staff_cashier"),
)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=salt.encode(), n=2**14, r=8, p=1, dklen=64)
    return f"scrypt${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    scheme, salt, digest = stored.split("$", 2)
    if scheme != "scrypt":
        return False
    expected = bytes.fromhex(digest)
    actual = hashlib.scrypt(
        password.encode(), salt=salt.encode(), n=2**14, r=8, p=1, dklen=len(expected)
    )
    return hmac.compare_digest(expected, actual)


def _b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def _unb64(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


class AuthService:
    def __init__(
        self, store: StaffStore, secret: str, branch_id: str, seed_defaults: bool = False
    ) -> None:
        self._store = store
        self._secret = secret
        self._branch_id = branch_id
        self._seed_defaults = seed_defaults

    def ensure_defaults(self) -> None:
        if self._store.count() > 0:
            return
        for email, password, role, staff_id in DEFAULT_STAFF:
            self._store.put(
                StaffAccount(
                    id=staff_id,
                    email=email,
                    password_hash=hash_password(password),
                    role=role,
                    branch_id=self._branch_id,
                )
            )

    def _issue(self, account: StaffAccount) -> str:
        payload = {
            "staffId": account.id,
            "email": account.email,
            "role": account.role.value,
            "branchId": account.branch_id,
            "exp": int(time.time()) + TOKEN_TTL_SECONDS,
        }
        body = _b64(json.dumps(payload, separators=(",", ":")).encode())
        signature = hmac.new(self._secret.encode(), body.encode(), hashlib.sha256).digest()
        return f"{body}.{_b64(signature)}"

    def _ensure_defaults(self) -> None:
        if self._seed_defaults:
            self.ensure_defaults()

    def login(self, email: str, password: str) -> tuple[StaffSession, str]:
        self._ensure_defaults()
        account = self._store.get_by_email(email)
        if account is None or not verify_password(password, account.password_hash):
            raise ForbiddenError("Invalid email or password")
        session = StaffSession(
            staff_id=account.id,
            email=account.email,
            role=account.role,
            branch_id=account.branch_id,
        )
        return session, self._issue(account)

    def session_from_token(self, token: str | None) -> StaffSession | None:
        if not token or "." not in token:
            return None
        body, signature = token.split(".", 1)
        expected = hmac.new(self._secret.encode(), body.encode(), hashlib.sha256).digest()
        try:
            if not hmac.compare_digest(_b64(expected), signature):
                return None
            payload = json.loads(_unb64(body))
            if int(payload["exp"]) <= int(time.time()):
                return None
            return StaffSession.model_validate(payload)
        except (ValueError, KeyError, json.JSONDecodeError):
            return None

    def list_staff(self) -> list[StaffAccount]:
        self._ensure_defaults()
        return sorted(self._store.list(), key=lambda account: account.email)

    def create_staff(self, email: str, password: str, role: Role) -> StaffAccount:
        self._ensure_defaults()
        normalized = email.strip().lower()
        if self._store.get_by_email(normalized) is not None:
            raise ConflictError("That email is already registered")
        account = StaffAccount(
            id=new_id("staff"),
            email=normalized,
            password_hash=hash_password(password),
            role=role,
            branch_id=self._branch_id,
        )
        self._store.put(account)
        return account

    def update_staff(
        self, email: str, role: Role | None = None, password: str | None = None
    ) -> StaffAccount:
        self._ensure_defaults()
        account = self._store.get_by_email(email)
        if account is None:
            raise NotFoundError("Staff member not found")
        updated = account.model_copy(
            update={
                "role": role or account.role,
                "password_hash": (
                    hash_password(password) if password else account.password_hash
                ),
            }
        )
        self._store.put(updated)
        return updated

    def seed_staff(self) -> None:
        """Create one extra account (used by tests)."""
        self._store.put(
            StaffAccount(
                id=new_id("staff"),
                email="kitchen@jollibee.test",
                password_hash=hash_password("kitchen123"),
                role=Role.KITCHEN,
                branch_id=self._branch_id,
            )
        )

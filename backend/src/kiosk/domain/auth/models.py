"""Local staff accounts."""

from __future__ import annotations

from kiosk.domain.base import CamelModel
from kiosk.domain.orders.state_machine import Role


class StaffAccount(CamelModel):
    id: str
    email: str
    password_hash: str
    role: Role
    branch_id: str


class StaffSession(CamelModel):
    staff_id: str
    email: str
    role: Role
    branch_id: str

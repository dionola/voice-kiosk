"""Cart models. Lines carry choices only; prices are always recomputed."""

from __future__ import annotations

from datetime import datetime

from pydantic import Field, field_validator

from kiosk.domain.base import CamelModel


class CartLine(CamelModel):
    line_id: str
    item_id: str
    quantity: int = Field(ge=1, le=99)
    option_ids: list[str] = Field(default_factory=list)
    notes: str | None = Field(default=None, max_length=200)

    @field_validator("option_ids")
    @classmethod
    def unique_options(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned or None


class Cart(CamelModel):
    session_id: str
    branch_id: str
    lines: list[CartLine] = Field(default_factory=list)
    version: int = Field(default=1, ge=1)
    created_at: datetime
    expires_at: datetime

    def find_line(self, line_id: str) -> CartLine | None:
        return next((line for line in self.lines if line.line_id == line_id), None)

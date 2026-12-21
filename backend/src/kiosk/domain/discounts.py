"""Senior citizen / PWD discount grant and its PH rules."""

from __future__ import annotations

from enum import StrEnum

from pydantic import Field, model_validator

from kiosk.domain.base import CamelModel


class DiscountType(StrEnum):
    SENIOR = "senior"
    # A discount type, not a password.
    PWD = "pwd"  # noqa: S105  # nosec B105


class DiscountGrant(CamelModel):
    """One qualifying ID. `covers` is how many diners share it."""

    type: DiscountType
    id_number: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=120)
    covers: int = Field(default=1, ge=1, le=20)
    diners: int = Field(default=1, ge=1, le=50)

    @model_validator(mode="after")
    def covers_cannot_exceed_diners(self) -> DiscountGrant:
        if self.covers > self.diners:
            raise ValueError("covers cannot exceed diners")
        return self

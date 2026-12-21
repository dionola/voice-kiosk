"""Integer-centavo money. Floats are rejected at the boundary."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Self

VAT_RATE = Decimal("0.12")
SENIOR_PWD_DISCOUNT_RATE = Decimal("0.20")


def round_half_up(value: Decimal) -> int:
    """Round to the nearest centavo/whole unit using BIR-style half-up."""
    return int(value.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def pesos_to_centavos(value: str | int | Decimal) -> int:
    """Convert a peso amount to integer centavos without using float."""
    if isinstance(value, float):
        raise TypeError("use str/Decimal for pesos, never float")
    amount = Decimal(str(value))
    return round_half_up(amount * 100)


@dataclass(frozen=True, order=True)
class Money:
    """An immutable non-negative amount in centavos."""

    centavos: int

    def __post_init__(self) -> None:
        if type(self.centavos) is not int:
            raise TypeError("Money requires integer centavos")
        if self.centavos < 0:
            raise ValueError("Money cannot be negative")

    @classmethod
    def zero(cls) -> Self:
        return cls(0)

    @classmethod
    def from_pesos(cls, value: str | int | Decimal) -> Self:
        return cls(pesos_to_centavos(value))

    def __add__(self, other: Money) -> Money:
        return Money(self.centavos + other.centavos)

    def __sub__(self, other: Money) -> Money:
        result = self.centavos - other.centavos
        if result < 0:
            raise ValueError("Money subtraction would be negative")
        return Money(result)

    def __mul__(self, quantity: int) -> Money:
        if type(quantity) is not int or quantity < 0:
            raise ValueError("quantity must be a non-negative integer")
        return Money(self.centavos * quantity)

    def to_pesos(self) -> Decimal:
        return Decimal(self.centavos) / 100

    def format(self) -> str:
        return f"₱{self.to_pesos():,.2f}"

    def split(self, numerator: int, denominator: int) -> Money:
        """Allocate a proportional share, rounded half-up."""
        if denominator <= 0 or numerator < 0 or numerator > denominator:
            raise ValueError("invalid split")
        return Money(round_half_up(Decimal(self.centavos) * numerator / denominator))

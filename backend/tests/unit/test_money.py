"""Integer-centavo money."""

from decimal import Decimal

import pytest

from kiosk.domain.money import Money, pesos_to_centavos, round_half_up


def test_peso_conversion_never_uses_float() -> None:
    assert pesos_to_centavos("1120.00") == 112000
    assert pesos_to_centavos(Decimal("0.01")) == 1
    assert pesos_to_centavos(0) == 0
    with pytest.raises(TypeError):
        pesos_to_centavos(1.5)  # type: ignore[arg-type]


def test_round_half_up() -> None:
    assert round_half_up(Decimal("0.49")) == 0
    assert round_half_up(Decimal("0.50")) == 1
    assert round_half_up(Decimal("2.5")) == 3


def test_money_arithmetic_and_display() -> None:
    price = Money.from_pesos("1120")
    assert price.centavos == 112000
    assert (price + Money(500)).centavos == 112500
    assert (price - Money(12000)).centavos == 100000
    assert (price * 2).centavos == 224000
    assert Money.zero().centavos == 0
    assert price.to_pesos() == Decimal("1120")
    assert price.format() == "₱1,120.00"
    assert price.split(1, 4).centavos == 28000


def test_money_rejects_invalid_values() -> None:
    with pytest.raises(TypeError):
        Money(1.5)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        Money(-1)
    with pytest.raises(ValueError):
        Money(10) - Money(20)
    with pytest.raises(ValueError):
        Money(10) * -1
    with pytest.raises(ValueError):
        Money(10).split(-1, 4)
    with pytest.raises(ValueError):
        Money(10).split(5, 4)

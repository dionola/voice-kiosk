"""Counter tender validation and change."""

import pytest

from kiosk.domain.errors import ValidationError
from kiosk.domain.payments import PaymentMethod, PaymentTender, build_payments
from tests.factories import NOW


def test_cash_change() -> None:
    payments = build_payments(
        [PaymentTender(method=PaymentMethod.CASH, amount=8500, tendered=10000)],
        8500,
        NOW,
    )
    assert payments[0].change == 1500
    assert payments[0].tendered == 10000


def test_split_and_ewallet_exact() -> None:
    payments = build_payments(
        [
            PaymentTender(method=PaymentMethod.CASH, amount=4000, tendered=4000),
            PaymentTender(method=PaymentMethod.GCASH, amount=4500, reference="GC-1"),
        ],
        8500,
        NOW,
    )
    assert [payment.amount for payment in payments] == [4000, 4500]
    assert payments[1].reference == "GC-1"


def test_invalid_tenders() -> None:
    with pytest.raises(ValidationError):
        build_payments([], 100, NOW)
    with pytest.raises(ValidationError):
        build_payments([PaymentTender(method=PaymentMethod.CASH, amount=100)], 200, NOW)
    with pytest.raises(ValidationError):
        build_payments(
            [PaymentTender(method=PaymentMethod.GCASH, amount=100, tendered=200)], 100, NOW
        )
    with pytest.raises(ValidationError):
        build_payments(
            [PaymentTender(method=PaymentMethod.CASH, amount=100, tendered=50)], 100, NOW
        )

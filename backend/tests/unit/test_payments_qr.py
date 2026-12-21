"""Fake QR provider."""

from kiosk.domain.payments_qr import create_fake_qr, intent_for, verify_intent
from tests.factories import NOW


def test_fake_qr_is_an_svg_data_uri() -> None:
    payment = create_fake_qr("ord_1", 8500, NOW, "secret")
    assert payment.intent_id.startswith("pi_")
    assert payment.amount == 8500
    assert payment.qr_image_url.startswith("data:image/svg+xml;base64,")
    assert payment.expires_at > NOW


def test_intent_is_bound_to_the_order() -> None:
    intent = intent_for("ord_1", "secret")
    assert verify_intent("ord_1", intent, "secret")
    assert not verify_intent("ord_2", intent, "secret")
    assert not verify_intent("ord_1", intent, "other")

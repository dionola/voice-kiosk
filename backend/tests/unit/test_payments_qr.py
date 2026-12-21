"""Fake QR provider."""

from kiosk.domain.payments_qr import create_fake_qr
from tests.factories import NOW


def test_fake_qr_is_an_svg_data_uri() -> None:
    payment = create_fake_qr("ord_1", 8500, NOW)
    assert payment.intent_id.startswith("pi_")
    assert payment.amount == 8500
    assert payment.qr_image_url.startswith("data:image/svg+xml;base64,")
    assert payment.expires_at > NOW

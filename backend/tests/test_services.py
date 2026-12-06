"""Tests for Twilio Service and Pricing Engine edge cases."""

from unittest.mock import MagicMock

import pytest
from pydantic import SecretStr
from fastapi import HTTPException

from backend.app.config import settings
from backend.app.pricing import calculate_authoritative_fare
from backend.app.services.twilio_service import TwilioService


def test_twilio_normalize_e164():
    """E.164 normalization handles Indian 10-digit, 12-digit, and international formats."""
    svc = TwilioService()

    # 10 digit Indian
    assert svc.normalize_e164("9876543210") == "+919876543210"

    # Already formatted
    assert svc.normalize_e164("+919876543210") == "+919876543210"

    # US number
    assert svc.normalize_e164("+17372583478") == "+17372583478"

    # Invalid characters or length
    with pytest.raises(ValueError):
        svc.normalize_e164("12345")


def test_twilio_feature_flag_disables_sms_even_with_credentials(monkeypatch):
    """A disabled SMS capability must not initialize Twilio from configured secrets."""
    monkeypatch.setattr(settings, "TWILIO_SMS_ENABLED", False)
    monkeypatch.setattr(settings, "TWILIO_ACCOUNT_SID", SecretStr("AC00000000000000000000000000000000"))
    monkeypatch.setattr(settings, "TWILIO_AUTH_TOKEN", SecretStr("synthetic-test-token"))
    monkeypatch.setattr(settings, "TWILIO_PHONE_NUMBER", "+15551234567")

    svc = TwilioService()
    assert svc._client is None
    assert svc.is_configured is False


def test_twilio_unconfigured_service():
    """Unconfigured Twilio returns failure dict without raising exceptions."""
    orig_sid = settings.TWILIO_ACCOUNT_SID
    settings.TWILIO_ACCOUNT_SID = None

    try:
        svc = TwilioService()
        res = svc.send_emergency_sos(
            to_phone="+919876543210",
            rider_name="Test",
            latitude=12.9716,
            longitude=77.5946,
        )
        assert res["success"] is False
        assert "unavailable" in res["error"].lower()

        res_pass = svc.send_booking_pass_sms(
            to_phone="+919876543210",
            booking_code="BK-123456",
            origin="Metro",
            destination="Mall",
            boarding_pin="1234",
        )
        assert res_pass["success"] is False
    finally:
        settings.TWILIO_ACCOUNT_SID = orig_sid


def test_twilio_send_booking_pass_nameerror_bug_fix():
    """Verify send_booking_pass_sms does not fail with NameError when exception occurs."""
    svc = TwilioService()
    mock_client = MagicMock()
    mock_client.messages.create.side_effect = Exception("Twilio API network timeout")
    svc._client = mock_client
    svc.from_phone = "+1234567890"

    # Must not raise NameError!
    res = svc.send_booking_pass_sms(
        to_phone="+919876543210",
        booking_code="BK-TEST",
        origin="Central Station",
        destination="Airport",
        boarding_pin="5678",
    )
    assert res["success"] is False
    assert "twilio api network timeout" in res["error"].lower()


def test_pricing_auto_and_cab():
    """Pricing calculation for auto and cab categories matches fare specification."""
    pickup = (12.9758, 77.6045)
    dest = (12.9784, 77.6408)  # ~4km

    # Auto: base 30, per_km 15, per_min 1.5, min_fare 40
    res_auto = calculate_authoritative_fare("auto", pickup, dest, client_distance_km=4.5)
    assert res_auto.fare_min >= 40
    assert res_auto.fare_max >= res_auto.fare_min
    assert res_auto.category == "auto"

    # Cab: base 50, per_km 20, per_min 2.0, min_fare 80
    res_cab = calculate_authoritative_fare("cab", pickup, dest, client_distance_km=4.5)
    assert res_cab.fare_min >= 80
    assert res_cab.fare_max >= res_cab.fare_min
    assert res_cab.category == "cab"


def test_pricing_missing_duration_recomputed():
    """Missing client duration is automatically estimated from distance."""
    pickup = (12.9758, 77.6045)
    dest = (12.9784, 77.6408)

    res = calculate_authoritative_fare(
        "bike", pickup, dest, client_distance_km=10.0, client_duration_minutes=None
    )
    assert res.validated_duration_minutes > 0
    assert res.fare_min > 0


def test_pricing_too_close_or_unsupported_category():
    """Too close coordinates or invalid category raise HTTPException 400."""
    with pytest.raises(HTTPException) as exc1:
        calculate_authoritative_fare("bike", (12.9716, 77.5946), (12.9716, 77.5946))
    assert exc1.value.status_code == 400

    with pytest.raises(HTTPException) as exc2:
        calculate_authoritative_fare("helicopter", (12.9716, 77.5946), (12.9900, 77.6000))
    assert exc2.value.status_code == 400

"""Tests for Safety and Emergency SOS Integration."""

from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from backend.app.models.safety import SosEvent
from backend.app.routers.safety import _SOS_RATE_LIMIT_CACHE
from backend.tests.conftest import create_test_token

SOS_PAYLOAD = {
    "emergency_contact_phone": "+919876543210",
    "rider_name": "Test Passenger",
    "latitude": 12.9716,
    "longitude": 77.5946,
    "trip_id": "TRIP-TEST-SOS-001",
}


@pytest.fixture(autouse=True)
def clear_sos_cache():
    """Clear in-memory SOS rate limit cache before each test."""
    _SOS_RATE_LIMIT_CACHE.clear()
    yield
    _SOS_RATE_LIMIT_CACHE.clear()


def test_sos_unauthenticated(client: TestClient):
    """SOS alert without authentication returns 401."""
    res = client.post("/api/v1/safety/sos-alert", json=SOS_PAYLOAD)
    assert res.status_code == 401


def test_sos_invalid_phone_format(client: TestClient, auth_headers):
    """Invalid phone format returns 400."""
    bad_payload = {**SOS_PAYLOAD, "emergency_contact_phone": "12345"}
    res = client.post("/api/v1/safety/sos-alert", json=bad_payload, headers=auth_headers)
    assert res.status_code == 400


def test_sos_twilio_failure_returns_503(client: TestClient, auth_headers, db_session):
    """When Twilio fails, returns 503 and records failed audit event."""
    with patch(
        "backend.app.services.twilio_service.twilio_service.send_emergency_sos"
    ) as mock_send:
        mock_send.return_value = {
            "success": False,
            "error": "Twilio gateway error",
            "message_sid": None,
            "maps_url": None,
        }
        res = client.post("/api/v1/safety/sos-alert", json=SOS_PAYLOAD, headers=auth_headers)
        assert res.status_code == 503
        data = res.json()
        assert "twilio gateway error" in data["detail"].lower()

        # Audit row must still be written with status='failed'
        audit = db_session.query(SosEvent).filter(SosEvent.user_id == "cust_test_001").first()
        assert audit is not None
        assert audit.status == "failed"


def test_sos_twilio_success_writes_audit(client: TestClient, auth_headers, db_session):
    """When Twilio succeeds, returns 200 with maps_url and records dispatched audit event."""
    with patch(
        "backend.app.services.twilio_service.twilio_service.send_emergency_sos"
    ) as mock_send:
        mock_send.return_value = {
            "success": True,
            "message": "SOS Emergency SMS dispatched",
            "message_sid": "SMtest1234567890abcdef",
            "maps_url": "https://maps.google.com/?q=12.97160,77.59460",
        }
        res = client.post("/api/v1/safety/sos-alert", json=SOS_PAYLOAD, headers=auth_headers)
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert "maps_url" in data
        assert data["event_id"] is not None

        # Audit row must be written with status='dispatched'
        audit = db_session.query(SosEvent).filter(SosEvent.id == data["event_id"]).first()
        assert audit is not None
        assert audit.status == "dispatched"
        assert audit.twilio_sid == "SMtest1234567890abcdef"
        assert audit.latitude == 12.9716
        assert audit.longitude == 77.5946


def test_sos_rate_limiting(client: TestClient):
    """User cannot trigger more than 3 SOS alerts per 10 minutes."""
    token = create_test_token(sub="rate_limit_user_sos")
    headers = {"Authorization": f"Bearer {token}"}

    with patch(
        "backend.app.services.twilio_service.twilio_service.send_emergency_sos"
    ) as mock_send:
        mock_send.return_value = {
            "success": True,
            "message": "SOS dispatched",
            "message_sid": "SMtest",
            "maps_url": "https://maps.google.com/?q=12.97160,77.59460",
        }
        # 3 allowed
        for _i in range(3):
            r = client.post("/api/v1/safety/sos-alert", json=SOS_PAYLOAD, headers=headers)
            assert r.status_code == 200

        # 4th rate limited -> 429
        r4 = client.post("/api/v1/safety/sos-alert", json=SOS_PAYLOAD, headers=headers)
        assert r4.status_code == 429
        assert "Retry-After" in r4.headers

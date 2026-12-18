"""Tests for Protected Administrative API Endpoints (Production Hardened)."""

from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from backend.app.config import settings
from backend.app.models.admin import AdminAuditLog
from backend.app.models.booking import Booking, BookingStatus


@pytest.fixture(autouse=True)
def ensure_service_role_key():
    """Ensure settings.SUPABASE_SERVICE_ROLE_KEY is set for admin PostgREST tests."""
    orig_key = settings.SUPABASE_SERVICE_ROLE_KEY
    settings.SUPABASE_SERVICE_ROLE_KEY = SecretStr("test-service-role-key-for-admin-tests")
    yield
    settings.SUPABASE_SERVICE_ROLE_KEY = orig_key


def test_admin_endpoints_require_admin_role(client: TestClient, auth_headers):
    """Non-admin user receives 403 Forbidden on all admin endpoints."""
    # Analytics
    res1 = client.get("/api/v1/admin/analytics", headers=auth_headers)
    assert res1.status_code == 403

    # Pending KYC
    res2 = client.get("/api/v1/admin/kyc-pending", headers=auth_headers)
    assert res2.status_code == 403

    # KYC Approve
    res3 = client.post("/api/v1/admin/kyc-approve/drv_101", headers=auth_headers)
    assert res3.status_code == 403

    # KYC Reject
    res4 = client.post(
        "/api/v1/admin/kyc-reject/drv_101",
        json={"reason": "Blurred driving licence"},
        headers=auth_headers,
    )
    assert res4.status_code == 403


def test_admin_analytics_does_not_report_a_completion_rate_without_finished_rides(client: TestClient, admin_headers):
    response = client.get("/api/v1/admin/analytics", headers=admin_headers)

    assert response.status_code == 200
    assert response.json()["metrics"]["funnel"]["completion_rate_percentage"] is None


def test_admin_analytics_aggregates_from_database(client: TestClient, admin_headers, db_session):
    """Analytics retrieves real aggregated metrics and writes an audit log."""
    # Seed bookings
    b1 = Booking(
        id="ride_test_analytics_1",
        customer_id="cust_001",
        pickup_name="A",
        pickup_address="A",
        pickup_latitude=12.0,
        pickup_longitude=77.0,
        destination_name="B",
        destination_address="B",
        destination_latitude=12.1,
        destination_longitude=77.1,
        ride_category="bike",
        estimated_distance_km=5.0,
        estimated_duration_minutes=15,
        estimated_fare_min=75,
        estimated_fare_max=95,
        currency="INR",
        status=BookingStatus.COMPLETED.value,
    )
    b2 = Booking(
        id="ride_test_analytics_2",
        customer_id="cust_002",
        pickup_name="C",
        pickup_address="C",
        pickup_latitude=12.0,
        pickup_longitude=77.0,
        destination_name="D",
        destination_address="D",
        destination_latitude=12.1,
        destination_longitude=77.1,
        ride_category="auto",
        estimated_distance_km=6.0,
        estimated_duration_minutes=20,
        estimated_fare_min=100,
        estimated_fare_max=120,
        currency="INR",
        status=BookingStatus.REQUESTED.value,
    )
    db_session.add_all([b1, b2])
    db_session.commit()

    res = client.get("/api/v1/admin/analytics", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()["metrics"]
    assert data["booking_source"] == "ride_requests"
    assert data["total_bookings"] == 2
    assert data["unique_customers"] == 2
    assert data["active_rides"] == 1
    assert data["funnel"]["completed_rides"] == 1

    # Check audit log written
    audit = db_session.query(AdminAuditLog).filter(AdminAuditLog.action == "view_analytics").first()
    assert audit is not None
    assert audit.admin_id == "admin_test_001"


def test_admin_list_drivers_kyc_mocked_supabase(client: TestClient, admin_headers, db_session):
    """Admin lists driver KYC queue calling PostgREST."""
    mock_drivers = [
        {
            "id": "drv_test_01",
            "full_name": "Ramesh Kumar",
            "phone": "+919876543210",
            "verification_status": "submitted",
            "vehicle_make": "Maruti",
            "vehicle_model": "Swift",
        }
    ]

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = mock_drivers

    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        instance = MagicMock()
        mock_client_cls.return_value.__enter__.return_value = instance
        instance.get.return_value = mock_resp

        res = client.get("/api/v1/admin/kyc-pending", headers=admin_headers)
        assert res.status_code == 200
        data = res.json()
        assert data["count"] == 1
        assert data["drivers"][0]["full_name"] == "Ramesh Kumar"

        # Check audit log written
        audit = (
            db_session.query(AdminAuditLog)
            .filter(AdminAuditLog.action == "list_driver_kyc")
            .first()
        )
        assert audit is not None


def test_admin_approve_driver_flow(client: TestClient, admin_headers, db_session):
    """Admin approves driver: updates PostgREST, inserts notification, writes audit log."""
    mock_get = MagicMock()
    mock_get.status_code = 200
    mock_get.json.return_value = [{"id": "drv_101", "user_id": "owner_101", "verification_status": "pending", "updated_at": "2026-01-01T00:00:00Z", "license_doc_url": "owner_101/license_1.jpg", "kyc_details": {"declarationsConfirmed": True, "termsVersionAccepted": "1", "drivingLicenseExpiry": "2099-01-01", "identityDocPath": "owner_101/aadhaar_1.jpg", "selfieDocPath": "owner_101/selfie_1.jpg", "vehicle": {"rcDocPath": "owner_101/rc_1.jpg", "insuranceDocPath": "owner_101/insurance_1.jpg", "insuranceValidUntil": "2099-01-01"}}}]

    mock_patch = MagicMock()
    mock_patch.status_code = 200
    mock_patch.json.return_value = [{"id": "drv_101", "verification_status": "approved"}]

    mock_post = MagicMock()
    mock_post.status_code = 201
    mock_post.json.return_value = {"signedURL": "/object/sign/temporary"}
    mock_post.status_code = 200

    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        instance = MagicMock()
        mock_client_cls.return_value.__enter__.return_value = instance
        instance.get.return_value = mock_get
        instance.patch.return_value = mock_patch
        instance.post.return_value = mock_post

        res = client.post("/api/v1/admin/kyc-approve/drv_101", headers=admin_headers)
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["driver"]["id"] == "drv_101"

        # Audit log verification
        audit = (
            db_session.query(AdminAuditLog)
            .filter(
                AdminAuditLog.action == "approve_driver_kyc",
                AdminAuditLog.target_id == "drv_101",
            )
            .first()
        )
        assert audit is not None
        assert audit.admin_id == "admin_test_001"


def test_admin_approval_rejects_incomplete_application(client: TestClient, admin_headers):
    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        instance = MagicMock()
        mock_client_cls.return_value.__enter__.return_value = instance
        instance.get.return_value.status_code = 200
        instance.get.return_value.json.return_value = [{"id": "drv_incomplete", "verification_status": "pending", "user_id": "owner", "kyc_details": {}}]
        response = client.post("/api/v1/admin/kyc-approve/drv_incomplete", headers=admin_headers)
        assert response.status_code == 409
        instance.patch.assert_not_called()


def test_admin_reject_driver_flow(client: TestClient, admin_headers, db_session):
    """Admin rejects driver: updates PostgREST with reason, inserts notification, writes audit."""
    mock_get = MagicMock()
    mock_get.status_code = 200
    mock_get.json.return_value = [{"id": "drv_102", "verification_status": "submitted"}]

    mock_patch = MagicMock()
    mock_patch.status_code = 200
    mock_patch.json.return_value = [{"id": "drv_102", "verification_status": "rejected"}]

    mock_post = MagicMock()
    mock_post.status_code = 201
    mock_post.json.return_value = [{"id": "notif_002"}]

    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        instance = MagicMock()
        mock_client_cls.return_value.__enter__.return_value = instance
        instance.get.return_value = mock_get
        instance.patch.return_value = mock_patch
        instance.post.return_value = mock_post

        res = client.post(
            "/api/v1/admin/kyc-reject/drv_102",
            json={"reason": "Expired vehicle insurance certificate"},
            headers=admin_headers,
        )
        assert res.status_code == 200
        data = res.json()
        assert data["success"] is True
        assert data["driver"]["id"] == "drv_102"

        # Audit log verification
        audit = (
            db_session.query(AdminAuditLog)
            .filter(
                AdminAuditLog.action == "reject_driver_kyc",
                AdminAuditLog.target_id == "drv_102",
            )
            .first()
        )
        assert audit is not None
        assert "insurance" in audit.details.lower()


def test_admin_supabase_error_maps_to_502(client: TestClient, admin_headers):
    """When Supabase PostgREST returns an upstream error, maps to HTTP 502 Bad Gateway."""
    mock_resp = MagicMock()
    mock_resp.status_code = 500
    mock_resp.text = "Internal PostgREST failure"

    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        instance = MagicMock()
        mock_client_cls.return_value.__enter__.return_value = instance
        instance.get.return_value = mock_resp

        res = client.get("/api/v1/admin/kyc-pending", headers=admin_headers)
        assert res.status_code == 502
        assert "Failed to fetch driver KYC profiles" in res.json()["detail"]


def test_admin_get_driver_kyc_detail_success(client: TestClient, admin_headers):
    """Admin retrieves single driver detail from Supabase."""
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = [{"id": "drv_detail_01", "full_name": "Deepak"}]

    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        instance = MagicMock()
        mock_client_cls.return_value.__enter__.return_value = instance
        instance.get.return_value = mock_resp

        res = client.get("/api/v1/admin/kyc-drivers/drv_detail_01", headers=admin_headers)
        assert res.status_code == 200
        assert res.json()["id"] == "drv_detail_01"


def test_admin_get_driver_kyc_detail_not_found_404(client: TestClient, admin_headers):
    """Admin receives 404 when driver does not exist in Supabase."""
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = []

    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        instance = MagicMock()
        mock_client_cls.return_value.__enter__.return_value = instance
        instance.get.return_value = mock_resp

        res = client.get("/api/v1/admin/kyc-drivers/drv_nonexistent", headers=admin_headers)
        assert res.status_code == 404

def test_legacy_france_approval_is_blocked(client: TestClient, admin_headers):
    mock_get = MagicMock(status_code=200)
    mock_get.json.return_value = [{"id": "drv_fr", "country_code": "FR", "verification_status": "pending"}]
    with patch("backend.app.routers.admin.httpx.Client") as mock_client_cls:
        upstream = mock_client_cls.return_value.__enter__.return_value
        upstream.get.return_value = mock_get
        res = client.post("/api/v1/admin/kyc-approve/drv_fr", headers=admin_headers)
        assert res.status_code == 409
        upstream.patch.assert_not_called()

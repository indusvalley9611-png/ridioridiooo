"""Comprehensive tests for NEXORA RIDE Rides API (Production Hardened)."""

from fastapi.testclient import TestClient

VALID_BOOKING_PAYLOAD = {
    "pickup": {
        "name": "MG Road Metro Station",
        "address": "MG Road, Bengaluru 560001",
        "latitude": 12.9758,
        "longitude": 77.6045,
    },
    "destination": {
        "name": "Indiranagar 100ft Road",
        "address": "100 Feet Rd, Indiranagar, Bengaluru 560038",
        "latitude": 12.9784,
        "longitude": 77.6408,
    },
    "ride_category": "bike",
    "estimated_distance_km": 4.5,
    "estimated_duration_minutes": 15,
    "currency": "INR",
}


def test_rides_auth_required(client: TestClient):
    """Booking creation fails with 401 if unauthenticated."""
    res = client.post("/api/v1/rides", json=VALID_BOOKING_PAYLOAD)
    assert res.status_code == 401


def test_create_booking_success(client: TestClient, auth_headers):
    """Valid booking creates with server-authoritative pricing and customer_id from token."""
    res = client.post("/api/v1/rides", json=VALID_BOOKING_PAYLOAD, headers=auth_headers)
    assert res.status_code == 201
    data = res.json()
    assert data["id"].startswith("ride_")
    assert data["customer_id"] == "cust_test_001"
    assert data["status"] == "requested"
    assert data["ride_category"] == "bike"
    # Server-computed fare must be positive and non-zero
    assert data["estimated_fare_min"] > 0
    assert data["estimated_fare_max"] >= data["estimated_fare_min"]


def test_cross_country_destination_is_rejected_server_side(client: TestClient, auth_headers):
    """An India pickup cannot be paired with a destination outside India."""
    payload = {
        **VALID_BOOKING_PAYLOAD,
        "destination": {
            **VALID_BOOKING_PAYLOAD["destination"],
            "name": "Paris",
            "address": "Paris, France",
            "latitude": 48.8566,
            "longitude": 2.3522,
        },
    }
    response = client.post("/api/v1/rides", json=payload, headers=auth_headers)
    assert response.status_code == 403
    assert "within India" in response.json()["detail"]


def test_non_india_pickup_is_rejected_server_side(client: TestClient, auth_headers):
    """A foreign pickup cannot be hidden behind an India phone number/address."""
    payload = {
        **VALID_BOOKING_PAYLOAD,
        "pickup": {
            **VALID_BOOKING_PAYLOAD["pickup"],
            "name": "Paris",
            "address": "Paris, France",
            "latitude": 48.8566,
            "longitude": 2.3522,
        },
    }
    response = client.post("/api/v1/rides", json=payload, headers=auth_headers)
    assert response.status_code == 403
    assert "within India" in response.json()["detail"]


def test_server_authoritative_fare_overrides_client_tampering(client: TestClient, auth_headers):
    """Client attempting to set fare to 1 rupee is overridden by server calculation."""
    tampered = {
        **VALID_BOOKING_PAYLOAD,
        "estimated_fare_min": 1,
        "estimated_fare_max": 2,
    }
    res = client.post("/api/v1/rides", json=tampered, headers=auth_headers)
    assert res.status_code == 201
    data = res.json()
    # Bike formula min fare is 30, for 4.5km base 25 + 4.5*12 = 79. Must NOT be 1!
    assert data["estimated_fare_min"] >= 30
    assert data["estimated_fare_min"] != 1


def test_distance_consistency_validation(client: TestClient, auth_headers):
    """Distance that deviates wildly from haversine distance is rejected with 400."""
    inconsistent = {
        **VALID_BOOKING_PAYLOAD,
        "estimated_distance_km": 500.0,  # Real coordinates are ~4km apart
    }
    res = client.post("/api/v1/rides", json=inconsistent, headers=auth_headers)
    assert res.status_code == 400
    assert "distance" in res.json()["detail"].lower()


def test_composite_idempotency(client: TestClient, auth_headers):
    """Same idempotency key with same user returns existing booking without duplicating."""
    payload = {
        **VALID_BOOKING_PAYLOAD,
        "idempotency_key": "unique_idem_key_12345",
    }
    # First call
    res1 = client.post("/api/v1/rides", json=payload, headers=auth_headers)
    assert res1.status_code == 201
    booking1 = res1.json()

    # Second call with same key returns the exact same booking
    res2 = client.post("/api/v1/rides", json=payload, headers=auth_headers)
    assert res2.status_code in (200, 201)
    booking2 = res2.json()
    assert booking1["id"] == booking2["id"]


def test_active_bookings_cap(client: TestClient, auth_headers):
    """User cannot exceed active bookings cap (max 3 by default)."""
    # Create 3 active bookings
    for i in range(3):
        res = client.post(
            "/api/v1/rides",
            json={**VALID_BOOKING_PAYLOAD, "idempotency_key": f"cap_key_{i}"},
            headers=auth_headers,
        )
        assert res.status_code == 201

    # 4th booking should be rejected with 409
    res4 = client.post(
        "/api/v1/rides",
        json={**VALID_BOOKING_PAYLOAD, "idempotency_key": "cap_key_4"},
        headers=auth_headers,
    )
    assert res4.status_code == 409
    assert "active booking limit" in res4.json()["detail"].lower()


def test_ownership_isolation_returns_404(client: TestClient, auth_headers, other_user_headers):
    """Querying another customer's booking returns 404 (not 403) to prevent enumeration."""
    # User 1 creates booking
    res = client.post("/api/v1/rides", json=VALID_BOOKING_PAYLOAD, headers=auth_headers)
    assert res.status_code == 201
    ride_id = res.json()["id"]

    # User 2 tries to read it
    res2 = client.get(f"/api/v1/rides/{ride_id}", headers=other_user_headers)
    assert res2.status_code == 404

    # User 2 tries to cancel it
    res_cancel = client.post(
        f"/api/v1/rides/{ride_id}/cancel",
        json={"reason": "Attempt cancel"},
        headers=other_user_headers,
    )
    assert res_cancel.status_code == 404


def test_list_bookings_filters_by_user_and_status(
    client: TestClient, auth_headers, other_user_headers
):
    """List bookings only returns the current user's bookings and supports status filter."""
    # User 1 creates a booking
    client.post("/api/v1/rides", json=VALID_BOOKING_PAYLOAD, headers=auth_headers)

    # User 2 creates a booking
    client.post("/api/v1/rides", json=VALID_BOOKING_PAYLOAD, headers=other_user_headers)

    # User 1 lists bookings
    res1 = client.get("/api/v1/rides", headers=auth_headers)
    assert res1.status_code == 200
    data1 = res1.json()
    assert len(data1["bookings"]) == 1
    assert data1["bookings"][0]["customer_id"] == "cust_test_001"

    # Status filter check
    res_filter = client.get("/api/v1/rides?status=requested", headers=auth_headers)
    assert res_filter.status_code == 200
    assert len(res_filter.json()["bookings"]) == 1

    # Invalid status filter
    res_invalid_filter = client.get("/api/v1/rides?status=invalid_status_xyz", headers=auth_headers)
    assert res_invalid_filter.status_code == 400


def test_cancellation_state_machine(client: TestClient, auth_headers):
    """Booking can be cancelled when requested, but cannot be cancelled twice."""
    res = client.post("/api/v1/rides", json=VALID_BOOKING_PAYLOAD, headers=auth_headers)
    ride_id = res.json()["id"]

    # Cancel once
    res_cancel = client.post(
        f"/api/v1/rides/{ride_id}/cancel",
        json={"reason": "Change of plans"},
        headers=auth_headers,
    )
    assert res_cancel.status_code == 200
    assert res_cancel.json()["status"] == "cancelled"

    # Cancel second time -> 400 Bad Request
    res_cancel2 = client.post(
        f"/api/v1/rides/{ride_id}/cancel",
        json={"reason": "Change of plans again"},
        headers=auth_headers,
    )
    assert res_cancel2.status_code == 400


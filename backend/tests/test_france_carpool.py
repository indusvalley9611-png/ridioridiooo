"""Tests for France Carpooling Compliance (Code des transports L3132-1).

Validates:
1. Distance-based price cap enforcement (max 0.20 EUR/km)
2. Exact cents advance mathematics (10% advance, 90% in-person payout)
3. Stripe PaymentIntent generation for 10% advance only
4. Webhook signature verification and event idempotency
5. 15-minute hold expiry and seat sweep
6. Refund policies (>= 24h, < 24h, driver cancellation)
7. 4-digit boarding PIN validation and in-person balance display
8. Administrator role-based access control for France finance portal & CSV
9. Country isolation: taxi booking forbidden in France, active in India
"""

import json
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest

from backend.app.config import settings
from backend.app.routers.france_carpool import calculate_france_amounts
from backend.tests.conftest import create_test_token

# ==============================================================================
# 1. Price Cap Enforcement (Code des transports L3132-1)
# ==============================================================================


def test_price_cap_valid(client, auth_headers):
    """Ride price within 0.20 EUR/km is approved."""
    payload = {
        "distance_km": 150.0,
        "price_per_seat": 25.0,  # Max allowed is 150 * 0.20 = 30.00 EUR
    }
    response = client.post("/api/v1/france/check-price-cap", json=payload, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is True
    assert data["max_allowed_price"] == 30.0
    assert data["price_per_seat"] == 25.0
    assert data["rate_per_km"] == settings.FR_MAX_EUR_PER_KM
    assert data["error_message"] is None


def test_price_cap_exceeded(client, auth_headers):
    """Ride price above 0.20 EUR/km is rejected with an explicit platform-policy explanation."""
    payload = {
        "distance_km": 100.0,
        "price_per_seat": 28.0,  # Max allowed is 100 * 0.20 = 20.00 EUR
    }
    response = client.post("/api/v1/france/check-price-cap", json=payload, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is False
    assert data["max_allowed_price"] == 20.0
    assert "configuré par YANA" in data["error_message"]
    assert "plafond légal" not in data["error_message"]


def test_price_cap_boundary(client, auth_headers):
    """Exact boundary price is allowed."""
    payload = {
        "distance_km": 200.0,
        "price_per_seat": 40.0,  # Exactly 200 * 0.20 = 40.00 EUR
    }
    response = client.post("/api/v1/france/check-price-cap", json=payload, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["is_valid"] is True
    assert data["max_allowed_price"] == 40.0


# ==============================================================================
# 2. Advance Mathematics (Exact Cents Arithmetic)
# ==============================================================================


def test_advance_and_remaining_math():
    """Validates 10% advance (in cents) and 90% in-person balance calculations."""
    total, advance, remaining, fee = calculate_france_amounts(25.0, 2)
    assert total == 50.0
    assert advance == 5.0
    assert remaining == 45.0
    assert fee == 5.0

    # Fractional cents rounding
    total_b, advance_b, remaining_b, fee_b = calculate_france_amounts(14.33, 3)
    assert total_b == 42.99
    assert advance_b == 4.30
    assert remaining_b == 38.69
    assert fee_b == 4.30
    assert round(advance_b + remaining_b, 2) == total_b


# ==============================================================================
# 3. France Booking Creation & Stripe PaymentIntent (10% only)
# ==============================================================================


def test_france_book_unauthenticated(client):
    """Unauthenticated booking attempt is rejected."""
    payload = {
        "ride_id": "test-ride-uuid",
        "seats_booked": 1,
        "passenger_name": "Jean Dupont",
        "passenger_phone": "+33612345678",
    }
    response = client.post("/api/v1/france/carpool/book", json=payload)
    assert response.status_code == 401


def test_france_payment_operations_fail_closed_when_disabled(client, auth_headers):
    """No booking or Stripe call starts unless the launch gate is explicitly open."""
    payload = {
        "ride_id": "test-ride-uuid",
        "seats_booked": 1,
        "passenger_name": "Jean Dupont",
        "passenger_phone": "+33612345678",
    }
    with patch.object(settings, "FRANCE_PAYMENTS_ENABLED", False):
        response = client.post("/api/v1/france/carpool/book", json=payload, headers=auth_headers)
    assert response.status_code == 503


@pytest.mark.parametrize("missing_stripe", [False, True])
@patch("backend.app.routers.france_carpool._get_stripe_client")
@patch("backend.app.routers.france_carpool.httpx.Client")
def test_france_book_creates_payment_intent(
    mock_client_cls, mock_get_stripe_client, client, auth_headers, missing_stripe
):
    """Booking creates Stripe PaymentIntent for 10% advance and locks seats for 15 min."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "ride-123",
                "driver_id": "driver-other-999",
                "status": "active",
                "country_code": "FR",
                "currency": "EUR",
                "price_per_seat": 30.0,
                "available_seats": 3,
                "distance_km": 150.0,
                "departure_time": (datetime.now(UTC) + timedelta(days=2)).isoformat(),
            }
        ],
    )

    mock_inner.post.return_value = MagicMock(
        status_code=201,
        json=lambda: [
            {
                "id": "book-999",
                "ride_id": "ride-123",
                "seats_booked": 2,
                "total_amount": 60.0,
                "advance_amount": 6.0,
                "remaining_due": 54.0,
                "booking_code": "NX-FR123",
                "boarding_pin": "4821",
                "status": "pending_payment",
                "payment_status": "unpaid",
            }
        ],
    )

    stripe_client = mock_get_stripe_client.return_value
    stripe_client.v1.payment_intents.create.return_value = MagicMock(
        id="pi_test_12345",
        client_secret="pi_test_12345_secret_abc",
        amount=600,  # 6.00 EUR in cents
        currency="eur",
    )

    payload = {
        "ride_id": "ride-123",
        "seats_booked": 2,
        "passenger_name": "Pierre Martin",
        "passenger_phone": "+33698765432",
    }
    if missing_stripe:
        mock_get_stripe_client.return_value = None
    response = client.post(
        "/api/v1/france/carpool/book",
        json=payload,
        headers={**auth_headers, "Idempotency-Key": "test-booking-idempotency-001"},
    )
    if missing_stripe:
        assert response.status_code == 503
        mock_inner.post.assert_not_called()
        assert "pi_mock" not in response.text
        return
    assert response.status_code == 200
    data = response.json()

    assert data["booking_id"] == "book-999"
    assert data["total_amount"] == 60.0
    assert data["advance_amount"] == 6.0
    assert data["remaining_due"] == 54.0
    assert data["currency"] == "EUR"
    assert data["boarding_pin"] == "4821"
    assert stripe_client.v1.payment_intents.create.call_args.kwargs["options"] == {
        "idempotency_key": "france-hold:cust_test_001:test-booking-idempotency-001"
    }


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_france_booking_rechecks_legal_price_cap(mock_client_cls, client, auth_headers):
    """The booking endpoint must not trust a ride row that bypassed the UI cap."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner
    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [{
            "id": "ride-over-cap",
            "driver_id": "driver-other-999",
            "status": "active",
            "country_code": "FR",
            "currency": "EUR",
            "price_per_seat": 25.0,
            "available_seats": 2,
            "distance_km": 100.0,
        }],
    )

    response = client.post(
        "/api/v1/france/carpool/book",
        json={
            "ride_id": "ride-over-cap",
            "seats_booked": 1,
            "passenger_name": "Jean Dupont",
            "passenger_phone": "+33612345678",
        },
        headers={**auth_headers, "Idempotency-Key": "cap-check-001"},
    )
    assert response.status_code == 400
    assert "configuré par YANA" in response.json()["detail"]
    assert "plafond légal" not in response.json()["detail"]
    mock_inner.post.assert_not_called()


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_france_booking_rejects_stripe_subminimum_advance(mock_client_cls, client, auth_headers):
    """A stored 10% advance must meet Stripe's EUR minimum charge."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner
    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [{
            "id": "ride-too-cheap",
            "driver_id": "driver-other-999",
            "status": "active",
            "country_code": "FR",
            "currency": "EUR",
            "price_per_seat": 2.0,
            "available_seats": 2,
            "distance_km": 100.0,
        }],
    )

    response = client.post(
        "/api/v1/france/carpool/book",
        json={
            "ride_id": "ride-too-cheap",
            "seats_booked": 1,
            "passenger_name": "Jean Dupont",
            "passenger_phone": "+33612345678",
        },
        headers={**auth_headers, "Idempotency-Key": "minimum-advance-001"},
    )
    assert response.status_code == 400
    assert "5,00" in response.json()["detail"]
    mock_inner.post.assert_not_called()


# ==============================================================================
# 4. Webhook Signature Check & Idempotency
# ==============================================================================


def test_webhook_missing_signature(client):
    """Webhook rejects payload when in production without signature."""
    with patch.object(settings, "ENVIRONMENT", "production"):
        response = client.post("/api/v1/france/carpool/webhook", content=b"{}")
        assert response.status_code == 400


@patch("backend.app.routers.france_carpool.stripe.Webhook.construct_event")
@patch("backend.app.routers.france_carpool.httpx.Client")
def test_webhook_payment_intent_succeeded(mock_client_cls, mock_construct_event, client):
    """Verified webhook delegates one atomic transition and is idempotent."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner
    mock_inner.post.side_effect = [
        MagicMock(status_code=200, json=lambda: "processed"),
        MagicMock(status_code=200, json=lambda: "duplicate"),
    ]

    event_payload = {
        "id": "evt_test_unique_001",
        "type": "payment_intent.succeeded",
        "data": {
            "object": {
                "id": "pi_test_12345",
                "amount": 600,
                "metadata": {
                    "ride_id": "ride-123",
                    "user_id": "user-456",
                },
            }
        },
    }
    mock_construct_event.return_value = event_payload
    body = json.dumps(event_payload).encode("utf-8")
    webhook_headers = {"stripe-signature": "t=123,v1=sig_mock"}

    response = client.post("/api/v1/france/carpool/webhook", content=body, headers=webhook_headers)
    assert response.status_code == 200
    assert response.json()["status"] == "success"

    # Idempotent second delivery with same event id
    response2 = client.post("/api/v1/france/carpool/webhook", content=body, headers=webhook_headers)
    assert response2.status_code == 200
    assert response2.json()["status"] == "duplicate_ignored"
    mock_inner.patch.assert_not_called()


@patch("backend.app.routers.france_carpool.stripe.Webhook.construct_event")
@patch("backend.app.routers.france_carpool.httpx.Client")
def test_webhook_does_not_acknowledge_failed_atomic_transition(
    mock_client_cls, mock_construct_event, client
):
    """A failed transaction must remain retryable rather than consuming the event."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner
    mock_inner.post.return_value = MagicMock(status_code=500, text="database unavailable")
    mock_construct_event.return_value = {
        "id": "evt_retry_001",
        "type": "payment_intent.succeeded",
        "data": {"object": {"id": "pi_retry_001", "amount": 600}},
    }

    response = client.post(
        "/api/v1/france/carpool/webhook",
        content=json.dumps(mock_construct_event.return_value).encode("utf-8"),
        headers={"stripe-signature": "t=123,v1=sig_mock"},
    )
    assert response.status_code == 503


# ==============================================================================
# 5. Hold Expiry and Seat Restoration
# ==============================================================================


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_sweep_expired_holds(mock_client_cls, client, admin_headers):
    """15-minute unpaid holds are swept and seats released."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner
    mock_inner.post.return_value = MagicMock(status_code=200, json=lambda: 1)

    response = client.post("/api/v1/france/carpool/sweep-expired-holds", headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["released_holds_count"] == 1


# ==============================================================================
# 6. Cancellation & Refund Rules
# ==============================================================================


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_cancellation_passenger_early_needs_real_refund(mock_client_cls, client, auth_headers):
    """A missing Stripe credential never fabricates a refund confirmation."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    departure = (datetime.now(UTC) + timedelta(hours=36)).isoformat()
    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "book-early",
                "user_id": "cust_test_001",
                "ride_id": "ride-1",
                "seats_booked": 1,
                "advance_amount": 5.0,
                "stripe_payment_intent_id": "pi_early_123",
                "status": "confirmed",
                "payment_status": "paid",
                "rides": {"driver_id": "driver-9", "departure_time": departure},
            }
        ],
    )
    mock_inner.patch.return_value = MagicMock(status_code=200, json=lambda: [{"id": "book-early"}])

    payload = {
        "booking_id": "book-early",
        "reason": "Changement de programme",
    }
    response = client.post("/api/v1/france/carpool/cancel", json=payload, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["refund_status"] == "refund_pending_admin"
    assert data["refund_amount"] == 0.0


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_cancellation_passenger_late_non_refundable(mock_client_cls, client, auth_headers):
    """Passenger cancelling < 24h before departure forfeits the 10% service fee."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    departure = (datetime.now(UTC) + timedelta(hours=8)).isoformat()
    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "book-late",
                "user_id": "cust_test_001",
                "ride_id": "ride-1",
                "seats_booked": 1,
                "advance_amount": 5.0,
                "stripe_payment_intent_id": "pi_late_123",
                "status": "confirmed",
                "payment_status": "paid",
                "rides": {"driver_id": "driver-9", "departure_time": departure},
            }
        ],
    )
    mock_inner.patch.return_value = MagicMock(status_code=200, json=lambda: [{"id": "book-late"}])

    payload = {
        "booking_id": "book-late",
        "reason": "Empêchement de dernière minute",
    }
    response = client.post("/api/v1/france/carpool/cancel", json=payload, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["refund_status"] == "non_refundable"
    assert data["refund_amount"] == 0.0


@patch("backend.app.routers.france_carpool._get_stripe_client")
@patch("backend.app.routers.france_carpool.httpx.Client")
def test_cancellation_driver_always_refunds(mock_client_cls, mock_get_stripe_client, client, auth_headers):
    """Driver cancellation always triggers a full refund of the passenger's 10% advance."""
    mock_get_stripe_client.return_value.v1.refunds.create.return_value = MagicMock(
        id="re_drv_123", status="succeeded"
    )
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    departure = (datetime.now(UTC) + timedelta(hours=2)).isoformat()
    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "book-driver-cancel",
                "user_id": "cust_passenger_001",
                "ride_id": "ride-1",
                "seats_booked": 1,
                "advance_amount": 5.0,
                "stripe_payment_intent_id": "pi_drv_123",
                "status": "confirmed",
                "payment_status": "paid",
                "rides": {"driver_id": "cust_test_001", "departure_time": departure},
            }
        ],
    )
    mock_inner.patch.return_value = MagicMock(
        status_code=200, json=lambda: [{"id": "book-driver-cancel"}]
    )

    payload = {
        "booking_id": "book-driver-cancel",
        "reason": "Panne véhicule",
    }
    response = client.post("/api/v1/france/carpool/cancel", json=payload, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["refund_status"] == "refunded"
    assert data["refund_amount"] == 5.0


# ==============================================================================
# 7. Boarding & In-Person Payment Due
# ==============================================================================


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_boarding_pin_success(mock_client_cls, client, auth_headers):
    """Driver enters valid 4-digit PIN to board passenger; returns remaining amount to collect."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "book-board-1",
                "status": "confirmed",
                "boarding_pin": "5821",
                "remaining_due": 45.0,
                "rides": {"driver_id": "cust_test_001"},
            }
        ],
    )
    mock_inner.patch.return_value = MagicMock(
        status_code=200, json=lambda: [{"id": "book-board-1", "status": "boarded"}]
    )

    payload = {
        "booking_id": "book-board-1",
        "boarding_pin": "5821",
    }
    response = client.post("/api/v1/france/carpool/board", json=payload, headers=auth_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "boarded"
    assert data["remaining_due_to_collect"] == 45.0
    assert "en direct" in data["message"]


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_boarding_pin_incorrect(mock_client_cls, client, auth_headers):
    """Invalid PIN is rejected with 400 Bad Request."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "book-board-1",
                "status": "confirmed",
                "boarding_pin": "5821",
                "remaining_due": 45.0,
                "rides": {"driver_id": "cust_test_001"},
            }
        ],
    )
    payload = {
        "booking_id": "book-board-1",
        "boarding_pin": "0000",
    }
    response = client.post("/api/v1/france/carpool/board", json=payload, headers=auth_headers)
    assert response.status_code == 400
    assert "incorrect" in response.json()["detail"]


# ==============================================================================
# 8. Admin Portal Role Gating & CSV Export
# ==============================================================================


def test_admin_finance_non_admin_forbidden(client, auth_headers):
    """Non-admin user calling admin finance endpoint receives 403 Forbidden."""
    response = client.get("/api/v1/france/admin/finance", headers=auth_headers)
    assert response.status_code == 403


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_admin_finance_authorized(mock_client_cls, client, admin_headers):
    """Admin user with app_metadata.role='admin' can view aggregates."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "b1",
                "advance_amount": 5.0,
                "remaining_due": 45.0,
                "platform_fee": 5.0,
                "payment_status": "paid",
                "status": "confirmed",
                "rides": {"driver_id": "drv-1"},
            }
        ],
    )
    response = client.get("/api/v1/france/admin/finance", headers=admin_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["total_advances_collected"] == 5.0
    assert data["net_platform_fees"] == 5.0
    assert data["total_confirmed_bookings"] == 1


@patch("backend.app.routers.france_carpool.httpx.Client")
def test_admin_finance_csv_export(mock_client_cls, client, admin_headers):
    """Admin can export financial audit CSV."""
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner

    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [],
    )
    response = client.get("/api/v1/france/admin/finance/csv", headers=admin_headers)
    assert response.status_code == 200
    assert "text/csv" in response.headers["content-type"]
    assert "Métrique" in response.text
    assert "Total Acomptes Collectés" in response.text


# ==============================================================================
# 9. Country Isolation: Taxi Prohibited in France
# ==============================================================================


def test_taxi_booking_prohibited_for_france_coordinates(client, auth_headers):
    """France coordinates are rejected by the India server geofence."""
    # Paris coordinates: 48.8809 N, 2.3553 E
    payload = {
        "pickup": {
            "name": "Paris Gare du Nord",
            "address": "Paris, France",
            "latitude": 48.8809,
            "longitude": 2.3553,
        },
        "destination": {
            "name": "Paris Gare de Lyon",
            "address": "Paris, France",
            "latitude": 48.8443,
            "longitude": 2.3744,
        },
        "ride_category": "cab",
        "estimated_distance_km": 5.2,
        "estimated_duration_minutes": 18,
        "estimated_fare_min": 150,
        "estimated_fare_max": 200,
        "currency": "INR",
        "idempotency_key": "test_taxi_fr_01",
    }
    response = client.post("/api/v1/rides", json=payload, headers=auth_headers)
    assert response.status_code == 403
    assert "within India" in response.json()["detail"]


def test_taxi_booking_prohibited_for_french_phone(client):
    """City taxi/auto booking is blocked for +33 French phone users."""
    token = create_test_token(sub="fr_user_1", phone="+33612345678")
    payload = {
        "pickup": {
            "name": "Point A",
            "address": "Somewhere",
            "latitude": 12.9716,  # Bangalore lat
            "longitude": 77.5946,  # Bangalore lon
        },
        "destination": {
            "name": "Point B",
            "address": "Somewhere else",
            "latitude": 12.9816,
            "longitude": 77.6046,
        },
        "ride_category": "cab",
        "estimated_distance_km": 4.0,
        "estimated_duration_minutes": 15,
        "estimated_fare_min": 100,
        "estimated_fare_max": 140,
        "currency": "INR",
        "idempotency_key": "test_taxi_fr_phone_01",
    }
    response = client.post(
        "/api/v1/rides", json=payload, headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == 403
    assert "L3132-1" in response.json()["detail"]


@pytest.mark.parametrize("stripe_status, expected_status", [("succeeded", 200), ("processing", 400), ("missing", 400)])
@patch("backend.app.routers.france_carpool._get_stripe_client")
@patch("backend.app.routers.france_carpool.httpx.Client")
def test_confirm_france_payment_synchronous(
    mock_client_cls, mock_get_stripe_client, client, auth_headers, stripe_status, expected_status
):
    """Client may read Stripe but a verified webhook remains the only writer."""
    intent_id = "pi_mock_123" if stripe_status == "missing" else "pi_sync_123"
    mock_inner = MagicMock()
    mock_client_cls.return_value.__enter__.return_value = mock_inner
    mock_inner.get.return_value = MagicMock(
        status_code=200,
        json=lambda: [
            {
                "id": "book-sync-1",
                "user_id": "cust_test_001",
                "stripe_payment_intent_id": intent_id,
                "advance_amount": 5.0,
                "status": "pending_payment",
                "payment_status": "unpaid",
            }
        ],
    )
    mock_get_stripe_client.return_value.v1.payment_intents.retrieve.return_value = MagicMock(
        id="pi_sync_123", status=stripe_status
    )

    if stripe_status == "missing":
        mock_get_stripe_client.return_value = None

    payload = {
        "booking_id": "book-sync-1",
        "payment_intent_id": intent_id,
    }
    response = client.post("/api/v1/france/carpool/confirm-payment", json=payload, headers=auth_headers)
    assert response.status_code == expected_status
    if expected_status != 200:
        mock_inner.patch.assert_not_called()
        mock_inner.post.assert_not_called()
        return
    data = response.json()
    assert data["success"] is False
    assert data["payment_status"] == "unpaid"
    assert data["advance_amount"] == 5.0
    mock_inner.patch.assert_not_called()
    mock_inner.post.assert_not_called()

@patch("backend.app.routers.france_carpool.httpx.Client")
@pytest.mark.parametrize(("upstream_status", "expected"), [(201, 202), (403, 503), (500, 503)])
def test_gdpr_deletion_is_a_review_request(mock_client_cls, client, auth_headers, upstream_status, expected):
    upstream = mock_client_cls.return_value.__enter__.return_value
    upstream.post.return_value = MagicMock(status_code=upstream_status)
    response = client.delete("/api/v1/france/users/gdpr/delete", headers=auth_headers)
    assert response.status_code == expected
    upstream.patch.assert_not_called()
    assert upstream.post.call_args.args[0].endswith("/privacy_requests")
    assert upstream.post.call_args.kwargs["json"]["status"] == "pending"
    if expected == 202:
        assert response.json()["status"] == "pending"

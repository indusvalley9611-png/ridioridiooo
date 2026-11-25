"""HTTP smoke test for the isolated backend preview started by CI.

This exercises the real Uvicorn process over HTTP rather than only FastAPI's
in-process TestClient.  It uses test JWTs and the CI PostgreSQL container; no
Supabase customer data or production credentials are involved.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta

import jwt

BASE_URL = os.environ.get("BACKEND_PREVIEW_URL", "http://127.0.0.1:8000").rstrip("/")
JWT_SECRET = os.environ.get("SUPABASE_JWT_SECRET", "ci-preview-secret")
JWT_ISSUER = "https://test.supabase.co/auth/v1"

INDIA_BOOKING = {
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
    "idempotency_key": "ci-http-preview-passenger-001",
}


def token(subject: str, *, admin: bool = False) -> str:
    now = datetime.now(UTC)
    claims = {
        "sub": subject,
        "aud": "authenticated",
        "iss": JWT_ISSUER,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=10)).timestamp()),
        "role": "authenticated",
        "phone": "+919876543210",
    }
    if admin:
        claims["app_metadata"] = {"role": "admin"}
    return jwt.encode(claims, JWT_SECRET, algorithm="HS256")


def request(method: str, path: str, payload: dict | None = None, bearer: str | None = None):
    headers = {"Accept": "application/json"}
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode("utf-8")
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    req = urllib.request.Request(f"{BASE_URL}{path}", data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8")
        return exc.code, json.loads(raw) if raw else {}
    except urllib.error.URLError:
        # The server may still be starting; the readiness loop retries this
        # transient connection failure before treating it as a test failure.
        return 503, {}


def expect(status: int, expected: int, description: str, body: dict) -> None:
    if status != expected:
        raise AssertionError(f"{description}: expected {expected}, got {status}: {body}")


def main() -> None:
    for _ in range(30):
        status, _ = request("GET", "/ready")
        if status == 200:
            break
        time.sleep(1)
    else:
        raise AssertionError("backend preview did not become ready")

    status, health = request("GET", "/health")
    expect(status, 200, "liveness", health)
    assert health["status"] == "healthy"

    status, body = request("POST", "/api/v1/rides", INDIA_BOOKING)
    expect(status, 401, "unauthenticated booking", body)

    passenger = token("ci-passenger-001")
    status, booking = request("POST", "/api/v1/rides", INDIA_BOOKING, passenger)
    expect(status, 201, "passenger booking", booking)
    booking_id = booking["id"]

    status, retry = request("POST", "/api/v1/rides", INDIA_BOOKING, passenger)
    if status not in (200, 201):
        raise AssertionError(f"idempotent retry: expected 200/201, got {status}: {retry}")
    assert retry["id"] == booking_id

    status, bookings = request("GET", "/api/v1/rides", bearer=passenger)
    expect(status, 200, "passenger booking list", bookings)
    assert bookings["total"] == 1

    cross_country = {
        **INDIA_BOOKING,
        "idempotency_key": "ci-http-preview-cross-country-001",
        "destination": {
            "name": "Paris",
            "address": "Paris, France",
            "latitude": 48.8566,
            "longitude": 2.3522,
        },
    }
    status, body = request("POST", "/api/v1/rides", cross_country, passenger)
    expect(status, 403, "cross-country destination", body)

    other_passenger = token("ci-passenger-002")
    status, body = request("GET", f"/api/v1/rides/{booking_id}", bearer=other_passenger)
    expect(status, 404, "booking ownership isolation", body)

    status, cancelled = request(
        "POST",
        f"/api/v1/rides/{booking_id}/cancel",
        {"reason": "CI preview smoke"},
        passenger,
    )
    expect(status, 200, "passenger cancellation", cancelled)
    assert cancelled["status"] == "cancelled"

    status, body = request(
        "POST",
        f"/api/v1/rides/{booking_id}/cancel",
        {"reason": "duplicate cancellation"},
        passenger,
    )
    expect(status, 400, "duplicate cancellation", body)

    status, body = request("GET", "/api/v1/admin/analytics", bearer=passenger)
    expect(status, 403, "non-admin admin access", body)

    admin = token("ci-admin-001", admin=True)
    status, analytics = request("GET", "/api/v1/admin/analytics", bearer=admin)
    expect(status, 200, "admin analytics", analytics)

    print(
        "Backend HTTP preview smoke: PASS "
        "(health/readiness, passenger auth, idempotency, ownership, cancellation, "
        "country geofence, admin authorization)"
    )


if __name__ == "__main__":
    main()


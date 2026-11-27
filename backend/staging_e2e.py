"""Explicit, staging-only release smoke using real Supabase-issued JWTs.

No public test endpoint, no SMS/email delivery, no payment, no real documents.
Requires an owner-approved isolated staging deployment and explicit opt-in.
All users and records are disposable and scoped to the generated run.
"""
import base64
import os
import secrets
import subprocess
import sys
import time
import uuid
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import text

from backend.app.config import settings
from backend.app.database import engine

PROJECT = "sgbcfaeibbnrujoreapp"
ORIGIN = f"https://{PROJECT}.supabase.co"
LOCAL_API = "http://127.0.0.1:8001"


class CheckFailed(RuntimeError):
    pass


def check(condition, label):
    if not condition:
        raise CheckFailed(label)


def main():
    check(settings.ENVIRONMENT == "staging", "staging only")
    check(settings.SUPABASE_URL.rstrip("/") == ORIGIN, "wrong project")
    check(settings.backend_db_schema == "nexora_backend", "wrong schema")
    check(settings.STAGING_SMS_DISABLED, "SMS must remain disabled")
    check(not settings.FRANCE_PAYMENTS_ENABLED and not settings.FRANCE_CONNECT_PAYOUTS_ENABLED,
          "payments must remain disabled")
    check(os.environ.get("NEXORA_STAGING_E2E") == "phase2-20261127", "explicit opt-in required")
    public_key = os.environ["SUPABASE_STAGING_TEST_PUBLIC_KEY"]
    service_key = settings.SUPABASE_SERVICE_ROLE_KEY.get_secret_value()
    check(public_key != service_key, "public key required")
    run = uuid.uuid4().hex[:12]
    users = {}
    tokens = {}
    documents = []
    driver_ride = str(uuid.uuid4())
    driver_profile = str(uuid.uuid4())
    marker = f"phase2-e2e-{run}"
    now = datetime.now(UTC)
    future = (now + timedelta(days=30)).date().isoformat()
    expiry = (now + timedelta(days=365)).date().isoformat()
    phone = "+919" + str(secrets.randbelow(10**9)).zfill(9)
    passenger_phone = "+918" + str(secrets.randbelow(10**9)).zfill(9)
    client = httpx.Client(timeout=20, follow_redirects=False)
    server = None
    cleanup_failed = False
    failed = None

    def request(method, url, label, *, token=None, admin=False, expected=(200,), **kwargs):
        headers = dict(kwargs.pop("headers", {}))
        if url.startswith(ORIGIN + "/"):
            headers["apikey"] = service_key if admin else public_key
            if admin:
                headers["Authorization"] = f"Bearer {service_key}"
        if token:
            headers["Authorization"] = f"Bearer {token}"
        response = client.request(method, url, headers=headers, **kwargs)
        check(response.status_code in expected, f"{label}: HTTP {response.status_code}")
        if response.content:
            try:
                return response.json()
            except ValueError:
                return None
        return None

    def rest(method, path, label, **kwargs):
        return request(method, ORIGIN + "/rest/v1/" + path, label, **kwargs)

    def api(method, path, label, **kwargs):
        return request(method, LOCAL_API + path, label, **kwargs)

    def account(role, confirmed_phone=None):
        email = f"{marker}-{role}@example.com"
        password = secrets.token_urlsafe(36) + "aA1!"
        payload = {
            "email": email, "password": password, "email_confirm": True,
            "user_metadata": {"full_name": f"Synthetic {role}", "role": "admin"},
        }
        if role == "admin":
            payload["app_metadata"] = {"role": "admin"}
        if confirmed_phone:
            payload.update(phone=confirmed_phone, phone_confirm=True)
        result = request("POST", ORIGIN + "/auth/v1/admin/users", f"create {role}",
                         admin=True, json=payload, expected=(200, 201))
        identity = result["id"]
        users[role] = str(uuid.UUID(identity))
        login = request("POST", ORIGIN + "/auth/v1/token?grant_type=password",
                        f"login {role}", json={"email": email, "password": password})
        check(login["user"]["id"] == identity, f"{role} identity mismatch")
        tokens[role] = login["access_token"]
        if confirmed_phone:
            check(bool(login["user"].get("phone_confirmed_at")), "fixture phone confirmation")
        print(f"STAGING_E2E PASS genuine Auth session: {role}", flush=True)

    def profile(role, contact=None):
        values = {"id": users[role], "country_code": "IN", "full_name": f"Synthetic {role}"}
        if contact:
            values["contact_phone"] = contact
        result = rest("POST", "profiles?on_conflict=id", f"profile {role}", token=tokens[role],
                      json=values, headers={"Prefer": "resolution=merge-duplicates,return=representation"},
                      expected=(200, 201))
        check(len(result) == 1 and result[0]["id"] == users[role], f"profile {role} persisted")

    try:
        # Official Auth admin fixture creation; no messages sent and no real identity
        # verification is claimed. Auth itself issues the tokens through password login.
        account("passenger")
        account("stranger")
        account("admin")
        account("driver", phone)
        profile("passenger", passenger_phone)
        profile("driver")
        server = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "backend.app.main:app",
             "--host", "127.0.0.1", "--port", "8001", "--no-access-log"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for _ in range(30):
            try:
                ready = api("GET", "/ready", "local readiness")
                if ready["status"] == "ready":
                    break
            except (httpx.RequestError, CheckFailed):
                pass
            time.sleep(1)
        else:
            raise CheckFailed("loopback API readiness")
        passenger = tokens["passenger"]
        stranger = tokens["stranger"]
        admin = tokens["admin"]
        driver = tokens["driver"]
        api("GET", "/api/v1/rides", "real passenger JWT", token=passenger)
        api("GET", "/api/v1/admin/analytics", "editable metadata cannot grant admin",
            token=passenger, expected=(403,))
        api("GET", "/api/v1/admin/analytics", "real admin JWT", token=admin)
        api("GET", "/api/v1/admin/kyc-drivers?status=pending", "admin service-key access",
            token=admin)
        print("STAGING_E2E PASS genuine JWT and admin/service-key boundaries", flush=True)

        booking = {
            "pickup": {"name": "Synthetic Bengaluru pickup", "address": marker,
                       "latitude": 12.9758, "longitude": 77.6045},
            "destination": {"name": "Synthetic Bengaluru destination", "address": marker,
                            "latitude": 12.9784, "longitude": 77.6408},
            "ride_category": "bike", "estimated_distance_km": 4.5,
            "estimated_duration_minutes": 15, "currency": "INR", "idempotency_key": marker,
        }
        created = api("POST", "/api/v1/rides", "backend booking", token=passenger,
                      json=booking, expected=(201,))
        bid = created["id"]
        retry = api("POST", "/api/v1/rides", "backend retry", token=passenger,
                    json=booking, expected=(200, 201))
        check(retry["id"] == bid, "backend idempotency")
        api("GET", f"/api/v1/rides/{bid}", "backend owner access", token=passenger)
        api("GET", f"/api/v1/rides/{bid}", "backend cross-owner denial", token=stranger, expected=(404,))
        cancelled = api("POST", f"/api/v1/rides/{bid}/cancel", "backend cancel",
                        token=passenger, json={"reason": marker})
        check(cancelled["status"] == "cancelled", "backend cancelled state")
        print("STAGING_E2E PASS backend booking, retry, ownership, cancellation", flush=True)

        ride = {"id": driver_ride, "driver_id": users["driver"], "origin_city": "Bengaluru",
                "origin_spot": marker, "destination_city": "Mysuru", "destination_spot": marker,
                "departure_date": future, "departure_time": "10:00", "country_code": "IN",
                "currency": "INR", "price_per_seat": 100, "total_seats": 1,
                "available_seats": 1, "distance_km": 145, "duration_min": 180,
                "notes": "SYNTHETIC STAGING TEST - NOT A REAL TRIP"}
        rest("POST", "rides", "unapproved driver cannot publish", token=driver, json=ride,
             expected=(400, 401, 403))
        # All five objects are a generated 1x1 PNG, not actual identity documents.
        png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmT8AAAAASUVORK5CYII=")
        paths = {}
        for kind in ("license", "aadhaar", "selfie", "rc", "insurance"):
            path = f"{users['driver']}/{kind}_{marker}.png"
            documents.append(path)
            request("POST", ORIGIN + "/storage/v1/object/driver-documents/" + path,
                    f"upload synthetic {kind}", token=driver, content=png,
                    headers={"Content-Type": "image/png"}, expected=(200, 201))
            paths[kind] = path
        details = {
            "declarationsConfirmed": True, "termsVersionAccepted": "synthetic-test-only",
            "drivingLicenseExpiry": expiry, "identityDocPath": paths["aadhaar"],
            "selfieDocPath": paths["selfie"],
            "vehicle": {"rcDocPath": paths["rc"], "insuranceDocPath": paths["insurance"],
                        "insuranceValidUntil": expiry},
        }
        kyc = {"id": driver_profile, "user_id": users["driver"], "country_code": "IN",
               "license_number": f"TEST-{run}", "license_doc_url": paths["license"],
               "verification_status": "pending", "kyc_details": details}
        rest("POST", "driver_profiles", "forged approval", token=driver,
             json={**kyc, "verification_status": "verified"}, expected=(400, 401, 403))
        rows = rest("POST", "driver_profiles", "submit KYC", token=driver, json=kyc,
                    headers={"Prefer": "return=representation"}, expected=(201,))
        check(rows[0]["verification_status"] == "pending", "pending KYC")
        api("POST", f"/api/v1/admin/kyc-approve/{driver_profile}",
            "non-admin approval denied", token=passenger, expected=(403,))
        approved = api("POST", f"/api/v1/admin/kyc-approve/{driver_profile}", "admin approval", token=admin)
        check(approved["driver"]["verification_status"] == "verified", "approved KYC state")
        print("STAGING_E2E PASS pending KYC, document access, admin approval", flush=True)
        rest("POST", "rides", "verified driver publishes", token=driver, json=ride, expected=(201,))
        results = rest("GET", f"rides?id=eq.{driver_ride}&country_code=eq.IN",
                       "passenger search", token=passenger)
        check(len(results) == 1 and results[0]["available_seats"] == 1, "published ride visibility")
        args = {"p_ride_id": driver_ride, "p_seats": 1, "p_passenger_name": "Synthetic passenger",
                "p_passenger_phone": passenger_phone, "p_idempotency_key": marker}
        booked = rest("POST", "rpc/book_india_community_seats", "carpool book", token=passenger, json=args)
        booked = booked[0] if isinstance(booked, list) else booked
        replay = rest("POST", "rpc/book_india_community_seats", "carpool retry", token=passenger, json=args)
        replay = replay[0] if isinstance(replay, list) else replay
        check(booked["id"] == replay["id"] and booked["platform_fee"] == 0, "carpool idempotency/zero fee")
        private = rest("GET", f"carpool_bookings?id=eq.{booked['id']}", "other user privacy", token=stranger)
        check(private == [], "booking isolation")
        rest("POST", "rpc/cancel_india_community_booking", "carpool cancel", token=passenger,
             json={"p_booking_id": booked["id"]})
        rides = rest("GET", f"rides?id=eq.{driver_ride}", "restored seat", token=driver)
        check(rides[0]["available_seats"] == 1, "seat restored")
        print("STAGING_E2E PASS driver publishing, search, zero-fee booking, retry, cancellation", flush=True)
    except CheckFailed as exc:
        failed = str(exc)
    except Exception as exc:
        failed = type(exc).__name__
    finally:
        if server:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
        # Cleanup is confined to exact, generated fixture IDs and paths.
        if documents:
            try:
                request("DELETE", ORIGIN + "/storage/v1/object/driver-documents", "fixture storage cleanup",
                        admin=True, json={"prefixes": documents})
            except Exception:
                cleanup_failed = True
        for token in tokens.values():
            try:
                request("POST", ORIGIN + "/auth/v1/logout?scope=global", "fixture session revoke",
                        token=token, expected=(200, 204))
            except Exception:
                cleanup_failed = True
        try:
            with engine.begin() as connection:
                for identity in users.values():
                    connection.execute(text("DELETE FROM nexora_backend.bookings WHERE customer_id=:uid"),
                                       {"uid": identity})
                    connection.execute(text("DELETE FROM nexora_backend.admin_audit_log WHERE admin_id=:uid"),
                                       {"uid": identity})
        except Exception:
            cleanup_failed = True
        for identity in users.values():
            try:
                request("DELETE", ORIGIN + "/auth/v1/admin/users/" + identity, "fixture account cleanup",
                        admin=True, expected=(200, 204))
            except Exception:
                cleanup_failed = True
        client.close()
        if cleanup_failed:
            print("STAGING_E2E FAIL fixture cleanup; inspect synthetic account prefix " + marker, flush=True)
        else:
            print("STAGING_E2E PASS fixture cleanup " + marker, flush=True)
    if failed:
        print("STAGING_E2E FAIL " + failed, flush=True)
    check(not failed and not cleanup_failed, "staging end-to-end smoke failed")
    print("STAGING_E2E PASS all authenticated backend and Supabase checks", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit(1)

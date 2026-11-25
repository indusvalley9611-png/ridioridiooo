"""Tests for Supabase JWT verification, algorithm confusion defense, and /auth/me."""

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.app.auth import require_hosted_verified_email
from backend.tests.conftest import create_test_token


def test_missing_auth_header(client: TestClient):
    """Endpoints require Authorization header."""
    res = client.get("/api/v1/auth/me")
    assert res.status_code == 401
    assert "Authorization header required" in res.json()["detail"]


def test_malformed_auth_header(client: TestClient):
    """Authorization header without 'Bearer ' prefix is rejected."""
    res = client.get("/api/v1/auth/me", headers={"Authorization": "Basic 123456"})
    assert res.status_code == 401
    assert "Bearer" in res.json()["detail"]


def test_valid_hs256_token(client: TestClient):
    """Valid HS256 token authenticated successfully."""
    token = create_test_token(sub="user_hs256", phone="+919876543210")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    data = res.json()
    assert data["id"] == "user_hs256"
    assert data["phone"] == "+919876543210"
    assert data["is_admin"] is False


def test_valid_rs256_token(client: TestClient):
    """Valid RS256 token authenticated successfully via JWKS mock."""
    token = create_test_token(sub="user_rs256", alg="RS256", phone="+919111222333")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 200
    data = res.json()
    assert data["id"] == "user_rs256"
    assert data["phone"] == "+919111222333"


def test_expired_token(client: TestClient):
    """Expired token is rejected with 401."""
    token = create_test_token(exp_offset=-10)
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401
    assert "expired" in res.json()["detail"].lower()


def test_bad_signature(client: TestClient):
    """Token with invalid signature is rejected with 401."""
    token = create_test_token(secret="wrong-signature-key-that-does-not-match")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401
    assert "signature" in res.json()["detail"].lower()


def test_wrong_audience(client: TestClient):
    """Token with invalid audience is rejected with 401."""
    token = create_test_token(aud="not-authenticated")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401
    assert "audience" in res.json()["detail"].lower()


def test_wrong_issuer(client: TestClient):
    """Token with invalid issuer is rejected with 401."""
    token = create_test_token(iss="https://malicious.issuer.com/auth/v1")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401
    assert "issuer" in res.json()["detail"].lower()


def test_algorithm_none_rejected(client: TestClient):
    """Algorithm confusion defense: alg='none' is rejected."""
    token = create_test_token(alg="none")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401
    assert "none" in res.json()["detail"].lower()


def test_anonymous_user_rejected(client: TestClient):
    """Anonymous accounts (is_anonymous=true) are rejected."""
    token = create_test_token(is_anonymous=True)
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401
    assert "anonymous" in res.json()["detail"].lower()


def test_unauthenticated_role_rejected(client: TestClient):
    """Tokens with role != 'authenticated' are rejected."""
    token = create_test_token(role="anon")
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401
    assert "role" in res.json()["detail"].lower()


def test_x_customer_id_ignored(client: TestClient):
    """Header X-Customer-Id is completely ignored; identity comes strictly from JWT sub."""
    token = create_test_token(sub="real_sub_user")
    res = client.get(
        "/api/v1/auth/me",
        headers={
            "Authorization": f"Bearer {token}",
            "X-Customer-Id": "spoofed_target_user",
        },
    )
    assert res.status_code == 200
    assert res.json()["id"] == "real_sub_user"


def test_admin_role_enforcement(client: TestClient, auth_headers, admin_headers):
    """Non-admin user receives 403 on admin routes; admin user with app_metadata receives 200."""
    # Non-admin
    res_forbidden = client.get("/api/v1/admin/analytics", headers=auth_headers)
    assert res_forbidden.status_code == 403
    assert "Administrative privileges required" in res_forbidden.json()["detail"]

    # Admin
    res_ok = client.get("/api/v1/admin/analytics", headers=admin_headers)
    assert res_ok.status_code == 200


def test_hosted_email_only_identity(monkeypatch):
    """An email-only account must work without a confirmed phone."""
    identity = {"id": "driver", "email": "driver@example.invalid", "email_confirmed_at": "2026-11-25T00:00:00Z"}
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: httpx.Response(200, json=identity, request=httpx.Request("GET", "https://test.supabase.co/auth/v1/user")))
    assert require_hosted_verified_email("test-token", "driver") == identity


@pytest.mark.parametrize("identity", [
    {"id": "driver", "phone": "+919876543210", "phone_confirmed_at": "2026-11-25T00:00:00Z"},
    {"id": "driver", "email": "driver@example.invalid", "user_metadata": {"email_confirmed_at": "fake"}},
    {"id": "different", "email": "driver@example.invalid", "email_confirmed_at": "2026-11-25T00:00:00Z"},
])
def test_hosted_rejects_phone_only_or_unverified_identity(monkeypatch, identity):
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: httpx.Response(200, json=identity, request=httpx.Request("GET", "https://test.supabase.co/auth/v1/user")))
    with pytest.raises(HTTPException) as exc:
        require_hosted_verified_email("test-token", "driver")
    assert exc.value.status_code == 403

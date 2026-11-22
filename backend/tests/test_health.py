"""Tests for health and readiness probes, and global error handling."""

from unittest.mock import patch

from fastapi.testclient import TestClient


def test_health_liveness_probe(client: TestClient):
    """GET /health returns healthy status."""
    res = client.get("/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "healthy"
    assert "version" in data


def test_ready_readiness_probe_success(client: TestClient):
    """GET /ready returns ready status when database is reachable."""
    res = client.get("/ready")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ready"
    assert data["database"] == "connected"


def test_ready_readiness_probe_db_failure(client: TestClient):
    """GET /ready returns 503 when database connectivity fails."""
    with patch(
        "sqlalchemy.orm.Session.execute", side_effect=Exception("Database connection timeout")
    ):
        res = client.get("/ready")
        assert res.status_code == 503
        data = res.json()
        assert "Database connection unavailable" in data["detail"]


def test_security_headers_present(client: TestClient):
    """Response headers contain standard security headers."""
    res = client.get("/health")
    assert res.headers.get("X-Content-Type-Options") == "nosniff"
    assert res.headers.get("X-Frame-Options") == "DENY"
    assert res.headers.get("X-XSS-Protection") == "1; mode=block"
    assert "X-Request-ID" in res.headers

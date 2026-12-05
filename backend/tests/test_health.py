"""Tests for health and readiness probes, and global error handling."""

from unittest.mock import MagicMock, PropertyMock, patch

from fastapi.testclient import TestClient


def test_root_hosting_probe(client: TestClient):
    """Root GET and HEAD probes return 200 for hosting uptime checks."""
    get_response = client.get("/")
    head_response = client.head("/")
    assert get_response.status_code == 200
    assert get_response.json()["status"] == "ok"
    assert head_response.status_code == 200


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


def test_private_backend_readiness_missing_tables(client: TestClient):
    from backend.app.config import Settings

    missing = MagicMock()
    missing.scalar_one.return_value = False
    with (
        patch.object(Settings, "backend_db_schema", new_callable=PropertyMock,
                     return_value="nexora_backend"),
        patch("sqlalchemy.orm.Session.execute", side_effect=[MagicMock(), missing]),
    ):
        assert client.get("/ready").status_code == 503


def test_private_backend_readiness_checks_revision(client: TestClient):
    from backend.app.config import Settings

    present = MagicMock()
    present.scalar_one.return_value = True
    revision = MagicMock()
    revision.scalars.return_value.all.return_value = ["old-revision"]
    with (
        patch.object(Settings, "backend_db_schema", new_callable=PropertyMock,
                     return_value="nexora_backend"),
        patch("sqlalchemy.orm.Session.execute", side_effect=[MagicMock(), present, revision]),
    ):
        assert client.get("/ready").status_code == 503

    revision.scalars.return_value.all.return_value = ["b91f18cc8de2"]
    with (
        patch.object(Settings, "backend_db_schema", new_callable=PropertyMock,
                     return_value="nexora_backend"),
        patch("sqlalchemy.orm.Session.execute", side_effect=[MagicMock(), present, revision]),
    ):
        assert client.get("/ready").status_code == 200


def test_server_request_id_does_not_reflect_caller_data(client: TestClient):
    import uuid

    supplied = "synthetic-caller-identifier"
    first = client.get("/health", headers={"X-Request-ID": supplied})
    second = client.get("/health", headers={"X-Request-ID": supplied})
    assert first.status_code == second.status_code == 200
    assert first.headers["X-Request-ID"] != supplied
    assert first.headers["X-Request-ID"] != second.headers["X-Request-ID"]
    assert uuid.UUID(hex=first.headers["X-Request-ID"]).hex == first.headers["X-Request-ID"]


def test_api_responses_do_not_allow_caching(client: TestClient):
    assert client.get("/health").headers["Cache-Control"] == "no-store"
    denied = client.get("/api/v1/rides")
    assert denied.status_code == 401
    assert denied.headers["Cache-Control"] == "no-store"

"""Tests for configuration parsing and strict staging/production startup validation."""

import pytest
from pydantic import SecretStr, ValidationError

from backend.app.config import Settings


def test_valid_development_settings():
    """Development environment permits SQLite and local URLs."""
    s = Settings(
        ENVIRONMENT="development",
        DATABASE_URL="sqlite:///./dev.db",
        SUPABASE_URL="http://localhost:54321",
    )
    assert s.ENVIRONMENT == "development"
    assert s.is_development is True
    assert s.is_production is False


def test_cors_origins_parsing():
    """CORS origins parse cleanly from list, comma-separated string, and JSON."""
    s1 = Settings(CORS_ORIGINS=["https://app.nexora.com", "https://admin.nexora.com"])
    assert s1.CORS_ORIGINS == ["https://app.nexora.com", "https://admin.nexora.com"]

    s2 = Settings(CORS_ORIGINS="https://app.nexora.com, https://admin.nexora.com")
    assert s2.CORS_ORIGINS == ["https://app.nexora.com", "https://admin.nexora.com"]

    s3 = Settings(CORS_ORIGINS='["https://app.nexora.com", "https://admin.nexora.com"]')
    assert s3.CORS_ORIGINS == ["https://app.nexora.com", "https://admin.nexora.com"]


def test_allowed_hosts_parsing():
    """Allowed hosts parse cleanly from comma-separated string."""
    s = Settings(ALLOWED_HOSTS="api.nexora.com, nexora.com")
    assert s.ALLOWED_HOSTS == ["api.nexora.com", "nexora.com"]


def test_production_rejects_debug_true():
    """Production rejects DEBUG=true."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=True,
            DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
            SUPABASE_URL="https://test.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
            CORS_ORIGINS=["https://app.nexora.com"],
            ALLOWED_HOSTS=["api.nexora.com"],
            TWILIO_ACCOUNT_SID=SecretStr("AC1234567890"),
            TWILIO_AUTH_TOKEN=SecretStr("authtoken12345"),
            TWILIO_PHONE_NUMBER="+15551234567",
        )
    assert "DEBUG must be False in staging/production" in str(exc.value)


def test_production_rejects_sqlite():
    """Production rejects SQLite DATABASE_URL."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            DATABASE_URL="sqlite:///./prod.db",
            SUPABASE_URL="https://test.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
            CORS_ORIGINS=["https://app.nexora.com"],
            ALLOWED_HOSTS=["api.nexora.com"],
            TWILIO_ACCOUNT_SID=SecretStr("AC1234567890"),
            TWILIO_AUTH_TOKEN=SecretStr("authtoken12345"),
            TWILIO_PHONE_NUMBER="+15551234567",
        )
    assert "DATABASE_URL cannot be SQLite" in str(exc.value)


def test_production_rejects_non_https_supabase():
    """Production rejects non-https SUPABASE_URL."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
            SUPABASE_URL="http://insecure.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
            CORS_ORIGINS=["https://app.nexora.com"],
            ALLOWED_HOSTS=["api.nexora.com"],
            TWILIO_ACCOUNT_SID=SecretStr("AC1234567890"),
            TWILIO_AUTH_TOKEN=SecretStr("authtoken12345"),
            TWILIO_PHONE_NUMBER="+15551234567",
        )
    assert "SUPABASE_URL must use https://" in str(exc.value)


def test_production_rejects_missing_service_role_key():
    """Production rejects missing SUPABASE_SERVICE_ROLE_KEY."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
            SUPABASE_URL="https://test.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=None,
            CORS_ORIGINS=["https://app.nexora.com"],
            ALLOWED_HOSTS=["api.nexora.com"],
            TWILIO_ACCOUNT_SID=SecretStr("AC1234567890"),
            TWILIO_AUTH_TOKEN=SecretStr("authtoken12345"),
            TWILIO_PHONE_NUMBER="+15551234567",
        )
    assert "SUPABASE_SERVICE_ROLE_KEY must be provided" in str(exc.value)


def test_production_rejects_wildcard_cors():
    """Production rejects wildcard '*' in CORS_ORIGINS."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
            SUPABASE_URL="https://test.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
            CORS_ORIGINS=["*"],
            ALLOWED_HOSTS=["api.nexora.com"],
            TWILIO_ACCOUNT_SID=SecretStr("AC1234567890"),
            TWILIO_AUTH_TOKEN=SecretStr("authtoken12345"),
            TWILIO_PHONE_NUMBER="+15551234567",
        )
    assert "CORS_ORIGINS must be non-empty and cannot contain wildcards" in str(exc.value)


def test_production_rejects_wildcard_allowed_hosts():
    """Production rejects wildcard '*' in ALLOWED_HOSTS."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
            SUPABASE_URL="https://test.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
            CORS_ORIGINS=["https://app.nexora.com"],
            ALLOWED_HOSTS=["*"],
            TWILIO_ACCOUNT_SID=SecretStr("AC1234567890"),
            TWILIO_AUTH_TOKEN=SecretStr("authtoken12345"),
            TWILIO_PHONE_NUMBER="+15551234567",
        )
    assert "ALLOWED_HOSTS must not contain wildcard '*'" in str(exc.value)


def test_production_rejects_missing_twilio():
    """Production rejects missing Twilio configuration."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
            SUPABASE_URL="https://test.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
            CORS_ORIGINS=["https://app.nexora.com"],
            ALLOWED_HOSTS=["api.nexora.com"],
            TWILIO_ACCOUNT_SID=None,
            TWILIO_AUTH_TOKEN=None,
            TWILIO_PHONE_NUMBER=None,
            TWILIO_SMS_ENABLED=True,
        )
    assert "Twilio configuration" in str(exc.value)


def production_settings(**overrides):
    """Build a synthetic but correctly scoped production configuration."""
    values = {
        "ENVIRONMENT": "production",
        "DEBUG": False,
        "DATABASE_URL": (
            "postgresql://postgres.lfwxqepehebkzsnrdfkw:synthetic"
            "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
        ),
        "SUPABASE_URL": "https://lfwxqepehebkzsnrdfkw.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": SecretStr("synthetic-production-test-only"),
        "CORS_ORIGINS": ["https://ridioridiooo.vercel.app"],
        "ALLOWED_HOSTS": ["ridioridiooo.onrender.com"],
        "TWILIO_ACCOUNT_SID": SecretStr("AC1234567890"),
        "TWILIO_AUTH_TOKEN": SecretStr("synthetic-twilio-test-only"),
        "TWILIO_PHONE_NUMBER": "+15551234567",
        "TWILIO_SMS_ENABLED": True,
        "FRANCE_PAYMENTS_ENABLED": False,
        "FRANCE_CONNECT_PAYOUTS_ENABLED": False,
    }
    values.update(overrides)
    return Settings(**values)


def test_production_allows_missing_twilio_when_sms_is_disabled():
    """Production can start without SMS credentials only when SMS stays explicitly off."""
    s = production_settings(
        TWILIO_SMS_ENABLED=False,
        TWILIO_ACCOUNT_SID=None,
        TWILIO_AUTH_TOKEN=None,
        TWILIO_PHONE_NUMBER=None,
    )
    assert s.TWILIO_SMS_ENABLED is False


def test_production_valid_configuration():
    """Production accepts only the intended Supabase project and TLS connection."""
    s = production_settings()
    assert s.is_production is True
    assert s.is_development is False
    assert s.DATABASE_URL.startswith("postgresql+psycopg2://")
    assert s.backend_db_schema == "nexora_backend"


def test_production_rejects_staging_database_url():
    """Production cannot accidentally connect to the isolated staging database."""
    staging_url = (
        "postgresql://postgres.sgbcfaeibbnrujoreapp:synthetic"
        "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
    )
    with pytest.raises(ValidationError) as exc:
        production_settings(DATABASE_URL=staging_url)
    assert "Production requires the production PostgreSQL session connection with TLS" in str(exc.value)


def test_production_rejects_staging_supabase_project():
    """Production Auth/PostgREST and SQLAlchemy must point at the same project."""
    with pytest.raises(ValidationError) as exc:
        production_settings(SUPABASE_URL="https://sgbcfaeibbnrujoreapp.supabase.co")
    assert "Production requires the production Supabase URL" in str(exc.value)


def test_production_rejects_database_without_tls():
    """Production PostgreSQL connection must require TLS."""
    url = (
        "postgresql://postgres.lfwxqepehebkzsnrdfkw:synthetic"
        "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    )
    with pytest.raises(ValidationError) as exc:
        production_settings(DATABASE_URL=url)
    assert "Production requires the production PostgreSQL session connection with TLS" in str(exc.value)

def staging_settings(**overrides):
    values = {
        "ENVIRONMENT": "staging",
        "DEBUG": False,
        "DATABASE_URL": (
            "postgresql://postgres.sgbcfaeibbnrujoreapp:synthetic"
            "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
        ),
        "SUPABASE_URL": "https://sgbcfaeibbnrujoreapp.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": SecretStr("synthetic-test-only"),
        "CORS_ORIGINS": ["https://staging.example.invalid"],
        "ALLOWED_HOSTS": ["nexora-ride-staging-api.onrender.com"],
        "STAGING_SMS_DISABLED": True,
        "FRANCE_PAYMENTS_ENABLED": False,
        "FRANCE_CONNECT_PAYOUTS_ENABLED": False,
        "TWILIO_ACCOUNT_SID": None,
        "TWILIO_AUTH_TOKEN": None,
        "TWILIO_PHONE_NUMBER": None,
    }
    values.update(overrides)
    return Settings(**values)


def test_staging_accepts_explicit_no_sms_mode():
    assert staging_settings().STAGING_SMS_DISABLED


def test_staging_supabase_uri_uses_installed_driver():
    from sqlalchemy import create_engine

    settings = staging_settings()
    assert settings.DATABASE_URL.startswith("postgresql+psycopg2://")
    engine = create_engine(settings.DATABASE_URL)
    try:
        assert engine.dialect.driver == "psycopg2"
        assert engine.url.password == "synthetic"
        assert engine.url.query["sslmode"] == "require"
    finally:
        engine.dispose()


@pytest.mark.parametrize("overrides", [
    {"SUPABASE_URL": "https://lfwxqepehebkzsnrdfkw.supabase.co"},
    {"DATABASE_URL": "postgresql://postgres.lfwxqepehebkzsnrdfkw:synthetic"
        "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"},
    {"DATABASE_URL": "postgresql://postgres.sgbcfaeibbnrujoreapp:synthetic"
        "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"},
    {"DATABASE_URL": "postgresql+psycopg://postgres.sgbcfaeibbnrujoreapp:synthetic"
        "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"},
    {"DATABASE_URL": "postgresql://postgres.sgbcfaeibbnrujoreapp:synthetic"
        "@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require&host=other.invalid"},
    {"STAGING_SMS_DISABLED": False},
    {"FRANCE_PAYMENTS_ENABLED": True},
    {"FRANCE_CONNECT_PAYOUTS_ENABLED": True},
    {"SUPABASE_SERVICE_ROLE_KEY": None},
    {"ENVIRONMENT": "production"},
])
def test_staging_rejects_unsafe_configuration(overrides):
    with pytest.raises(ValidationError) as exc:
        staging_settings(**overrides)
    assert "synthetic" not in str(exc.value)


def test_staging_disabled_sms_never_initializes_client(monkeypatch):
    from backend.app.services import twilio_service as module

    monkeypatch.setattr(module, "settings", staging_settings(
        TWILIO_ACCOUNT_SID=SecretStr("synthetic"),
        TWILIO_AUTH_TOKEN=SecretStr("synthetic"),
        TWILIO_PHONE_NUMBER="+15551234567",
    ))

    def reject_client(*args, **kwargs):
        pytest.fail("SMS-disabled staging must never initialize Twilio")

    monkeypatch.setattr(module, "Client", reject_client)
    service = module.TwilioService()
    assert not service.is_configured
    assert not service.send_emergency_sos("+15551234567", "Synthetic", 0, 0)["success"]
    assert not service.send_booking_pass_sms(
        "+15551234567", "TEST", "A", "B", "0000"
    )["success"]

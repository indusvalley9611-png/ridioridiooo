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
    """Only explicitly enabled SMS requires Twilio configuration."""
    with pytest.raises(ValidationError) as exc:
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
            SUPABASE_URL="https://test.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
            CORS_ORIGINS=["https://app.nexora.com"],
            ALLOWED_HOSTS=["api.nexora.com"],
            TWILIO_SMS_ENABLED=True,
            TWILIO_ACCOUNT_SID=None,
            TWILIO_AUTH_TOKEN=None,
            TWILIO_PHONE_NUMBER=None,
        )
    assert "Twilio configuration" in str(exc.value)


def test_production_valid_configuration():
    """Production succeeds with full secure configuration."""
    s = Settings(
        ENVIRONMENT="production",
        DEBUG=False,
        DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
        SUPABASE_URL="https://live.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
        CORS_ORIGINS=["https://app.nexora.com"],
        ALLOWED_HOSTS=["api.nexora.com"],
        TWILIO_ACCOUNT_SID=SecretStr("AC1234567890"),
        TWILIO_AUTH_TOKEN=SecretStr("authtoken12345"),
        TWILIO_PHONE_NUMBER="+15551234567",
        FRANCE_PAYMENTS_ENABLED=False,
        FRANCE_CONNECT_PAYOUTS_ENABLED=False,
    )
    assert s.is_production is True
    assert s.is_development is False
    assert s.TWILIO_SMS_ENABLED is False


def test_production_email_only_without_twilio():
    """India email-only launch needs no Twilio credentials."""
    s = Settings(
        ENVIRONMENT="production",
        DEBUG=False,
        DATABASE_URL="postgresql://user:pass@db.nexora.com:5432/prod",
        SUPABASE_URL="https://live.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY=SecretStr("service-role-key-12345"),
        CORS_ORIGINS=["https://app.nexora.com"],
        ALLOWED_HOSTS=["api.nexora.com"],
        TWILIO_SMS_ENABLED=False,
        TWILIO_ACCOUNT_SID=None,
        TWILIO_AUTH_TOKEN=None,
        TWILIO_PHONE_NUMBER=None,
    )
    assert s.is_production and not s.TWILIO_SMS_ENABLED

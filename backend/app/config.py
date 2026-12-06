"""NEXORA RIDE - Production Backend Configuration."""

import json
import os

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url


class Settings(BaseSettings):
    APP_NAME: str = "NEXORA RIDE Backend"
    APP_VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"  # development, test, staging, production
    DEBUG: bool = False

    # Database connection
    DATABASE_URL: str = "sqlite:///./nexora_ride.db"

    # CORS & Host security
    CORS_ORIGINS: list[str] = [
        "http://localhost:8081",
        "http://localhost:19006",
        "http://127.0.0.1:8081",
        "http://localhost:3000",
        "http://10.0.2.2:8000",
        "https://ridioridiooo.vercel.app",
        "https://nexora.app",
        "https://nexoraride.com",
    ]
    ALLOWED_HOSTS: list[str] = ["*"]

    # Supabase authentication & authorization
    SUPABASE_URL: str = "http://localhost:54321"
    SUPABASE_JWT_SECRET: SecretStr | None = None
    SUPABASE_SERVICE_ROLE_KEY: SecretStr | None = None

    # Twilio Official Integration
    TWILIO_ACCOUNT_SID: SecretStr | None = None
    TWILIO_AUTH_TOKEN: SecretStr | None = None
    TWILIO_PHONE_NUMBER: str | None = None
    # Explicit free-tier staging mode; never substitutes for authentication.
    STAGING_SMS_DISABLED: bool = False
    # SMS delivery is an optional capability; leave off until a staffed provider is configured.
    TWILIO_SMS_ENABLED: bool = False
    # Test-only switch exercises the exact private schema path on disposable PostgreSQL.
    TEST_PRIVATE_DB_SCHEMA: bool = False

    # Maximum request body size in bytes (1MB default)
    MAX_REQUEST_BODY_BYTES: int = 1_048_576

    # Active bookings cap per user
    MAX_ACTIVE_BOOKINGS_PER_USER: int = 3

    # France Market Carpool & Payment Config
    FR_MAX_EUR_PER_KM: float = 0.20
    FR_TAXI_ENABLED: bool = False
    # France payment and payout rules require legal, financial and Stripe-account review.
    # They remain disabled unless explicitly enabled in a non-production test environment.
    FRANCE_PAYMENTS_ENABLED: bool = False
    FRANCE_CONNECT_PAYOUTS_ENABLED: bool = False
    STRIPE_SECRET_KEY: SecretStr | None = None
    STRIPE_WEBHOOK_SECRET: SecretStr | None = None
    STRIPE_PUBLISHABLE_KEY: str | None = None

    model_config = SettingsConfigDict(
        env_file=(
            os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"),
            ".env",
        ),
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def normalize_database_driver(cls, value):
        # SQLAlchemy 2.1 defaults plain PostgreSQL URLs to psycopg (v3).
        # The application installs and tests psycopg2; keep the supplied URI
        # otherwise unchanged, including its encoded password and TLS options.
        if isinstance(value, str) and value.startswith("postgresql://"):
            return "postgresql+psycopg2://" + value[len("postgresql://"):]
        return value

    @field_validator("ENVIRONMENT")
    @classmethod
    def validate_environment(cls, v: str) -> str:
        allowed = {"development", "test", "staging", "production"}
        v_clean = v.strip().lower()
        if v_clean not in allowed:
            raise ValueError(f"ENVIRONMENT must be one of {allowed}, got '{v}'")
        return v_clean

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, v):
        if isinstance(v, list):
            return [origin.strip() for origin in v if origin.strip()]
        if isinstance(v, str):
            v = v.strip()
            if not v:
                return []
            if v.startswith("[") and v.endswith("]"):
                try:
                    parsed = json.loads(v)
                    if isinstance(parsed, list):
                        return [str(o).strip() for o in parsed if str(o).strip()]
                except Exception:
                    pass
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @field_validator("ALLOWED_HOSTS", mode="before")
    @classmethod
    def parse_allowed_hosts(cls, v):
        if isinstance(v, list):
            return [h.strip() for h in v if h.strip()]
        if isinstance(v, str):
            v = v.strip()
            if not v:
                return []
            if v.startswith("[") and v.endswith("]"):
                try:
                    parsed = json.loads(v)
                    if isinstance(parsed, list):
                        return [str(h).strip() for h in parsed if str(h).strip()]
                except Exception:
                    pass
            return [h.strip() for h in v.split(",") if h.strip()]
        return v

    def validate_production_config(self) -> None:
        """Enforces fail-safe invariants in staging and production environments."""
        if self.ENVIRONMENT in {"staging", "production"}:
            errors: list[str] = []

            if self.DEBUG:
                errors.append("DEBUG must be False in staging/production.")

            if self.DATABASE_URL.lower().startswith("sqlite"):
                errors.append(
                    "DATABASE_URL cannot be SQLite in staging/production. PostgreSQL is required."
                )

            if not self.SUPABASE_URL.lower().startswith("https://"):
                errors.append("SUPABASE_URL must use https:// in staging/production.")

            if (
                not self.SUPABASE_SERVICE_ROLE_KEY
                or not self.SUPABASE_SERVICE_ROLE_KEY.get_secret_value().strip()
            ):
                errors.append("SUPABASE_SERVICE_ROLE_KEY must be provided in staging/production.")

            if not self.CORS_ORIGINS or any("*" in o for o in self.CORS_ORIGINS):
                errors.append(
                    "CORS_ORIGINS must be non-empty and cannot contain wildcards '*' in staging/production."
                )

            if not self.ALLOWED_HOSTS or any("*" in h for h in self.ALLOWED_HOSTS):
                errors.append("ALLOWED_HOSTS must not contain wildcard '*' in staging/production.")

            if self.ENVIRONMENT == "staging":
                staging_ref = "sgbcfaeibbnrujoreapp"
                if self.SUPABASE_URL.rstrip("/") != f"https://{staging_ref}.supabase.co":
                    errors.append("Staging requires the isolated staging Supabase URL.")
                try:
                    db_url = make_url(self.DATABASE_URL)
                    direct = (
                        db_url.host == f"db.{staging_ref}.supabase.co"
                        and db_url.username == "postgres"
                    )
                    pooler = (
                        db_url.host == "aws-0-ap-south-1.pooler.supabase.com"
                        and db_url.username == f"postgres.{staging_ref}"
                    )
                    valid_db = (
                        db_url.drivername == "postgresql+psycopg2"
                        and set(db_url.query) == {"sslmode"}
                        and (direct or pooler)
                        and db_url.port == 5432
                        and db_url.database == "postgres"
                        and bool(db_url.password)
                        and db_url.query.get("sslmode") in {"require", "verify-ca", "verify-full"}
                    )
                except Exception:
                    valid_db = False
                if not valid_db:
                    errors.append("Staging requires the staging PostgreSQL session connection with TLS.")

            if self.ENVIRONMENT == "production":
                production_ref = "lfwxqepehebkzsnrdfkw"
                if self.SUPABASE_URL.rstrip("/") != f"https://{production_ref}.supabase.co":
                    errors.append("Production requires the production Supabase URL.")
                try:
                    db_url = make_url(self.DATABASE_URL)
                    direct = (
                        db_url.host == f"db.{production_ref}.supabase.co"
                        and db_url.username == "postgres"
                    )
                    pooler = (
                        db_url.host in {
                            "aws-0-ap-south-1.pooler.supabase.com",
                            "aws-1-ap-south-1.pooler.supabase.com",
                        }
                        and db_url.username == f"postgres.{production_ref}"
                    )
                    valid_db = (
                        db_url.drivername == "postgresql+psycopg2"
                        and set(db_url.query) == {"sslmode"}
                        and (direct or pooler)
                        and db_url.port == 5432
                        and db_url.database == "postgres"
                        and bool(db_url.password)
                        and db_url.query.get("sslmode") in {"require", "verify-ca", "verify-full"}
                    )
                except Exception:
                    valid_db = False
                if not valid_db:
                    errors.append("Production requires the production PostgreSQL session connection with TLS.")

            if self.ENVIRONMENT == "production" and self.STAGING_SMS_DISABLED:
                errors.append("STAGING_SMS_DISABLED is not permitted in production.")

            has_twilio = (
                self.TWILIO_ACCOUNT_SID
                and self.TWILIO_ACCOUNT_SID.get_secret_value().strip()
                and self.TWILIO_AUTH_TOKEN
                and self.TWILIO_AUTH_TOKEN.get_secret_value().strip()
                and self.TWILIO_PHONE_NUMBER
                and self.TWILIO_PHONE_NUMBER.strip()
            )
            if self.TWILIO_SMS_ENABLED and not has_twilio:
                errors.append(
                    "Twilio configuration (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER) is required when TWILIO_SMS_ENABLED is true."
                )

            if self.FRANCE_PAYMENTS_ENABLED:
                errors.append(
                    "FRANCE_PAYMENTS_ENABLED cannot be enabled until the France payment model has been approved."
                )
            if self.FRANCE_CONNECT_PAYOUTS_ENABLED:
                errors.append(
                    "FRANCE_CONNECT_PAYOUTS_ENABLED cannot be enabled until Stripe Connect and legal review are complete."
                )

            if errors:
                raise ValueError(
                    "Production configuration validation failed:\n - " + "\n - ".join(errors)
                )

    @model_validator(mode="after")
    def post_validate(self):
        self.validate_production_config()
        return self

    @property
    def backend_db_schema(self) -> str | None:
        """Separate FastAPI records from Supabase carpool tables."""
        if self.ENVIRONMENT in {"staging", "production"} or (
            self.ENVIRONMENT == "test" and self.TEST_PRIVATE_DB_SCHEMA
        ):
            return "nexora_backend"
        return None

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @property
    def is_development(self) -> bool:
        return self.ENVIRONMENT == "development"

    @property
    def is_test(self) -> bool:
        return self.ENVIRONMENT == "test"


settings = Settings()


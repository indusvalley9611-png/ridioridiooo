"""Pytest fixtures, JWT test helpers, and test database setup."""

import os
import sys
import time
from typing import Any

# Set environment before any backend imports
os.environ["ENVIRONMENT"] = "test"
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ["SUPABASE_URL"] = "https://test.supabase.co"
os.environ["SUPABASE_JWT_SECRET"] = "super-secret-jwt-key-for-test-suites-32-chars-long"
os.environ["SUPABASE_SERVICE_ROLE_KEY"] = "test-service-role-key-for-admin-tests"
# Keep this true in tests to prove the retired legacy route remains blocked even
# when a feature flag is accidentally enabled. Production also rejects the flag.
os.environ["FRANCE_PAYMENTS_ENABLED"] = "true"

# Ensure project root is on sys.path
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.app.auth import set_jwk_client
from backend.app.database import Base, get_db
from backend.app.main import app

# In-memory SQLite database for testing
TEST_DATABASE_URL = "sqlite:///:memory:"

engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

TEST_JWT_SECRET = "super-secret-jwt-key-for-test-suites-32-chars-long"
TEST_SUPABASE_URL = "https://test.supabase.co"


# RSA Keys for Asymmetric Testing
RSA_PRIVATE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
RSA_PUBLIC_KEY = RSA_PRIVATE_KEY.public_key()


class MockSigningKey:
    def __init__(self, key):
        self.key = key


class MockJWKClient:
    def __init__(self, public_key):
        self.public_key = public_key

    def get_signing_key_from_jwt(self, token: str):
        return MockSigningKey(self.public_key)


def create_test_token(
    sub: str = "user-test-123",
    role: str = "authenticated",
    exp_offset: int = 3600,
    aud: str = "authenticated",
    iss: str | None = None,
    alg: str = "HS256",
    secret: str | None = None,
    is_anonymous: bool = False,
    app_metadata: dict[str, Any] | None = None,
    user_metadata: dict[str, Any] | None = None,
    phone: str | None = None,
    key_override: Any = None,
) -> str:
    """Helper to generate JWTs with controllable claims and signing keys."""
    now = int(time.time())
    issuer = iss if iss is not None else f"{TEST_SUPABASE_URL}/auth/v1"

    payload: dict[str, Any] = {
        "sub": sub,
        "aud": aud,
        "iss": issuer,
        "exp": now + exp_offset,
        "role": role,
    }

    if is_anonymous:
        payload["is_anonymous"] = True
    if app_metadata:
        payload["app_metadata"] = app_metadata
    if user_metadata:
        payload["user_metadata"] = user_metadata
    if phone:
        payload["phone"] = phone

    if alg == "none":
        # Raw unencoded or unsigned token
        return jwt.encode(payload, key="", algorithm="none")

    if alg in ["RS256", "ES256"]:
        signing_key = key_override or RSA_PRIVATE_KEY
        headers = {"kid": "test-rsa-kid"}
        return jwt.encode(payload, signing_key, algorithm=alg, headers=headers)

    # Default HS256
    key = secret or TEST_JWT_SECRET
    return jwt.encode(payload, key, algorithm="HS256")


@pytest.fixture(autouse=True)
def setup_database():
    """Create all tables before each test and drop them after."""
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(autouse=True)
def setup_jwks_mock():
    """Inject mock JWK client for asymmetric verification tests."""
    mock_client = MockJWKClient(RSA_PUBLIC_KEY)
    set_jwk_client(mock_client)
    yield
    set_jwk_client(None)


@pytest.fixture
def db_session():
    """Provide a transactional database session for tests."""
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture
def client(db_session):
    """Provide a FastAPI TestClient with database session override."""

    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def auth_headers():
    """Standard authenticated customer headers."""
    token = create_test_token(sub="cust_test_001", phone="+919876543210")
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def other_user_headers():
    """Another authenticated customer headers."""
    token = create_test_token(sub="cust_test_002", phone="+919876543211")
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def admin_headers():
    """Admin user headers with app_metadata.role == 'admin'."""
    token = create_test_token(
        sub="admin_test_001",
        app_metadata={"role": "admin"},
        phone="+919999999999",
    )
    return {"Authorization": f"Bearer {token}"}


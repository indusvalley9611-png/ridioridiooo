"""NEXORA RIDE - Production Supabase JWT Authentication & Authorization.

Cryptographically verifies Supabase JWTs:
- Asymmetric keys (RS256, ES256) fetched via Supabase JWKS endpoint
- Symmetric key (HS256) using SUPABASE_JWT_SECRET (only if explicitly configured)
- Algorithm confusion defense (rejects "none" and untrusted algorithms)
- Enforces audience='authenticated', issuer='<SUPABASE_URL>/auth/v1', required claims (exp, sub, aud, iss)
- Rejects anonymous users (is_anonymous=true) and non-authenticated roles
- Derives user_id / customer_id strictly from 'sub' claim
- Evaluates admin status strictly from 'app_metadata.role == "admin"'
"""

import logging
from typing import Any

import httpx
import jwt
from fastapi import Depends, Header, HTTPException, status
from jwt import PyJWKClient, PyJWKClientError, PyJWTError

from backend.app.config import settings

logger = logging.getLogger(__name__)

ALLOWED_ASYMMETRIC_ALGORITHMS = ["RS256", "ES256"]
ALLOWED_SYMMETRIC_ALGORITHMS = ["HS256"]

# Global PyJWKClient instance (lazy-initialized or test-injected)
_jwk_client: PyJWKClient | None = None


def get_jwk_client() -> PyJWKClient:
    """Returns or initializes the PyJWKClient with caching for Supabase JWKS."""
    global _jwk_client
    if _jwk_client is None:
        jwks_url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/.well-known/jwks.json"
        _jwk_client = PyJWKClient(
            uri=jwks_url,
            cache_keys=True,
            max_cached_keys=16,
            cache_jwk_set=True,
            lifespan=300,
        )
    return _jwk_client


def set_jwk_client(client: PyJWKClient | None) -> None:
    """Allows test fixtures to inject a mock JWK client."""
    global _jwk_client
    _jwk_client = client


class AuthenticatedUser:
    """Represents a verified identity extracted directly from Supabase JWT claims."""

    def __init__(
        self,
        user_id: str,
        phone: str | None = None,
        email: str | None = None,
        role: str = "authenticated",
        app_metadata: dict[str, Any] | None = None,
        user_metadata: dict[str, Any] | None = None,
    ):
        self.user_id = user_id
        self.phone = phone
        self.email = email
        self.role = role
        self.app_metadata = app_metadata or {}
        self.user_metadata = user_metadata or {}

    @property
    def customer_id(self) -> str:
        """Alias for user_id to maintain compatibility with ride booking services."""
        return self.user_id

    @property
    def is_admin(self) -> bool:
        """Admin status is strictly derived from server-controlled app_metadata."""
        return self.app_metadata.get("role") == "admin"


# Compatibility alias
AuthenticatedCustomer = AuthenticatedUser


def verify_supabase_jwt(token: str) -> dict[str, Any]:
    """Decodes and cryptographically verifies a Supabase access token.

    Fails closed on any signature, algorithm, issuer, claim, or JWKS error.
    """
    if not token or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 1. Inspect unverified header to determine algorithm and key ID
    try:
        header = jwt.get_unverified_header(token)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed JWT token header",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    alg = header.get("alg")
    if not alg or alg.lower() == "none":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token algorithm 'none'. Token rejected.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    expected_issuer = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1"
    expected_audience = "authenticated"

    # 2. Select verification key based on algorithm
    signing_key: Any = None
    allowed_algorithms: list[str] = []

    if alg in ALLOWED_ASYMMETRIC_ALGORITHMS:
        allowed_algorithms = [alg]
        try:
            jwk_client = get_jwk_client()
            signing_key = jwk_client.get_signing_key_from_jwt(token).key
        except (PyJWKClientError, Exception) as exc:
            logger.warning("JWKS key resolution failed: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unable to verify token signature: JWKS resolution failed",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

    elif alg in ALLOWED_SYMMETRIC_ALGORITHMS:
        if (
            not settings.SUPABASE_JWT_SECRET
            or not settings.SUPABASE_JWT_SECRET.get_secret_value().strip()
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Symmetric HS256 tokens are disabled because SUPABASE_JWT_SECRET is not configured",
                headers={"WWW-Authenticate": "Bearer"},
            )
        allowed_algorithms = ["HS256"]
        signing_key = settings.SUPABASE_JWT_SECRET.get_secret_value()

    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Unsupported or unauthorized token algorithm '{alg}'",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 3. Decode and verify signature, audience, issuer, expiration, and required claims
    try:
        payload = jwt.decode(
            token,
            signing_key,
            algorithms=allowed_algorithms,
            audience=expected_audience,
            issuer=expected_issuer,
            options={
                "require": ["exp", "sub", "aud", "iss"],
                "verify_signature": True,
                "verify_exp": True,
                "verify_aud": True,
                "verify_iss": True,
            },
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token has expired",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except jwt.InvalidAudienceError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token audience",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except jwt.InvalidIssuerError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token issuer",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except (PyJWTError, Exception) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token signature or claims",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    # 4. Enforce rejection of anonymous users
    is_anon = (
        payload.get("is_anonymous") is True
        or payload.get("app_metadata", {}).get("provider") == "anonymous"
    )
    if is_anon:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Anonymous accounts are not permitted to access this resource",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 5. Enforce role == 'authenticated'
    if payload.get("role") != "authenticated":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token does not possess the 'authenticated' role",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 6. sub must be a non-empty string
    sub = payload.get("sub")
    if not sub or not str(sub).strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token contains empty subject claim",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return payload


def require_hosted_verified_email(token: str, subject: str) -> dict[str, Any]:
    """Confirm the identity with hosted Auth; never trust editable profile metadata."""
    key = settings.SUPABASE_SERVICE_ROLE_KEY
    if not key:
        raise HTTPException(status_code=503, detail="Identity verification unavailable.")
    try:
        response = httpx.get(
            f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/user",
            headers={"apikey": key.get_secret_value(), "Authorization": f"Bearer {token}"},
            timeout=5.0,
        )
        if response.status_code in (401, 403):
            raise HTTPException(status_code=401, detail="Session is no longer valid.")
        response.raise_for_status()
        identity = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=503, detail="Identity verification unavailable.") from exc
    if (
        not isinstance(identity, dict)
        or identity.get("id") != subject
        or identity.get("is_anonymous")
        or not identity.get("email")
        or not identity.get("email_confirmed_at")
    ):
        raise HTTPException(status_code=403, detail="Verified email is required for India access.")
    return identity


def get_current_user(
    authorization: str | None = Header(None, alias="Authorization"),
) -> AuthenticatedUser:
    """Extracts, verifies, and returns the authenticated user from the Authorization header."""
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authorization header required (Bearer token)",
            headers={"WWW-Authenticate": "Bearer"},
        )

    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header format. Expected 'Bearer <token>'",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = parts[1].strip()
    payload = verify_supabase_jwt(token)

    sub = str(payload["sub"]).strip()
    phone = payload.get("phone")
    email = payload.get("email")
    role = payload.get("role", "authenticated")
    app_metadata = payload.get("app_metadata", {})
    user_metadata = payload.get("user_metadata", {})
    if settings.ENVIRONMENT in {"staging", "production"}:
        identity = require_hosted_verified_email(token, sub)
        phone = identity.get("phone") if identity.get("phone_confirmed_at") else None
        email = identity["email"]
        app_metadata = identity.get("app_metadata") or {}
        user_metadata = identity.get("user_metadata") or {}

    return AuthenticatedUser(
        user_id=sub,
        phone=phone,
        email=email,
        role=role,
        app_metadata=app_metadata,
        user_metadata=user_metadata,
    )


# Compatibility alias
get_current_customer = get_current_user


def require_admin(
    user: AuthenticatedUser = Depends(get_current_user),
) -> AuthenticatedUser:
    """Enforces administrator authorization verified cryptographically via app_metadata.role."""
    if not user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrative privileges required: Access restricted to platform admins.",
        )
    return user


# Compatibility alias
require_admin_access = require_admin

# NEXORA RIDE — Production Backend API (FastAPI + PostgreSQL)

Production-grade, security-hardened backend service for the **NEXORA RIDE** urban mobility platform.

---

## 1. Security Architecture

1. **Cryptographic Identity Verification (Supabase JWT)**:
   - Every non-health endpoint requires `Authorization: Bearer <token>`.
   - Client headers such as `X-Customer-Id` are **never trusted**. User identity (`customer_id`) is strictly extracted from the cryptographically verified JWT `sub` claim.
   - Supports asymmetric verification via Supabase JWKS (`RS256`, `ES256`) and legacy symmetric `HS256` (strictly when `SUPABASE_JWT_SECRET` is configured).
   - Algorithm-confusion defense: rejects `none` and unapproved algorithms.
   - Rejects anonymous accounts (`is_anonymous=true`) and non-`authenticated` roles.
   - Administrative access requires `app_metadata.role == "admin"`. Static secret keys have been removed.

2. **Server-Authoritative Pricing & Route Verification**:
   - Calculates fares using the exact formula matching `src/services/fareEstimation.ts` (bike 25/12/1/min30, auto 30/15/1.5/min40, cab 50/20/2/min80, -10%/+10% range).
   - Verifies trip distance against the Haversine great-circle distance between pickup and destination coordinates. Rejects wildly inconsistent or manipulated distances with HTTP 400.
   - Automatically recomputes missing or unrealistic travel durations based on urban transit speeds.
   - Overwrites and stores server-computed fares; client-sent price figures are never trusted.

3. **Production Startup Invariants**:
   - In `staging` or `production` environments, the app **refuses to start** if:
     - `DEBUG` is true
     - `DATABASE_URL` uses SQLite (PostgreSQL is required)
     - `SUPABASE_URL` does not start with `https://`
     - production `SUPABASE_URL` and TLS `DATABASE_URL` must both target `lfwxqepehebkzsnrdfkw` (direct PostgreSQL or the Mumbai session pooler)
     - Render must explicitly set `ENVIRONMENT=staging` or `ENVIRONMENT=production`; the container refuses to fall back to development mode on Render
     - `SUPABASE_SERVICE_ROLE_KEY` is missing
     - `CORS_ORIGINS` contains `*` or is empty
     - `ALLOWED_HOSTS` contains `*`
     - Twilio credentials (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`) are unconfigured

4. **24x7 Emergency SOS SMS Dispatch**:
   - Strictly validates recipient phone numbers to E.164 standard.
   - Sanitizes rider names (stripping control characters, newlines, and URLs).
   - Enforces sliding-window rate limiting (max 3 SOS alerts per 10 minutes per user).
   - Persists immutable audit logs in `sos_events` with masked phone numbers.
   - Returns HTTP 503 if Twilio is unconfigured or fails (never falsely reports success).

5. **Rate Limiting**:
   - Sliding-window rate limiter on API endpoints with `429 Too Many Requests` and `Retry-After` response headers.
   - *Note*: The built-in rate limiter is thread-safe in-memory per-process. For horizontally scaled multi-worker deployments (e.g. multiple Kubernetes pods or Gunicorn workers), configure a centralized distributed store like Redis.

6. **Defense in Depth**:
   - Request ID tracking (`X-Request-ID`) on every request and response.
   - Structured JSON access logging with zero leakage of PII, secrets, or JWT tokens.
   - Security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection: 1; mode=block`, `Content-Security-Policy: default-src 'self'`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
   - `TrustedHostMiddleware` blocks Host header injection.
   - Max payload size enforcement (`MAX_REQUEST_BODY_BYTES`, default 1 MB, HTTP 413).
   - Global exception handler maps unexpected errors to generic HTTP 500 JSON with `request_id`.

---

## 2. Directory Structure

```
backend/
├── alembic/                      # Database migrations
│   ├── versions/
│   │   ├── a86d97aa7ab5_create_bookings_table.py
│   │   └── b91f18cc8de2_hardening_idempotency_timezone_audit.py
│   └── env.py
├── alembic.ini                   # Alembic configuration
├── app/
│   ├── config.py                 # Pydantic Settings & production validation
│   ├── database.py               # SQLAlchemy Engine & SessionLocal
│   ├── auth.py                   # Supabase JWT verification & admin authorization
│   ├── pricing.py                # Server-authoritative fare estimation & haversine validation
│   ├── rate_limiter.py           # Sliding-window rate limiter
│   ├── models/                   # SQLAlchemy ORM models
│   │   ├── booking.py            # Booking model with composite idempotency & timezone
│   │   ├── safety.py             # SosEvent audit model
│   │   └── admin.py              # AdminAuditLog model
│   ├── schemas/                  # Pydantic validation schemas
│   │   ├── auth.py               # UserInfo and SOS schemas
│   │   └── booking.py            # Booking request/response schemas
│   ├── routers/                  # API routers
│   │   ├── health.py             # Liveness (/health) & Readiness (/ready) probes
│   │   ├── rides.py              # Rides booking endpoints with active caps & idempotency
│   │   ├── auth.py               # GET /api/v1/auth/me endpoint
│   │   ├── safety.py             # POST /api/v1/safety/sos-alert endpoint
│   │   └── admin.py              # Real Supabase PostgREST KYC moderation & analytics
│   └── main.py                   # FastAPI application & security middleware
├── tests/                        # Comprehensive Pytest suite
│   ├── conftest.py               # Test DB and mock fixtures
│   ├── test_admin.py             # Admin analytics & KYC moderation tests
│   ├── test_auth.py              # JWT cryptographic verification & algorithm tests
│   ├── test_config.py            # Production fail-safe startup invariant tests
│   ├── test_rides.py             # Rides API, pricing, idempotency, active cap tests
│   └── test_twilio.py            # Twilio SOS & safety dispatch tests
├── Dockerfile                    # Unprivileged multi-stage container
├── .dockerignore
├── .env.example                  # Environment configuration template
├── requirements.txt              # Production pinned dependencies
└── requirements-dev.txt          # Development & CI pinned dependencies
```

---

## 3. Environment Variables Reference

| Variable | Type | Default | Required in Prod | Description |
|:---|:---|:---|:---|:---|
| `APP_NAME` | string | `NEXORA RIDE Backend` | No | Display name of the backend service |
| `APP_VERSION` | string | `1.0.0` | No | Semantic version of the service |
| `ENVIRONMENT` | string | `development` | Yes | `development`, `test`, `staging`, or `production` |
| `DEBUG` | boolean | `false` | Yes (must be false) | Verbose debugging and tracebacks |
| `DATABASE_URL` | string | `sqlite:///./nexora_ride.db` | Yes (PostgreSQL) | SQLAlchemy database connection string |
| `CORS_ORIGINS` | list/csv | Local dev origins | Yes (no wildcards) | Allowed Cross-Origin Resource Sharing origins |
| `ALLOWED_HOSTS` | list/csv | `*` (dev only) | Yes (explicit hosts) | Allowed Host headers for Host injection defense |
| `SUPABASE_URL` | string | `http://localhost:54321` | Yes (`https://`) | Base URL of your Supabase project |
| `SUPABASE_JWT_SECRET`| secret | None | No | Secret for verifying legacy HS256 tokens |
| `SUPABASE_SERVICE_ROLE_KEY` | secret | None | Yes | Service role key for admin PostgREST operations |
| `TWILIO_ACCOUNT_SID` | secret | None | Yes | Twilio Account SID for SMS dispatch |
| `TWILIO_AUTH_TOKEN` | secret | None | Yes | Twilio Auth Token |
| `TWILIO_PHONE_NUMBER` | string | None | Yes | Twilio sender phone number in E.164 format |
| `MAX_REQUEST_BODY_BYTES` | integer | `1048576` (1MB) | No | Max request body size |
| `MAX_ACTIVE_BOOKINGS_PER_USER` | integer | `3` | No | Concurrent active ride bookings cap |

---

## 4. Development Quickstart

```bash
# 1. Navigate to backend directory
cd backend

# 2. Activate virtual environment
# Windows:
.\venv\Scripts\Activate.ps1
# Linux/macOS:
source venv/bin/activate

# 3. Install dependencies
pip install -r requirements.txt -r requirements-dev.txt

# 4. Copy environment configuration
cp .env.example .env

# 5. Run database migrations
alembic upgrade head

# 6. Run test suite with coverage
pytest --cov=app --cov-report=term-missing

# 7. Start development server
uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
```

---

## 5. Docker Deployment

```bash
# Build Docker image
docker build -t nexora-ride-backend -f Dockerfile .

# Run container with production environment
docker run -d \
  --name nexora-backend \
  -p 8000:8000 \
  --env-file .env \
  nexora-ride-backend
```

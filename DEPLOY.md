# Production Deployment Guide: NEXORA RIDE Backend & Supabase

This guide details how to configure, secure, and deploy the NEXORA RIDE backend (FastAPI) and Supabase database.

---

## 1. Architecture Overview

- **Mobile Client:** Expo / React Native app communicating via Supabase Auth (Phone OTP). Client requests to the backend include `Authorization: Bearer <Supabase JWT>`.
- **FastAPI Backend (`/backend`):** High-performance asynchronous API for server-authoritative ride dispatch, live GPS SOS emergency broadcast, and administrative driver KYC verification.
- **Supabase (`/supabase`):** PostgreSQL database with strict Row Level Security (RLS), atomic seat allocation triggers, and encrypted storage buckets.
- **Twilio Service:** Dedicated 24x7 emergency SMS dispatch with live GPS pin links and carpool boarding passes.

---

## 2. Environment Variables Reference

Create a production `.env` file in `/backend` (or set these environment variables in your cloud container orchestrator / serverless environment).

```env
# ─── Environment & Runtime ───
ENVIRONMENT=production
DEBUG=false
ALLOWED_HOSTS=api.yourdomain.com
CORS_ORIGINS=https://yourdomain.com,exp://localhost:8081

# ─── Database (PostgreSQL) ───
# SQLite is strictly forbidden in production and will refuse to boot
DATABASE_URL=postgresql://postgres:[YOUR-DB-PASSWORD]@db.[YOUR-PROJECT-REF].supabase.co:5432/postgres

# ─── Supabase Authentication & Admin API ───
# Must be https://
SUPABASE_URL=https://[YOUR-PROJECT-REF].supabase.co
# SUPABASE_JWT_SECRET is optional if using asymmetric RS256/ES256 via Supabase JWKS.
# If using HS256 legacy symmetric signing, provide the JWT secret here:
SUPABASE_JWT_SECRET=your-supabase-jwt-secret-here
# Service role key with administrative privileges (never exposed to clients)
SUPABASE_SERVICE_ROLE_KEY=eyJh...

# ─── Twilio SMS Gateway ───
# All 3 required for live emergency SOS SMS in staging/production
TWILIO_ACCOUNT_SID=ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
TWILIO_AUTH_TOKEN=your_twilio_auth_token
TWILIO_PHONE_NUMBER=+1234567890

# ─── Optional Operational Tuning ───
MAX_ACTIVE_BOOKINGS_PER_USER=3
SOS_RATE_LIMIT_PER_WINDOW=3
RATE_LIMIT_REQUESTS=100
RATE_LIMIT_WINDOW_SECONDS=60
```

> **Safety Notice:** In `production` or `staging`, the backend **refuses to boot** (exits with error) if `DEBUG=true`, `DATABASE_URL` is SQLite, `SUPABASE_URL` is not HTTPS, `SUPABASE_SERVICE_ROLE_KEY` is missing, `CORS_ORIGINS` / `ALLOWED_HOSTS` contain `*`, or Twilio is unconfigured.

---

## 3. Database Migrations

### A. Apply Supabase Security Hardening Migration
Run the idempotent SQL migration against your Supabase PostgreSQL database:

Using Supabase CLI:
```bash
supabase db push
```
Or execute [`supabase/migrations/20261122_security_hardening.sql`](file:///supabase/migrations/20261122_security_hardening.sql) in your **Supabase Dashboard SQL Editor**.

This migration ensures:
1. **Driver KYC protection:** Trigger blocks drivers from self-approving their verification status, trust score, or documents.
2. **Atomic Carpool Booking & Seat Allocation:** Database locks ride rows (`FOR UPDATE`), validates departure and available seats, calculates price on the server, generates boarding codes, and atomically decrements seats (with cancellation restore).
3. **Restricted Driver Rides:** Drivers cannot tamper with seats or prices below confirmed reservations.
4. **Service-Role Payments:** Clients cannot forge payments as `completed`.
5. **Private Data Isolation:** Sensitive driver KYC information and private profiles are inaccessible through public reads; safe public views (`drivers_public`, `users_public`) are provided.

### B. Apply FastAPI Alembic Migrations
Run Alembic against your production database:
```bash
cd backend
alembic upgrade head
```
This migrates:
- Timezone-aware datetimes (`DateTime(timezone=True)`) on all tables.
- Composite uniqueness index `(customer_id, idempotency_key)` preventing duplicate charges and race conditions.
- `sos_events` audit table.
- `admin_audit_log` audit table.

---

## 4. Designating Administrator Users

Admin privileges are cryptographically verified via the JWT claim `app_metadata.role == "admin"`. The service role key is required to update `app_metadata`.

To grant an administrative user access, execute in the **Supabase SQL Editor**:
```sql
UPDATE auth.users
SET raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'::jsonb
WHERE email = 'admin@yourcompany.com'; -- Or WHERE id = 'user-uuid';
```

When this user signs in via Supabase, their JWT will contain `"role": "admin"`, allowing access to `/api/v1/admin/*`.

---

## 5. Running the Backend in Production

### Docker Build & Run
```bash
cd backend
docker build -t nexora-ride-backend:latest .
docker run -d \
  --name nexora-backend \
  -p 8000:8000 \
  --env-file .env \
  nexora-ride-backend:latest
```

### Direct Gunicorn / Uvicorn Execution
```bash
cd backend
pip install -r requirements.txt
gunicorn backend.app.main:app \
  --workers 4 \
  --worker-class uvicorn.workers.UvicornWorker \
  --bind 0.0.0.0:8000 \
  --proxy-headers \
  --access-logfile -
```

---

## 6. Verification & Health Probes

- **Liveness probe:** `GET /health` -> `{"status": "ok"}`
- **Readiness probe:** `GET /ready` -> checks PostgreSQL connectivity -> `{"status": "ready", "database": "connected"}`
- **Authenticated Me:** `GET /api/v1/auth/me` with `Authorization: Bearer <jwt>` -> returns verified `id` and `phone`.

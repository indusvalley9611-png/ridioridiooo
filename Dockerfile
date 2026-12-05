# ==============================================================================
# NEXORA RIDE - Production Backend Dockerfile
# Multi-stage security-hardened container running as unprivileged user
# Built from repo root with dockerContext: .
# ==============================================================================

FROM python:3.12-slim AS builder

WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt

# Final runtime image
FROM python:3.12-slim AS runtime

# Install libpq for PostgreSQL runtime connectivity
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Create unprivileged application user
RUN groupadd -g 10001 appgroup && \
    useradd -u 10001 -g appgroup -s /bin/bash -m appuser

WORKDIR /app

# Copy python packages from builder
COPY --from=builder /root/.local /home/appuser/.local

# Copy application source (preserving backend package structure for imports)
COPY --chown=appuser:appgroup backend/__init__.py ./backend/__init__.py
COPY --chown=appuser:appgroup backend/app ./backend/app
COPY --chown=appuser:appgroup backend/alembic.ini ./backend/alembic.ini
COPY --chown=appuser:appgroup backend/alembic ./backend/alembic
COPY --chown=appuser:appgroup backend/staging_e2e.py ./backend/staging_e2e.py

RUN chown -R appuser:appgroup /app

ENV PATH=/home/appuser/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8000

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1

# Run validated private-schema migrations before accepting staging or production traffic.
# This path never creates or alters tables in the public Supabase schema.
# Stop immediately if the database is unreachable or a migration fails.
CMD ["sh", "-c", "if [ \"${RENDER:-}\" = \"true\" ] && [ \"${ENVIRONMENT:-}\" != \"staging\" ] && [ \"${ENVIRONMENT:-}\" != \"production\" ]; then echo \"ERROR: Render requires ENVIRONMENT=staging or production; refusing development-mode fallback.\" >&2; exit 1; fi; if [ \"${ENVIRONMENT:-}\" = staging ] || [ \"${ENVIRONMENT:-}\" = production ]; then alembic -c backend/alembic.ini upgrade head || exit 1; if [ \"${ENVIRONMENT:-}\" = staging ] && [ \"${NEXORA_STAGING_E2E:-}\" = phase2-20261127 ]; then python -m backend.staging_e2e || exit 1; fi; fi; exec uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --no-access-log --proxy-headers --forwarded-allow-ips=*"]

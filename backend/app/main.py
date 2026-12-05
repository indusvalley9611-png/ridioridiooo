"""NEXORA RIDE - Production FastAPI Application Entry Point."""

import json
import logging
import sys
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from backend.app.body_limit import BodyLimitMiddleware
from backend.app.config import settings
from backend.app.database import Base, engine
from backend.app.rate_limiter import rate_limit_dependency
from backend.app.routers import admin, auth, france_carpool, france_review, health, rides, safety

# Configure structured JSON logging
logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger("nexora.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan handler.

    In production/staging, tables are managed strictly via Alembic migrations.
    In development/test, creates tables automatically if not present.
    """
    try:
        if settings.ENVIRONMENT not in {"production", "staging"}:
            Base.metadata.create_all(bind=engine)
    except Exception as exc:
        logger.warning("Local table creation bypassed (%s)", type(exc).__name__)
    yield


# Determine API documentation availability
is_production = settings.ENVIRONMENT == "production"

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="NEXORA RIDE backend API for India and France carpool operations.",
    lifespan=lifespan,
    docs_url=None if is_production else "/docs",
    redoc_url=None if is_production else "/redoc",
    openapi_url=None if is_production else "/openapi.json",
)


# ─── MIDDLEWARE DEFINITIONS ──────────────────────────────────────────────────


class SecurityAndLoggingMiddleware(BaseHTTPMiddleware):
    """Enforces Request ID, Max Body Size, Security Headers, and Sanitized JSON Logging."""

    async def dispatch(self, request: Request, call_next):
        start_time = time.monotonic()

        # Use a server-generated identifier; never reflect caller-provided identifiers
        # that may contain personal information or credentials into shared logs.
        request_id = uuid.uuid4().hex
        request.state.request_id = request_id

        response = await call_next(request)

        # 4. Attach response headers
        duration_ms = round((time.monotonic() - start_time) * 1000.0, 2)
        response.headers["X-Request-ID"] = request_id
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Content-Security-Policy"] = "default-src 'self'"

        if settings.ENVIRONMENT in {"production", "staging"} or request.url.scheme == "https":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

        # 5. Structured JSON log output (Strictly no PII, tokens, or request bodies)
        route = request.scope.get("route")
        log_data = {
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "request_id": request_id,
            "method": request.method,
            "route": getattr(route, "path", "unmatched"),
            "status_code": response.status_code,
            "duration_ms": duration_ms,
        }
        logger.info(json.dumps(log_data))

        return response


# Add middlewares in proper order
app.add_middleware(BodyLimitMiddleware, max_bytes=settings.MAX_REQUEST_BODY_BYTES)
app.add_middleware(SecurityAndLoggingMiddleware)

# TrustedHostMiddleware to block Host header injection attacks
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=settings.ALLOWED_HOSTS,
)

# Explicit, restricted CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    # Authentication uses Authorization headers, not cross-origin cookies.
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID", "Idempotency-Key"],
    expose_headers=["X-Request-ID", "Retry-After"],
)

# Minimal root probe for hosting platforms that perform a default HEAD/GET / check.
@app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
def root_status():
    return {"status": "ok", "service": settings.APP_NAME}


# Mount versioned routers with rate limiting protection
app.include_router(health.router)  # Un-rate-limited for uptime/cloud monitoring
app.include_router(rides.router, dependencies=[Depends(rate_limit_dependency)])
app.include_router(auth.router, prefix="/api/v1", dependencies=[Depends(rate_limit_dependency)])
app.include_router(safety.router, prefix="/api/v1", dependencies=[Depends(rate_limit_dependency)])
app.include_router(admin.router, prefix="/api/v1", dependencies=[Depends(rate_limit_dependency)])
app.include_router(france_carpool.router, dependencies=[Depends(rate_limit_dependency)])
app.include_router(france_review.router, dependencies=[Depends(rate_limit_dependency)])


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Fallback handler to prevent unhandled 500 exceptions from leaking internal stack traces."""
    request_id = getattr(request.state, "request_id", uuid.uuid4().hex)

    # In local debug mode, re-raise to see FastAPI trace
    if settings.DEBUG:
        raise exc

    logger.error(
        json.dumps(
            {
                "event": "unhandled_exception",
                "request_id": request_id,
                "route": getattr(request.scope.get("route"), "path", "unmatched"),
                "error_type": type(exc).__name__,
            }
        )
    )

    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "detail": "An internal server error occurred. Please contact support.",
            "request_id": request_id,
        },
        headers={"X-Request-ID": request_id, "Cache-Control": "no-store",
                 "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY"},
    )


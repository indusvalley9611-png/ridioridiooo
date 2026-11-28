"""Health and Readiness check router."""

import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend.app.config import settings
from backend.app.database import get_db

logger = logging.getLogger("nexora.health")

router = APIRouter(tags=["Health"])


@router.get("/health", summary="Liveness Probe")
def get_health():
    """Returns basic service health status without exposing sensitive credentials."""
    return {
        "status": "healthy",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
    }


@router.get("/ready", summary="Readiness Probe")
def get_readiness(db: Session = Depends(get_db)):
    """Verifies that the application is capable of serving traffic and can connect to the database."""
    try:
        db.execute(text("SELECT 1"))
        if settings.backend_db_schema:
            # A reachable database is not ready if its separate backend migrations
            # have not been applied. Never probe the legacy public booking table.
            tables_ready = db.execute(text(
                "SELECT to_regclass('nexora_backend.bookings') IS NOT NULL "
                "AND to_regclass('nexora_backend.sos_events') IS NOT NULL "
                "AND to_regclass('nexora_backend.admin_audit_log') IS NOT NULL "
                "AND to_regclass('nexora_backend.alembic_version') IS NOT NULL"
            )).scalar_one()
            if not tables_ready:
                raise RuntimeError("Private backend tables missing")
            revisions = db.execute(text(
                "SELECT version_num FROM nexora_backend.alembic_version"
            )).scalars().all()
            if revisions != ["b91f18cc8de2"]:
                raise RuntimeError("Private backend migration revision mismatch")
        return {
            "status": "ready",
            "service": settings.APP_NAME,
            "database": "connected",
        }
    except Exception as exc:
        logger.error("Readiness probe database check failed (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service not ready: Database connection unavailable",
        ) from exc

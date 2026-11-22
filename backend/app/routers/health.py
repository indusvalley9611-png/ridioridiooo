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
        return {
            "status": "ready",
            "service": settings.APP_NAME,
            "database": "connected",
        }
    except Exception as exc:
        logger.error("Readiness probe database check failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service not ready: Database connection unavailable",
        ) from exc

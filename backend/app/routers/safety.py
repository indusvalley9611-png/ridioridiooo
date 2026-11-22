"""NEXORA RIDE - 24x7 Safety & Twilio Emergency Dispatch Router."""

import re
import time

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.auth import AuthenticatedUser, get_current_user
from backend.app.database import get_db
from backend.app.models.safety import SosEvent
from backend.app.schemas.auth import SosAlertRequest, SosAlertResponse
from backend.app.services.twilio_service import twilio_service

router = APIRouter(prefix="/safety", tags=["24x7 Safety & SOS"])

# Rate limit tracking: user_id -> list of timestamp epochs
_SOS_RATE_LIMIT_CACHE: dict[str, list[float]] = {}
SOS_RATE_LIMIT_MAX = 3
SOS_RATE_LIMIT_WINDOW_SECONDS = 600  # 10 minutes


def _mask_phone(phone: str) -> str:
    """Masks phone number for privacy in persistent audit logs (e.g. +91••••••3210)."""
    clean = phone.strip()
    if len(clean) > 6:
        prefix = clean[:3]
        suffix = clean[-4:]
        return f"{prefix}••••••{suffix}"
    return "••••••••"


def check_sos_rate_limit(user_id: str) -> None:
    """Enforces sliding-window rate limit: max 3 SOS requests per 10 minutes per user."""
    now = time.time()
    history = _SOS_RATE_LIMIT_CACHE.get(user_id, [])
    # Retain only timestamps within the rolling window
    recent = [ts for ts in history if (now - ts) < SOS_RATE_LIMIT_WINDOW_SECONDS]
    _SOS_RATE_LIMIT_CACHE[user_id] = recent

    if len(recent) >= SOS_RATE_LIMIT_MAX:
        oldest = recent[0]
        retry_after = int(SOS_RATE_LIMIT_WINDOW_SECONDS - (now - oldest)) + 1
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Emergency SOS rate limit exceeded. Maximum 3 alerts per 10 minutes.",
            headers={"Retry-After": str(max(1, retry_after))},
        )

    _SOS_RATE_LIMIT_CACHE[user_id].append(now)


@router.post(
    "/sos-alert",
    response_model=SosAlertResponse,
    summary="Dispatch emergency SOS alert via Twilio SMS",
)
def trigger_sos_alert(
    payload: SosAlertRequest,
    db: Session = Depends(get_db),
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Dispatches a real-time emergency SMS alert with live GPS coordinates via Twilio.

    Enforces:
    - User authentication
    - Sliding-window rate limit (3 per 10 min)
    - Strict E.164 phone validation
    - Name sanitization (no control chars, URLs stripped)
    - Persistent audit logging (SosEvent)
    - Strict 503 response if Twilio is unconfigured or fails (never reports false success)
    """
    # 1. Enforce Rate Limiting
    check_sos_rate_limit(user.user_id)

    # 2. Validate E.164 phone format
    try:
        normalized_contact = twilio_service.normalize_e164(payload.emergency_contact_phone)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        ) from e

    # 3. Sanitize rider_name
    clean_name = re.sub(r"[\r\n\t\x00-\x1f]", " ", payload.rider_name)
    clean_name = re.sub(r"https?://\S+", "", clean_name).strip()[:50] or "Rider"

    # 4. Dispatch Twilio SMS
    result = twilio_service.send_emergency_sos(
        to_phone=normalized_contact,
        rider_name=clean_name,
        latitude=payload.latitude,
        longitude=payload.longitude,
        trip_id=payload.trip_id,
    )

    success = result.get("success", False)
    maps_url = result.get("maps_url")
    sid = result.get("message_sid")

    # 5. Persist audit log record
    masked_contact = _mask_phone(normalized_contact)
    sos_event = SosEvent(
        user_id=user.user_id,
        contact_phone_masked=masked_contact,
        latitude=payload.latitude,
        longitude=payload.longitude,
        trip_id=payload.trip_id[:64] if payload.trip_id else None,
        twilio_sid=sid,
        status="dispatched" if success else "failed",
    )
    db.add(sos_event)
    db.commit()
    db.refresh(sos_event)

    # 6. If Twilio is not configured or failed, return HTTP 503
    if not success:
        error_msg = result.get("error", "Failed to dispatch emergency SMS via Twilio.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Emergency SOS dispatch failed: {error_msg}. Please contact local authorities directly.",
        )

    return SosAlertResponse(
        success=True,
        message="Emergency SOS dispatched successfully via Twilio SMS to trusted contact.",
        maps_url=maps_url,
        event_id=sos_event.id,
    )

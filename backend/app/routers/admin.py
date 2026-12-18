"""NEXORA RIDE - Web Administration & Business Analytics Router.

Provides authorized administrators (JWT app_metadata.role == 'admin') with:
1. Real Database Analytics & Metrics
2. Real-time Supabase Driver KYC Moderation (Approve, Reject, List, Detail)
3. Notification dispatch upon driver KYC approval/rejection
4. Persistent Admin Audit Logging (admin_audit_log)
"""

import json
import logging
from datetime import UTC, date, datetime, timedelta
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.app.auth import AuthenticatedUser, require_admin
from backend.app.config import settings
from backend.app.database import get_db
from backend.app.models.admin import AdminAuditLog
from backend.app.models.booking import Booking, BookingStatus
from backend.app.models.safety import SosEvent

logger = logging.getLogger("nexora.admin")

router = APIRouter(
    prefix="/admin",
    tags=["Admin Dashboard"],
    dependencies=[Depends(require_admin)],
)


class RejectDriverRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500, description="Reason for rejection")


def _get_supabase_client() -> tuple[str, dict[str, str]]:
    """Validates Supabase configuration and returns base URL and service-role headers."""
    if (
        not settings.SUPABASE_SERVICE_ROLE_KEY
        or not settings.SUPABASE_SERVICE_ROLE_KEY.get_secret_value().strip()
    ):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Supabase service role key is not configured on the backend.",
        )

    service_key = settings.SUPABASE_SERVICE_ROLE_KEY.get_secret_value().strip()
    base_url = f"{settings.SUPABASE_URL.rstrip('/')}/rest/v1"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    return base_url, headers


def _log_admin_action(
    db: Session,
    admin_id: str,
    action: str,
    target_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    """Records an immutable admin audit log entry."""
    audit_entry = AdminAuditLog(
        admin_id=admin_id,
        action=action,
        target_id=target_id,
        details=json.dumps(details) if details else None,
        created_at=datetime.now(UTC),
    )
    db.add(audit_entry)
    db.commit()


@router.get("/analytics")
def get_business_analytics(
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    """Returns ride-request analytics and emergency-event totals."""
    # 1. Total bookings count
    total_bookings = db.query(Booking).count()

    # 2. Bookings grouped by status
    status_counts = db.query(Booking.status, func.count(Booking.id)).group_by(Booking.status).all()
    status_breakdown = dict(status_counts)

    completed_count = status_breakdown.get(BookingStatus.COMPLETED.value, 0)
    cancelled_count = status_breakdown.get(BookingStatus.CANCELLED.value, 0)
    total_finished = completed_count + cancelled_count
    completion_rate = (
        round((completed_count / total_finished) * 100.0, 1) if total_finished > 0 else None
    )

    # 3. Active rides currently in transit or requested
    active_rides = sum(
        status_breakdown.get(s, 0)
        for s in [
            BookingStatus.REQUESTED.value,
            BookingStatus.SEARCHING.value,
            BookingStatus.ASSIGNED.value,
            BookingStatus.ARRIVING.value,
            BookingStatus.IN_PROGRESS.value,
        ]
    )

    # 4. Total distinct customers served
    total_customers = db.query(func.count(func.distinct(Booking.customer_id))).scalar() or 0

    # 5. Emergency SOS triggers in the past 30 days
    thirty_days_ago = datetime.now(UTC) - timedelta(days=30)
    sos_count_30d = db.query(SosEvent).filter(SosEvent.created_at >= thirty_days_ago).count()

    _log_admin_action(db, admin.user_id, "view_analytics")

    return {
        "metrics": {
            "booking_source": "ride_requests",
            "total_bookings": total_bookings,
            "unique_customers": total_customers,
            "active_rides": active_rides,
            "status_breakdown": status_breakdown,
            "funnel": {
                "completed_rides": completed_count,
                "cancelled_rides": cancelled_count,
                "completion_rate_percentage": completion_rate,
            },
            "safety_overview": {
                "sos_triggers_past_30d": sos_count_30d,
            },
        }
    }


@router.get("/kyc-pending")
@router.get("/kyc-drivers")
def list_drivers_for_kyc(
    status_filter: str | None = Query("pending", alias="status"),
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    """Lists driver KYC profiles from Supabase filtered by verification_status."""
    base_url, headers = _get_supabase_client()
    # KYC records live in driver_profiles in the deployed schema.
    url = f"{base_url}/driver_profiles"
    params = {"select": "*,profiles(full_name,phone,email,avatar_url)"}
    if status_filter and status_filter.lower() != "all":
        normalized_status = {
            "submitted": "pending",
            "under_review": "pending",
            "approved": "verified",
        }.get(status_filter.lower(), status_filter.lower())
        params["verification_status"] = f"eq.{normalized_status}"
    params["order"] = "created_at.desc"

    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(url, headers=headers, params=params)
            if resp.status_code != 200:
                logger.error("Supabase PostgREST error: %s - %s", resp.status_code, resp.text)
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Failed to fetch driver KYC profiles from Supabase: {resp.text}",
                )
            drivers = resp.json()
    except httpx.RequestError as exc:
        logger.error("Supabase connection error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not connect to Supabase identity service.",
        ) from exc

    _log_admin_action(
        db, admin.user_id, "list_driver_kyc", details={"status_filter": status_filter}
    )

    return {
        "count": len(drivers),
        "drivers": drivers,
    }


@router.get("/kyc-drivers/{driver_id}")
def get_driver_kyc_detail(
    driver_id: str,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    """Retrieves full KYC and document details for a specific driver from Supabase."""
    base_url, headers = _get_supabase_client()
    url = f"{base_url}/driver_profiles"
    params = {"id": f"eq.{driver_id}", "select": "*,profiles(full_name,phone,email,avatar_url)"}

    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(url, headers=headers, params=params)
            if resp.status_code != 200:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Error querying Supabase: {resp.text}",
                )
            drivers = resp.json()
            if not drivers:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Driver with ID '{driver_id}' not found.",
                )
            driver = drivers[0]
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to reach Supabase database.",
        ) from exc

    _log_admin_action(db, admin.user_id, "view_driver_detail", target_id=driver_id)
    return driver


@router.post("/kyc-approve/{driver_id}")
def approve_driver_kyc(
    driver_id: str,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    """Approves a driver's KYC credentials in Supabase and issues an in-app notification."""
    base_url, headers = _get_supabase_client()
    now_iso = datetime.now(UTC).isoformat()

    update_payload = {
        # `verified` is the value allowed by the production check constraint.
        "verification_status": "verified",
        "verified_at": now_iso,
    }

    url = f"{base_url}/driver_profiles"

    try:
        # Retries OFF for mutating operations
        with httpx.Client(timeout=10.0) as client:
            response = client.get(url, headers=headers, params={"id": f"eq.{driver_id}", "select": "*"})
            if response.status_code != 200:
                raise HTTPException(status_code=502, detail="Unable to retrieve driver application.")
            rows = response.json()
            if not rows:
                raise HTTPException(status_code=404, detail="Driver application not found.")
            driver = rows[0]
            # France requires the new evidence review and approved launch policy.
            if driver.get("country_code") == "FR":
                raise HTTPException(status_code=409, detail="La validation France nécessite un examen des permis, du véhicule et des règles locales.")
            if driver.get("verification_status") != "pending":
                raise HTTPException(status_code=409, detail="Only pending applications can be approved.")
            details = driver.get("kyc_details") or {}
            vehicle = details.get("vehicle") or {}
            owner = driver.get("user_id")
            paths = [
                ("license", driver.get("license_doc_url")),
                ("aadhaar", details.get("identityDocPath")),
                ("selfie", details.get("selfieDocPath")),
                ("rc", vehicle.get("rcDocPath")),
                ("insurance", vehicle.get("insuranceDocPath")),
            ]
            if not owner or not details.get("declarationsConfirmed") or not details.get("termsVersionAccepted"):
                raise HTTPException(status_code=409, detail="Application declarations are incomplete.")
            try:
                today = datetime.now(UTC).date()
                if date.fromisoformat(details.get("drivingLicenseExpiry", "")) <= today or date.fromisoformat(vehicle.get("insuranceValidUntil", "")) <= today:
                    raise ValueError("Expired")
            except (ValueError, TypeError):
                raise HTTPException(status_code=409, detail="Licence or insurance expiry is missing or invalid.") from None
            for kind, path in paths:
                if not isinstance(path, str) or not path.startswith(f"{owner}/{kind}_") or path.count("/") != 1:
                    raise HTTPException(status_code=409, detail="Required document references are missing or invalid.")
                sign_url = f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/sign/driver-documents/{quote(path, safe='/')}"
                signed = client.post(sign_url, headers=headers, json={"expiresIn": 60})
                if signed.status_code != 200 or not signed.json().get("signedURL"):
                    raise HTTPException(status_code=409, detail="A required private document is unavailable.")
            patch_resp = client.patch(url, headers=headers, params={"id": f"eq.{driver_id}", "verification_status": "eq.pending", "updated_at": f"eq.{driver.get('updated_at')}"}, json=update_payload)
            if patch_resp.status_code not in (200, 204):
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Failed to update driver KYC in Supabase: {patch_resp.text}",
                )
            updated_list = patch_resp.json() if patch_resp.text else []
            if not updated_list:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Driver '{driver_id}' was not found in Supabase.",
                )
            driver = updated_list[0]

            # Insert approval notification for the driver
            notif_payload = {
                "user_id": driver.get("user_id", driver_id),
                "title": "KYC Approved! 🎉",
                "message": "Your driver identity and vehicle documents have been verified. You can now publish carpool rides.",
                "type": "kyc_approved",
                "is_read": False,
            }
            client.post(f"{base_url}/notifications", headers=headers, json=notif_payload)

    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Supabase communication error during driver approval.",
        ) from exc

    _log_admin_action(
        db,
        admin.user_id,
        "approve_driver_kyc",
        target_id=driver_id,
        details={"driver_name": driver.get("full_name")},
    )

    return {
        "success": True,
        "message": f"Driver {driver.get('full_name', driver_id)} successfully approved.",
        "driver": driver,
    }


@router.post("/kyc-reject/{driver_id}")
def reject_driver_kyc(
    driver_id: str,
    payload: RejectDriverRequest,
    db: Session = Depends(get_db),
    admin: AuthenticatedUser = Depends(require_admin),
):
    """Rejects a driver's KYC in Supabase with reason and notifies the driver."""
    base_url, headers = _get_supabase_client()

    update_payload = {
        "verification_status": "rejected",
        # The reason is retained in the audit log below; the live KYC table has
        # no rejection_reason/reviewed_by columns.
    }

    url = f"{base_url}/driver_profiles?id=eq.{driver_id}"

    try:
        with httpx.Client(timeout=10.0) as client:
            patch_resp = client.patch(url, headers=headers, json=update_payload)
            if patch_resp.status_code not in (200, 204):
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Failed to reject driver KYC in Supabase: {patch_resp.text}",
                )
            updated_list = patch_resp.json() if patch_resp.text else []
            if not updated_list:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Driver '{driver_id}' was not found in Supabase.",
                )
            driver = updated_list[0]

            # Insert rejection notification
            notif_payload = {
                "user_id": driver.get("user_id", driver_id),
                "title": "KYC Verification Rejected",
                "message": f"Your verification could not be approved: {payload.reason.strip()}. Please re-upload required documents.",
                "type": "kyc_rejected",
                "is_read": False,
            }
            client.post(f"{base_url}/notifications", headers=headers, json=notif_payload)

    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Supabase communication error during driver rejection.",
        ) from exc

    _log_admin_action(
        db,
        admin.user_id,
        "reject_driver_kyc",
        target_id=driver_id,
        details={"reason": payload.reason.strip()},
    )

    return {
        "success": True,
        "message": f"Driver {driver.get('full_name', driver_id)} rejected with notice.",
        "driver": driver,
    }

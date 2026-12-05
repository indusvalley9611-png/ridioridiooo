"""Restricted review intake for French drivers; never activates publishing."""
import hashlib
import json
from datetime import date, datetime
from typing import Literal
from urllib.parse import quote
from uuid import UUID
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from backend.app.auth import AuthenticatedUser, require_admin
from backend.app.config import settings
from backend.app.services.france_driver_evidence import (
    POLICY_VERSION,
    LicenceEvidence,
    VehicleEvidence,
    licence_issues,
    vehicle_issues,
)

router = APIRouter(prefix="/api/v1/admin/france", tags=["France evidence review"])


class ReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profile_revision: datetime
    licence_issuing_country: str = Field(pattern=r"^[A-Z]{2}$")
    licence_category: str = Field(min_length=1, max_length=10)
    licence_issued_on: date
    licence_card_expires_on: date | None = None
    recognition_until: date
    licence_recognition_confirmed: bool
    licence_restrictions_checked: bool
    foreign_conditions_checked: bool
    # For foreign cases the additional supporting document must be privately stored.
    foreign_evidence_path: str | None = Field(default=None, max_length=255)
    registration_country: str = Field(pattern=r"^[A-Z]{2}$")
    first_registered_on: date
    vehicle_category: str = Field(min_length=1, max_length=10)
    mass_kg: int = Field(strict=True, ge=1, le=10000)
    passenger_capacity: int = Field(strict=True, ge=1, le=8)
    authority_path: str = Field(min_length=1, max_length=255)
    insurance_carpool_checked: bool
    registration_eligible: bool
    private_use_confirmed: bool
    inspection_status: Literal["unreviewed", "not_yet_due", "favourable", "exempt", "unfavourable"]
    inspection_path: str | None = Field(default=None, max_length=255)
    inspection_date: date | None = None
    inspection_until: date | None = None
    exemption_path: str | None = Field(default=None, max_length=255)


def _private_document(client, headers, owner, path, kind):
    if not isinstance(path, str) or not path.startswith(f"{owner}/{kind}_") or path.count("/") != 1:
        raise HTTPException(status_code=409, detail="Référence de justificatif invalide.")
    if not path.lower().endswith((".jpg", ".jpeg", ".png", ".pdf", ".webp")):
        raise HTTPException(status_code=409, detail="Format de justificatif non accepté.")
    response = client.post(
        f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object/sign/driver-documents/{quote(path, safe='/')}",
        headers=headers, json={"expiresIn": 60},
    )
    if response.status_code != 200 or not response.json().get("signedURL"):
        raise HTTPException(status_code=409, detail="Justificatif privé indisponible.")
    return path


@router.post("/driver-evidence/{driver_id}", status_code=201)
def record_review(driver_id: UUID, payload: ReviewInput, admin: AuthenticatedUser = Depends(require_admin)):
    """Record a manual review of the current revision. No KYC status mutation."""
    # Real French identity documents must not enter the new review workflow
    # until the actual processor and international-transfer safeguards are approved.
    if settings.ENVIRONMENT not in {"development", "test", "staging"}:
        raise HTTPException(status_code=503, detail="Revue France indisponible avant validation des garanties de transfert.")
    try:
        reviewer = str(UUID(admin.user_id))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=403, detail="Invalid reviewer identity") from exc
    if not settings.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=503, detail="Review storage unavailable")
    key = settings.SUPABASE_SERVICE_ROLE_KEY.get_secret_value()
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Prefer": "return=representation"}
    base = f"{settings.SUPABASE_URL.rstrip('/')}/rest/v1"
    today = datetime.now(ZoneInfo("Europe/Paris")).date()
    try:
        with httpx.Client(timeout=10.0, follow_redirects=False) as client:
            result = client.get(f"{base}/driver_profiles", headers=headers, params={
                "id": f"eq.{driver_id}", "country_code": "eq.FR", "select": "id,user_id,country_code,updated_at,license_doc_url,kyc_details"
            })
            if result.status_code != 200:
                raise HTTPException(status_code=503, detail="Review profile unavailable")
            rows = result.json()
            if not isinstance(rows, list) or len(rows) != 1 or rows[0].get("country_code") != "FR":
                raise HTTPException(status_code=404, detail="French driver profile not found")
            driver = rows[0]
            owner = str(UUID(driver["user_id"]))
            if owner == reviewer:
                raise HTTPException(status_code=403, detail="A reviewer cannot review their own application")
            revision = datetime.fromisoformat(driver["updated_at"])
            if revision.tzinfo is None or payload.profile_revision.tzinfo is None or revision != payload.profile_revision:
                raise HTTPException(status_code=409, detail="Driver evidence has changed; refresh review")
            details = driver.get("kyc_details") or {}
            vehicle = details.get("vehicle") or {}
            paths = {
                "license": driver.get("license_doc_url"),
                "aadhaar": details.get("identityDocPath"),
                "selfie": details.get("selfieDocPath"),
                "rc": vehicle.get("rcDocPath"),
                "insurance": vehicle.get("insuranceDocPath"),
            }
            for kind, path in paths.items():
                _private_document(client, headers, owner, path, kind)
            authority = _private_document(client, headers, owner, payload.authority_path, "authority")
            if payload.foreign_evidence_path:
                _private_document(client, headers, owner, payload.foreign_evidence_path, "foreign_licence")
            for kind, path in (("inspection", payload.inspection_path), ("exemption", payload.exemption_path)):
                if path:
                    _private_document(client, headers, owner, path, kind)
            insurance_until = date.fromisoformat(vehicle["insuranceValidUntil"])
            licence = LicenceEvidence(
                payload.licence_issuing_country, payload.licence_category, payload.licence_issued_on,
                payload.licence_card_expires_on, payload.recognition_until, paths["license"], reviewer,
                today, payload.licence_recognition_confirmed, payload.licence_restrictions_checked,
                payload.foreign_conditions_checked and bool(payload.foreign_evidence_path),
            )
            auto = VehicleEvidence(
                payload.registration_country, payload.first_registered_on, payload.vehicle_category,
                payload.mass_kg, payload.passenger_capacity, paths["rc"], authority,
                paths["insurance"], insurance_until, payload.insurance_carpool_checked,
                payload.inspection_status, payload.inspection_path, payload.inspection_date,
                payload.inspection_until, payload.exemption_path, reviewer, today,
                payload.registration_eligible, payload.private_use_confirmed,
            )
            issues = licence_issues(licence, today, today) + vehicle_issues(auto, today, today)
            # This hashes the reviewed snapshot and references, NOT document bytes.
            digest = hashlib.sha256(json.dumps({
                "payload": payload.model_dump(mode="json"), "references": paths,
                "revision": revision.isoformat(),
            }, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
            record = {
                "driver_profile_id": str(driver_id), "profile_revision": revision.isoformat(),
                "reviewer_id": reviewer, "policy_version": POLICY_VERSION,
                "outcome": "needs_evidence" if issues else "eligible_for_further_review",
                "licence_issuing_country": payload.licence_issuing_country,
                "recognition_until": payload.recognition_until.isoformat(),
                "insurance_until": insurance_until.isoformat(),
                "inspection_status": payload.inspection_status,
                "inspection_until": payload.inspection_until.isoformat() if payload.inspection_until else None,
                "issue_codes": issues, "evidence_revision": digest,
            }
            saved = client.post(f"{base}/france_driver_evidence_reviews", headers=headers, json=record)
            if saved.status_code != 201:
                raise HTTPException(status_code=409 if saved.status_code == 409 else 503, detail="Review not recorded")
            rows = saved.json()
            if not isinstance(rows, list) or len(rows) != 1 or not rows[0].get("id"):
                raise HTTPException(status_code=503, detail="Review acknowledgement unavailable")
            return {"id": rows[0]["id"], "outcome": record["outcome"], "issue_codes": issues,
                    "publishing_enabled": False}
    except httpx.RequestError as exc:
        raise HTTPException(status_code=503, detail="Review service unavailable") from exc
    except (ValueError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=409, detail="Invalid or incomplete review evidence") from exc

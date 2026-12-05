"""French eligibility evidence checks. Internal draft policy, not government validation.

A reviewed decision must be tied to a particular driver, vehicle and evidence revision.
This module does not authorize publication and is not wired to the approval endpoint.
"""
from dataclasses import dataclass
from datetime import date, timedelta
from enum import StrEnum

POLICY_VERSION = "fr-manual-evidence-v1"
EEA = frozenset(
    "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IS IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE".split()
)


class LicenceRoute(StrEnum):
    FRENCH = "french"
    EEA = "eea"
    FOREIGN = "foreign"


def licence_review_route(issuing_country: str) -> LicenceRoute:
    if (
        not isinstance(issuing_country, str)
        or len(issuing_country) != 2
        or not issuing_country.isascii()
        or not issuing_country.isalpha()
        or issuing_country != issuing_country.upper()
    ):
        raise ValueError("Issuing country must use a two-letter country code")
    if issuing_country == "FR":
        return LicenceRoute.FRENCH
    return LicenceRoute.EEA if issuing_country in EEA else LicenceRoute.FOREIGN


def anniversary(value: date, years: int) -> date:
    """Conservative anniversary for a leap-day first registration."""
    try:
        return value.replace(year=value.year + years)
    except ValueError:
        return value.replace(year=value.year + years, day=28)


@dataclass(frozen=True)
class LicenceEvidence:
    issuing_country: str
    category: str
    issued_on: date
    card_expires_on: date | None
    recognition_expires_on: date
    evidence_ref: str
    reviewer_ref: str
    reviewed_on: date
    eligible_in_france: bool
    restrictions_checked: bool
    foreign_conditions_checked: bool


@dataclass(frozen=True)
class VehicleEvidence:
    registration_country: str
    first_registered_on: date
    category: str
    mass_kg: int
    passenger_capacity: int
    registration_ref: str
    authority_to_use_ref: str
    insurance_ref: str
    insurance_expires_on: date
    insurance_carpool_checked: bool
    inspection_status: str
    inspection_ref: str | None
    inspection_date: date | None
    inspection_expires_on: date | None
    exemption_ref: str | None
    reviewer_ref: str
    reviewed_on: date
    registration_eligible: bool
    private_use_confirmed: bool


def _present(*items: str | None) -> bool:
    return all(isinstance(item, str) and bool(item.strip()) for item in items)


def licence_issues(evidence: LicenceEvidence, today: date, trip_day: date) -> list[str]:
    issues = []
    route = licence_review_route(evidence.issuing_country)
    if not _present(evidence.evidence_ref, evidence.reviewer_ref):
        issues.append("licence_review_evidence_missing")
    if evidence.category != "B" or evidence.restrictions_checked is not True:
        issues.append("licence_category_or_restrictions_unreviewed")
    if not evidence.issued_on <= evidence.reviewed_on <= today <= trip_day:
        issues.append("licence_dates_invalid")
    if evidence.card_expires_on is not None and evidence.card_expires_on < trip_day:
        issues.append("licence_card_expired")
    if evidence.recognition_expires_on < trip_day:
        issues.append("licence_recognition_expired")
    if evidence.eligible_in_france is not True:
        issues.append("licence_eligibility_unconfirmed")
    # EEA licences exchanged from non-EEA licences can also have special conditions.
    if route != LicenceRoute.FRENCH and evidence.foreign_conditions_checked is not True:
        issues.append("foreign_licence_conditions_unreviewed")
    return issues


def vehicle_issues(evidence: VehicleEvidence, today: date, trip_day: date) -> list[str]:
    issues = []
    if not evidence.first_registered_on <= evidence.reviewed_on <= today <= trip_day:
        issues.append("vehicle_dates_invalid")
    if (
        evidence.category != "M1"
        or type(evidence.mass_kg) is not int
        or not 0 < evidence.mass_kg <= 3500
        or type(evidence.passenger_capacity) is not int
        or not 1 <= evidence.passenger_capacity <= 8
    ):
        issues.append("vehicle_outside_supported_category")
    if not _present(
        evidence.registration_ref, evidence.authority_to_use_ref,
        evidence.insurance_ref, evidence.reviewer_ref
    ):
        issues.append("vehicle_review_evidence_missing")
    if evidence.registration_eligible is not True or evidence.private_use_confirmed is not True:
        issues.append("vehicle_registration_or_use_unconfirmed")
    if evidence.insurance_carpool_checked is not True or evidence.insurance_expires_on < trip_day:
        issues.append("insurance_unverified_or_expired")
    if evidence.inspection_status == "exempt":
        if not _present(evidence.exemption_ref):
            issues.append("inspection_exemption_unverified")
    elif evidence.inspection_status == "not_yet_due":
        # Standard French M1 only. Foreign registration requires individual review.
        if evidence.registration_country != "FR" or trip_day >= anniversary(evidence.first_registered_on, 4):
            issues.append("inspection_due_or_manual_review_required")
    elif evidence.inspection_status == "favourable":
        if (
            not _present(evidence.inspection_ref)
            or evidence.inspection_date is None
            or evidence.inspection_expires_on is None
            or not evidence.first_registered_on <= evidence.inspection_date <= evidence.reviewed_on
            or not trip_day <= evidence.inspection_expires_on <= anniversary(evidence.inspection_date, 2)
        ):
            issues.append("inspection_evidence_invalid_or_expired")
    else:
        # Major/critical defects and retest cases require manual handling;
        # YANA draft policy conservatively refuses publication.
        issues.append("inspection_not_favourable")
    return issues


def review_expiring(valid_until: date, today: date) -> bool:
    return today <= valid_until <= today + timedelta(days=30)

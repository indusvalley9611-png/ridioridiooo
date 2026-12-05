"""Tests for the internal manual evidence rules; no real driver records."""
from dataclasses import replace
from datetime import date

import pytest

from backend.app.services.france_driver_evidence import (
    LicenceEvidence,
    LicenceRoute,
    VehicleEvidence,
    anniversary,
    licence_issues,
    licence_review_route,
    review_expiring,
    vehicle_issues,
)

TODAY = date(2026, 12, 5)
TRIP = date(2026, 12, 20)
LICENCE = LicenceEvidence(
    issuing_country="FR", category="B", issued_on=date(2020, 1, 1),
    card_expires_on=date(2035, 1, 1), recognition_expires_on=date(2027, 1, 1),
    evidence_ref="fixture-licence", reviewer_ref="fixture-reviewer",
    reviewed_on=TODAY, eligible_in_france=True, restrictions_checked=True,
    foreign_conditions_checked=False,
)
VEHICLE = VehicleEvidence(
    registration_country="FR", first_registered_on=date(2020, 1, 1),
    category="M1", mass_kg=1800, passenger_capacity=4,
    registration_ref="fixture-reg", authority_to_use_ref="fixture-owner",
    insurance_ref="fixture-policy", insurance_expires_on=date(2027, 1, 1),
    insurance_carpool_checked=True, inspection_status="favourable",
    inspection_ref="fixture-inspection", inspection_date=date(2026, 1, 1),
    inspection_expires_on=date(2028, 1, 1), exemption_ref=None,
    reviewer_ref="fixture-reviewer", reviewed_on=TODAY,
    registration_eligible=True, private_use_confirmed=True,
)


@pytest.mark.parametrize(("country", "route"), [
    ("FR", LicenceRoute.FRENCH), ("DE", LicenceRoute.EEA),
    ("NO", LicenceRoute.EEA), ("GB", LicenceRoute.FOREIGN),
    ("IN", LicenceRoute.FOREIGN), ("CH", LicenceRoute.FOREIGN),
])
def test_licence_review_routing(country, route):
    assert licence_review_route(country) == route


@pytest.mark.parametrize("country", ["", "fr", "FRA", "12", "éé", None])
def test_invalid_country(country):
    with pytest.raises(ValueError):
        licence_review_route(country)


def test_french_licence_complete_review():
    assert licence_issues(LICENCE, TODAY, TRIP) == []
    assert licence_issues(replace(LICENCE, card_expires_on=None), TODAY, TRIP) == []


@pytest.mark.parametrize("country", ["DE", "GB", "IN"])
def test_foreign_conditions_need_review(country):
    foreign = replace(LICENCE, issuing_country=country)
    assert "foreign_licence_conditions_unreviewed" in licence_issues(foreign, TODAY, TRIP)
    assert licence_issues(replace(foreign, foreign_conditions_checked=True), TODAY, TRIP) == []


@pytest.mark.parametrize(("field", "value", "issue"), [
    ("recognition_expires_on", TODAY, "licence_recognition_expired"),
    ("card_expires_on", TODAY, "licence_card_expired"),
    ("eligible_in_france", False, "licence_eligibility_unconfirmed"),
    ("category", "A", "licence_category_or_restrictions_unreviewed"),
    ("reviewer_ref", "", "licence_review_evidence_missing"),
    ("reviewed_on", TRIP, "licence_dates_invalid"),
])
def test_licence_missing_or_invalid_evidence(field, value, issue):
    assert issue in licence_issues(replace(LICENCE, **{field: value}), TODAY, TRIP)


def test_favourable_vehicle():
    assert vehicle_issues(VEHICLE, TODAY, TRIP) == []


@pytest.mark.parametrize(("field", "value", "issue"), [
    ("insurance_carpool_checked", False, "insurance_unverified_or_expired"),
    ("insurance_expires_on", TODAY, "insurance_unverified_or_expired"),
    ("inspection_expires_on", TODAY, "inspection_evidence_invalid_or_expired"),
    ("inspection_expires_on", date(2030, 1, 1), "inspection_evidence_invalid_or_expired"),
    ("inspection_ref", None, "inspection_evidence_invalid_or_expired"),
    ("inspection_status", "critical", "inspection_not_favourable"),
    ("mass_kg", 4000, "vehicle_outside_supported_category"),
    ("authority_to_use_ref", "", "vehicle_review_evidence_missing"),
    ("private_use_confirmed", False, "vehicle_registration_or_use_unconfirmed"),
    ("registration_eligible", False, "vehicle_registration_or_use_unconfirmed"),
])
def test_vehicle_invalid_evidence(field, value, issue):
    assert issue in vehicle_issues(replace(VEHICLE, **{field: value}), TODAY, TRIP)


def test_first_inspection_due_on_trip_date():
    new_car = replace(VEHICLE, first_registered_on=date(2023, 1, 1), inspection_status="not_yet_due")
    assert vehicle_issues(new_car, TODAY, TRIP) == []
    assert "inspection_due_or_manual_review_required" in vehicle_issues(
        new_car, TODAY, date(2027, 1, 1)
    )
    foreign_car = replace(new_car, registration_country="DE")
    assert "inspection_due_or_manual_review_required" in vehicle_issues(foreign_car, TODAY, TRIP)


def test_exemption_requires_reviewed_evidence():
    exempt = replace(VEHICLE, inspection_status="exempt")
    assert "inspection_exemption_unverified" in vehicle_issues(exempt, TODAY, TRIP)
    assert vehicle_issues(replace(exempt, exemption_ref="fixture-exemption"), TODAY, TRIP) == []


def test_anniversary_and_renewal():
    assert anniversary(date(2024, 2, 29), 2) == date(2026, 2, 28)
    assert review_expiring(TRIP, TODAY)
    assert not review_expiring(date(2027, 5, 1), TODAY)
    assert not review_expiring(date(2020, 1, 1), TODAY)

"""Admin-only French review intake tests using synthetic documents."""
from datetime import date, timedelta
from unittest.mock import MagicMock, patch

import pytest

from backend.app.config import settings

from backend.tests.conftest import create_test_token

DRIVER = "11111111-1111-4111-8111-111111111111"
OWNER = "22222222-2222-4222-8222-222222222222"
REVIEWER = "33333333-3333-4333-8333-333333333333"
REVISION = "2026-12-05T12:00:00+00:00"
URL = f"/api/v1/admin/france/driver-evidence/{DRIVER}"


@pytest.fixture(autouse=True)
def use_isolated_staging_environment(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "staging")


def headers():
    token = create_test_token(sub=REVIEWER, app_metadata={"role": "admin"})
    return {"Authorization": f"Bearer {token}"}


def payload():
    return {
        "profile_revision": REVISION, "licence_issuing_country": "FR",
        "licence_category": "B", "licence_issued_on": "2020-01-01",
        "recognition_until": (date.today() + timedelta(days=365)).isoformat(),
        "licence_recognition_confirmed": True, "licence_restrictions_checked": True,
        "foreign_conditions_checked": False, "registration_country": "FR",
        "first_registered_on": date.today().isoformat(), "vehicle_category": "M1",
        "mass_kg": 1800, "passenger_capacity": 3, "authority_path": f"{OWNER}/authority_fixture.pdf",
        "insurance_carpool_checked": True, "registration_eligible": True,
        "private_use_confirmed": True, "inspection_status": "not_yet_due",
    }


def driver():
    return {
        "id": DRIVER, "user_id": OWNER, "country_code": "FR", "updated_at": REVISION,
        "license_doc_url": f"{OWNER}/license_fixture.pdf",
        "kyc_details": {
            "identityDocPath": f"{OWNER}/aadhaar_fixture.pdf",
            "selfieDocPath": f"{OWNER}/selfie_fixture.jpg",
            "vehicle": {
                "rcDocPath": f"{OWNER}/rc_fixture.pdf",
                "insuranceDocPath": f"{OWNER}/insurance_fixture.pdf",
                "insuranceValidUntil": (date.today() + timedelta(days=365)).isoformat(),
            },
        },
    }


def setup_client(mock_cls, row):
    upstream = mock_cls.return_value.__enter__.return_value
    upstream.get.return_value = MagicMock(status_code=200, json=lambda: [row])
    upstream.post.side_effect = lambda url, **kwargs: (
        MagicMock(status_code=201, json=lambda: [{"id": DRIVER}])
        if url.endswith("/france_driver_evidence_reviews")
        else MagicMock(status_code=200, json=lambda: {"signedURL": "/fixture"})
    )
    return upstream


def test_non_admin_cannot_record_review(client, auth_headers):
    assert client.post(URL, json=payload(), headers=auth_headers).status_code == 403


@patch("backend.app.routers.france_review.httpx.Client")
def test_review_recorded_without_activation(mock_cls, client):
    upstream = setup_client(mock_cls, driver())
    response = client.post(URL, json=payload(), headers=headers())
    assert response.status_code == 201
    assert response.json()["outcome"] == "eligible_for_further_review"
    assert response.json()["publishing_enabled"] is False
    record = upstream.post.call_args.kwargs["json"]
    assert record["reviewer_id"] == REVIEWER
    assert len(record["evidence_revision"]) == 64
    assert "license_doc_url" not in record
    upstream.patch.assert_not_called()


@patch("backend.app.routers.france_review.httpx.Client")
def test_foreign_unreviewed_conditions_not_eligible(mock_cls, client):
    setup_client(mock_cls, driver())
    data = payload()
    data["licence_issuing_country"] = "IN"
    response = client.post(URL, json=data, headers=headers())
    assert response.status_code == 201
    assert response.json()["outcome"] == "needs_evidence"
    assert "foreign_licence_conditions_unreviewed" in response.json()["issue_codes"]


@patch("backend.app.routers.france_review.httpx.Client")
def test_stale_or_cross_user_document_rejected(mock_cls, client):
    upstream = setup_client(mock_cls, driver())
    data = payload()
    data["profile_revision"] = "2020-01-01T00:00:00Z"
    assert client.post(URL, json=data, headers=headers()).status_code == 409
    upstream.post.assert_not_called()
    data = payload()
    data["authority_path"] = f"{REVIEWER}/authority_other.pdf"
    assert client.post(URL, json=data, headers=headers()).status_code == 409
    assert all(not call.args[0].endswith("/france_driver_evidence_reviews") for call in upstream.post.call_args_list)


@patch("backend.app.routers.france_review.httpx.Client")
def test_self_review_forbidden(mock_cls, client):
    row = driver()
    row["user_id"] = REVIEWER
    upstream = setup_client(mock_cls, row)
    assert client.post(URL, json=payload(), headers=headers()).status_code == 403
    upstream.post.assert_not_called()


@patch("backend.app.routers.france_review.httpx.Client")
def test_storage_failure_does_not_report_success(mock_cls, client):
    upstream = setup_client(mock_cls, driver())
    upstream.post.side_effect = lambda url, **kwargs: (
        MagicMock(status_code=500) if url.endswith("/france_driver_evidence_reviews")
        else MagicMock(status_code=200, json=lambda: {"signedURL": "/fixture"})
    )
    assert client.post(URL, json=payload(), headers=headers()).status_code == 503

@patch("backend.app.routers.france_review.httpx.Client")
def test_production_evidence_intake_remains_closed(mock_cls, client, monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    response = client.post(URL, json=payload(), headers=headers())
    assert response.status_code == 503
    mock_cls.assert_not_called()


def test_development_evidence_intake_remains_closed(mock_cls, client, monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "development")
    response = client.post(URL, json=payload(), headers=headers())
    assert response.status_code == 503
    mock_cls.assert_not_called()

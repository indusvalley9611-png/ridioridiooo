from unittest.mock import MagicMock

from backend.app.routers import france_carpool as france


def test_payout_onboarding_is_unavailable_while_connect_is_unreviewed(monkeypatch):
    """The launch gate must not create a live connected account or account link."""
    user = MagicMock(customer_id="driver-1")
    monkeypatch.setattr(france.settings, "FRANCE_CONNECT_PAYOUTS_ENABLED", True)

    try:
        france.start_driver_payout_onboarding(user)
    except france.HTTPException as exc:
        assert exc.status_code == 503
        assert "validation" in exc.detail
    else:
        raise AssertionError("Unreviewed Stripe Connect onboarding must fail closed")

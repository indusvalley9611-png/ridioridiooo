from unittest.mock import MagicMock, patch

import pytest

from backend.app.routers import france_carpool as france


@pytest.mark.parametrize("existing", [True, False])
def test_onboarding_reuses_or_creates_driver_account(existing):
    user = MagicMock(customer_id="driver-1")
    with (
        patch.object(france, "_get_stripe_key", return_value="sk_test_fixture"),
        patch.object(france, "_get_supabase_headers", return_value={}),
        patch.object(france.httpx, "Client") as http,
        patch.object(france.stripe.Account, "create") as create,
        patch.object(france.stripe.AccountLink, "create") as link,
    ):
        client = http.return_value.__enter__.return_value
        profile = MagicMock()
        profile.json.return_value = [{"id": "profile-1", "verification_status": "approved"}]
        mapping = MagicMock()
        mapping.json.return_value = [{"stripe_account_id": "acct_driver"}] if existing else []
        client.get.side_effect = [profile, mapping]
        create.return_value.id = "acct_driver"
        link.return_value.url = "https://connect.stripe.com/setup/example"
        result = france.start_driver_payout_onboarding(user)
        assert result == {"url": link.return_value.url}
        assert link.call_args.kwargs["account"] == "acct_driver"
        assert create.call_count == int(not existing)
        assert client.post.call_count == int(not existing)

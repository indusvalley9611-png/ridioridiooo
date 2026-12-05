"""Tests for isolated Connect request construction; never calls Stripe."""
import pytest

from backend.app.services.france_connect import (
    BookingPayment,
    build_payment_intent,
    build_transfer,
    refund_allocation,
    require_eligible_account,
    require_sandbox_configuration,
    verify_paid_intent,
)

BOOKING = BookingPayment(
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    "acct_fixture",
    2000,
)


def paid_intent():
    return {
        "id": "pi_fixture",
        "status": "succeeded",
        "livemode": False,
        "currency": "eur",
        "amount": 2000,
        "amount_received": 2000,
        "transfer_group": BOOKING.group,
        "metadata": BOOKING.metadata,
        "latest_charge": "ch_fixture",
    }


def eligible_account():
    return {
        "id": BOOKING.connected_account,
        "country": "FR",
        "details_submitted": True,
        "payouts_enabled": True,
        "capabilities": {"transfers": "active"},
        "requirements": {"disabled_reason": None},
    }


def test_full_payment_and_allocation():
    params, options = build_payment_intent(BOOKING)
    assert params["amount"] == 2000
    assert params["currency"] == "eur"
    assert BOOKING.fee_cents == 200
    assert BOOKING.driver_cents == 1800
    assert params["transfer_group"] == BOOKING.group
    assert params["metadata"] == BOOKING.metadata
    assert build_payment_intent(BOOKING) == (params, options)
    transfer, transfer_options = build_transfer(
        BOOKING, "pi_fixture", paid_intent(), eligible_account(), True, False, 0
    )
    assert transfer["amount"] == 1800
    assert transfer["destination"] == BOOKING.connected_account
    assert transfer["source_transaction"] == "ch_fixture"
    assert transfer_options["idempotency_key"] != options["idempotency_key"]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("id", "pi_wrong"),
        ("status", "processing"),
        ("livemode", True),
        ("currency", "inr"),
        ("amount", 200),
        ("amount_received", 200),
        ("transfer_group", "other"),
        ("metadata", {}),
        ("latest_charge", ""),
    ],
)
def test_reject_mismatched_payment(field, value):
    intent = paid_intent()
    intent[field] = value
    with pytest.raises(ValueError):
        verify_paid_intent(BOOKING, "pi_fixture", intent)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("country", "IN"),
        ("id", "acct_wrong"),
        ("details_submitted", False),
        ("payouts_enabled", False),
        ("capabilities", {"transfers": "inactive"}),
        ("requirements", {"disabled_reason": "requirements.past_due"}),
    ],
)
def test_reject_unready_account(field, value):
    account = eligible_account()
    account[field] = value
    with pytest.raises(ValueError):
        require_eligible_account(BOOKING, account)


@pytest.mark.parametrize(
    ("completed", "disputed", "refund"),
    [(False, False, 0), (True, True, 0), (True, False, 1)],
)
def test_transfer_remains_blocked(completed, disputed, refund):
    with pytest.raises(ValueError):
        build_transfer(
            BOOKING, "pi_fixture", paid_intent(), eligible_account(), completed, disputed, refund
        )


def test_sandbox_only():
    fake_test_prefix = "sk_" + "test_" + "fixture"
    require_sandbox_configuration("test", fake_test_prefix)
    with pytest.raises(ValueError):
        require_sandbox_configuration("production", fake_test_prefix)
    with pytest.raises(ValueError):
        require_sandbox_configuration("test", "sk_" + "live_" + "fixture")


def test_partial_refunds_conserve_money_without_rounding_drift():
    for total in range(50, 501):
        booking = BookingPayment(BOOKING.booking_id, BOOKING.driver_id, BOOKING.connected_account, total)
        fee_reversed = driver_reversed = 0
        for prior in range(total):
            fee, driver = refund_allocation(booking, prior, 1)
            assert fee >= 0 and driver >= 0 and fee + driver == 1
            fee_reversed += fee
            driver_reversed += driver
        assert fee_reversed == booking.fee_cents
        assert driver_reversed == booking.driver_cents
    with pytest.raises(ValueError):
        refund_allocation(BOOKING, 1999, 2)
    with pytest.raises(ValueError):
        refund_allocation(BOOKING, 0, 0)

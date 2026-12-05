"""Synthetic accounting scenarios; no actual transaction or Stripe calls."""
from datetime import UTC, datetime

import pytest

from backend.app.services.france_accounting import JournalEntry, monthly_movements, reconcile
from backend.app.services.france_connect import BookingPayment

BOOKING = BookingPayment(
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222", "acct_fixture", 2000,
)
NOW = datetime(2026, 12, 5, tzinfo=UTC)


def entry(kind, cents, suffix="a", when=NOW):
    return JournalEntry(f"evt_{kind}_{suffix}", f"obj_{kind}_{suffix}", kind, cents, when)


def test_capture_and_transfer_are_distinct():
    report = reconcile(BOOKING, [entry("capture", 2000), entry("processing_fee", 65)])
    assert report.actual_driver_net_transferred_cents == 0
    assert report.driver_balance_cents == 1800
    assert report.gross_platform_fee_after_refunds_cents == 200
    assert report.platform_cash_movement_cents == 1935
    report = reconcile(BOOKING, [entry("capture", 2000), entry("transfer", 1800), entry("processing_fee", 65)])
    assert report.driver_balance_cents == 0
    assert report.platform_cash_movement_cents == 135


def test_refund_and_transfer_reversal():
    history = [entry("capture", 2000), entry("transfer", 1800), entry("refund", 500)]
    report = reconcile(BOOKING, history)
    assert report.gross_platform_fee_after_refunds_cents == 150
    assert report.driver_balance_cents == -450
    assert "driver_overallocated_after_refund" in report.issues
    report = reconcile(BOOKING, history + [entry("transfer_reversal", 450)])
    assert report.driver_balance_cents == 0
    assert report.platform_cash_movement_cents == 150
    assert not report.issues


def test_full_refund_and_dispute():
    history = [entry("capture", 2000), entry("transfer", 1800), entry("refund", 2000)]
    report = reconcile(BOOKING, history)
    assert "fully_refunded_transfer_not_reversed" in report.issues
    report = reconcile(BOOKING, [entry("capture", 2000), entry("dispute_debit", 2000)])
    assert "dispute_requires_review" in report.issues
    report = reconcile(BOOKING, [entry("capture", 2000), entry("dispute_debit", 2000), entry("dispute_credit", 2000)])
    assert not report.issues


@pytest.mark.parametrize("history", [
    [entry("capture", 100)],
    [entry("refund", 1)],
    [entry("capture", 2000), entry("refund", 2001)],
    [entry("capture", 2000), entry("transfer", 1900)],
    [entry("capture", 2000), entry("transfer_reversal", 1)],
    [entry("capture", 2000), entry("dispute_credit", 1)],
    [entry("capture", 2000), entry("capture", 2000, "b")],
    [entry("capture", 2000), entry("dispute_debit", 2001)],
    [entry("capture", 2000), entry("refund", 1), entry("refund", 1)],
])
def test_invalid_history_fails_closed(history):
    with pytest.raises(ValueError):
        reconcile(BOOKING, history)


def test_paris_month_boundary_and_duplicate():
    before_midnight_utc = datetime(2026, 11, 30, 23, 30, tzinfo=UTC)
    capture = entry("capture", 2000, when=before_midnight_utc)
    refund = entry("refund", 500, when=datetime(2027, 1, 1, tzinfo=UTC))
    assert monthly_movements([capture, refund], 2026, 12)["capture"] == 2000
    assert monthly_movements([capture, refund], 2026, 12)["refund"] == 0
    assert monthly_movements([capture, refund], 2027, 1)["refund"] == 500
    with pytest.raises(ValueError):
        monthly_movements([capture, capture], 2026, 12)
    with pytest.raises(ValueError):
        monthly_movements([], 2026, 13)


def test_reject_invalid_entries():
    with pytest.raises(ValueError):
        entry("unknown", 10)
    with pytest.raises(ValueError):
        entry("capture", 0)
    with pytest.raises(ValueError):
        entry("capture", 10, when=datetime(2026, 12, 5))
    with pytest.raises(ValueError):
        JournalEntry("bad", "obj", "capture", 10, NOW)

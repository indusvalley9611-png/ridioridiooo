"""Sandbox journal reconciliation. This is operational accounting, not a statutory return.

Inputs must come from the restricted, verified-provider journal. Expected driver
allocation is not a transfer. Net platform cash is not accounting profit.
"""
from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from backend.app.services.france_connect import BookingPayment

ENTRY_TYPES = frozenset({
    "capture", "refund", "transfer", "transfer_reversal", "processing_fee",
    "dispute_debit", "dispute_credit",
})


@dataclass(frozen=True)
class JournalEntry:
    provider_event_id: str
    provider_object_id: str
    entry_type: str
    amount_cents: int
    occurred_at: datetime

    def __post_init__(self):
        if self.entry_type not in ENTRY_TYPES:
            raise ValueError("Unknown journal entry")
        if type(self.amount_cents) is not int or not 1 <= self.amount_cents <= 1_000_000:
            raise ValueError("Invalid journal amount")
        if not self.provider_event_id.startswith("evt_") or not self.provider_object_id:
            raise ValueError("Missing provider identity")
        if self.occurred_at.tzinfo is None or self.occurred_at.utcoffset() is None:
            raise ValueError("Provider timestamp must be timezone aware")


@dataclass(frozen=True)
class Reconciliation:
    captured_cents: int
    refunded_cents: int
    transferred_cents: int
    transfer_reversed_cents: int
    processing_fee_cents: int
    dispute_debit_cents: int
    dispute_credit_cents: int
    expected_driver_after_refunds_cents: int
    actual_driver_net_transferred_cents: int
    driver_balance_cents: int
    gross_platform_fee_after_refunds_cents: int
    platform_cash_movement_cents: int
    issues: tuple[str, ...]


def reconcile(booking: BookingPayment, entries: list[JournalEntry]) -> Reconciliation:
    totals = dict.fromkeys(ENTRY_TYPES, 0)
    events = set()
    objects = set()
    counts = dict.fromkeys(ENTRY_TYPES, 0)
    for entry in entries:
        event_key = (entry.provider_event_id, entry.entry_type)
        object_key = (entry.provider_object_id, entry.entry_type)
        if event_key in events or object_key in objects:
            raise ValueError("Duplicate journal event or object")
        events.add(event_key)
        objects.add(object_key)
        totals[entry.entry_type] += entry.amount_cents
        counts[entry.entry_type] += 1
    capture = totals["capture"]
    refund = totals["refund"]
    transfer = totals["transfer"]
    reversal = totals["transfer_reversal"]
    fees = totals["processing_fee"]
    debit = totals["dispute_debit"]
    credit = totals["dispute_credit"]
    if counts["capture"] > 1 or capture not in (0, booking.gross_cents):
        raise ValueError("Captured amount does not match booking")
    if counts["transfer"] > 1 or transfer > booking.driver_cents:
        raise ValueError("Unexpected transfer")
    if refund > capture or reversal > transfer or credit > debit:
        raise ValueError("Refund, reversal or dispute credit exceeds underlying movement")
    if not capture and (transfer or refund or debit or credit or fees):
        raise ValueError("Financial movements without capture")
    if debit > capture:
        raise ValueError("Dispute principal exceeds capture")
    captured_fee = booking.fee_cents if capture else 0
    fee_refunded = (refund + 5) // 10
    expected_driver = capture - refund - captured_fee + fee_refunded
    actual_driver = transfer - reversal
    issues = []
    if actual_driver > expected_driver:
        issues.append("driver_overallocated_after_refund")
    if debit != credit:
        issues.append("dispute_requires_review")
    if capture and capture == refund and actual_driver:
        issues.append("fully_refunded_transfer_not_reversed")
    return Reconciliation(
        capture, refund, transfer, reversal, fees, debit, credit,
        expected_driver, actual_driver, expected_driver - actual_driver,
        captured_fee - fee_refunded,
        capture - refund - transfer + reversal - fees - debit + credit,
        tuple(issues),
    )


def monthly_movements(entries: list[JournalEntry], year: int, month: int) -> dict[str, int]:
    """Paris calendar-month movements, not profit or a VAT calculation.

    Caller must reconcile the complete booking histories before aggregating.
    A later refund belongs to its actual movement month, not the capture month.
    """
    if type(year) is not int or not 2000 <= year <= 2100 or type(month) is not int or not 1 <= month <= 12:
        raise ValueError("Invalid reporting period")
    zone = ZoneInfo("Europe/Paris")
    totals = dict.fromkeys(ENTRY_TYPES, 0)
    seen_events = set()
    seen_objects = set()
    for entry in entries:
        event_key = (entry.provider_event_id, entry.entry_type)
        object_key = (entry.provider_object_id, entry.entry_type)
        if event_key in seen_events or object_key in seen_objects:
            raise ValueError("Duplicate journal entry")
        seen_events.add(event_key)
        seen_objects.add(object_key)
        local = entry.occurred_at.astimezone(zone)
        if (local.year, local.month) == (year, month):
            totals[entry.entry_type] += entry.amount_cents
    return totals

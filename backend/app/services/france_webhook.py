"""Verify signed Stripe sandbox events before proposing append-only journal entries.

No HTTP route, Stripe API call, database write, or production activation is provided.
The caller must load persisted identifiers and amounts under a transaction lock,
deduplicate both event and object IDs, and commit the journal before acknowledging.
"""
from datetime import UTC, datetime

import stripe

from backend.app.services.france_accounting import JournalEntry
from backend.app.services.france_connect import (
    BookingPayment,
    _cents,
    _stripe_id,
    verify_paid_intent,
)


def _verified_event(raw_body: bytes, signature: str, secret: str, environment: str):
    if environment not in {"test", "development"}:
        raise ValueError("Sandbox webhook only")
    if not isinstance(secret, str) or not secret.startswith("whsec_") or len(secret) <= 6:
        raise ValueError("Webhook signing secret required")
    if not isinstance(raw_body, bytes) or not 0 < len(raw_body) <= 1_048_576:
        raise ValueError("Invalid webhook payload size")
    if not isinstance(signature, str) or not signature:
        raise ValueError("Webhook signature required")
    try:
        signed_event = stripe.Webhook.construct_event(raw_body, signature, secret, tolerance=300)
        event = signed_event.to_dict()
    except (ValueError, stripe.SignatureVerificationError):
        raise ValueError("Invalid webhook signature or payload") from None
    if (
        event.get("object") != "event"
        or event.get("livemode") is not False
        or event.get("account") is not None
        or event.get("context") is not None
    ):
        raise ValueError("Expected a sandbox platform event")
    event_id = _stripe_id(event.get("id"), "evt_")
    created = event.get("created")
    if type(created) is not int or not 0 < created <= 253402300799:
        raise ValueError("Invalid provider timestamp")
    data = event.get("data")
    obj = data.get("object") if hasattr(data, "get") else None
    if not hasattr(obj, "get"):
        raise ValueError("Missing provider object")
    return event, event_id, datetime.fromtimestamp(created, tz=UTC), obj


def capture_entry(
    booking: BookingPayment,
    stored_intent_id: str,
    raw_body: bytes,
    signature: str,
    secret: str,
    environment: str,
) -> JournalEntry:
    """Accept only a signed successful full-charge event for the persisted intent."""
    event, event_id, occurred_at, obj = _verified_event(
        raw_body, signature, secret, environment
    )
    if event.get("type") != "payment_intent.succeeded" or obj.get("object") != "payment_intent":
        raise ValueError("Not a successful payment intent event")
    charge = verify_paid_intent(booking, stored_intent_id, obj)
    return JournalEntry(event_id, charge, "capture", booking.gross_cents, occurred_at)


def refund_entry(
    booking: BookingPayment,
    stored_intent_id: str,
    stored_charge_id: str,
    stored_refund_id: str,
    reserved_refund_cents: int,
    raw_body: bytes,
    signature: str,
    secret: str,
    environment: str,
) -> JournalEntry:
    """Accept a succeeded refund only for a previously reserved, identified operation.

    A pending refund, unknown provider ID, or mismatched amount cannot be journaled.
    Cumulative limits and duplicate checks still belong to the locked persistence layer.
    """
    _stripe_id(stored_intent_id, "pi_")
    _stripe_id(stored_charge_id, "ch_")
    _stripe_id(stored_refund_id, "re_")
    if not 0 < _cents(reserved_refund_cents) <= booking.gross_cents:
        raise ValueError("Invalid reserved refund amount")
    event, event_id, occurred_at, obj = _verified_event(
        raw_body, signature, secret, environment
    )
    if (
        event.get("type") not in {"refund.created", "refund.updated"}
        or obj.get("object") != "refund"
        or obj.get("id") != stored_refund_id
        or obj.get("charge") != stored_charge_id
        or obj.get("payment_intent") != stored_intent_id
        or obj.get("status") != "succeeded"
        or obj.get("currency") != "eur"
        or type(obj.get("amount")) is not int
        or obj.get("amount") != reserved_refund_cents
    ):
        raise ValueError("Refund does not match the persisted operation")
    return JournalEntry(event_id, stored_refund_id, "refund", reserved_refund_cents, occurred_at)

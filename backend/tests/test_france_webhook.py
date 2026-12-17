"""Signed synthetic Stripe fixtures. No provider calls, credentials or real money."""
import hashlib
import hmac
import json
import time

import pytest

from backend.app.services.france_connect import BookingPayment
from backend.app.services.france_webhook import capture_entry, refund_entry

SECRET = "whsec_" + "syntheticfixture"
BOOKING = BookingPayment(
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    "acct_fixture",
    2000,
)


def event(kind="payment_intent.succeeded"):
    obj = {
        "object": "payment_intent",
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
    if kind.startswith("refund."):
        obj = {
            "object": "refund",
            "id": "re_fixture",
            "charge": "ch_fixture",
            "payment_intent": "pi_fixture",
            "status": "succeeded",
            "currency": "eur",
            "amount": 500,
        }
    return {
        "object": "event",
        "id": "evt_fixture",
        "type": kind,
        "livemode": False,
        "created": int(time.time()),
        "data": {"object": obj},
    }


def sign(payload, age=0):
    raw = json.dumps(payload, separators=(",", ":")).encode()
    ts = int(time.time()) - age
    digest = hmac.new(SECRET.encode(), str(ts).encode() + b"." + raw, hashlib.sha256).hexdigest()
    return raw, f"t={ts},v1={digest}"


def capture(payload, environment="test"):
    raw, signature = sign(payload)
    return capture_entry(BOOKING, "pi_fixture", raw, signature, SECRET, environment)


def refund(payload):
    raw, signature = sign(payload)
    return refund_entry(
        BOOKING, "pi_fixture", "ch_fixture", "re_fixture", 500,
        raw, signature, SECRET, "test",
    )


def test_signed_capture():
    payload = event()
    entry = capture(payload)
    assert entry.provider_object_id == "ch_fixture"
    assert entry.provider_event_id == "evt_fixture"
    assert entry.amount_cents == 2000
    assert entry.entry_type == "capture"
    assert entry.occurred_at.timestamp() == payload["created"]


@pytest.mark.parametrize("field,value", [
    ("livemode", True),
    ("livemode", None),
    ("account", "acct_other"),
    ("context", "other"),
    ("id", "evt_bad-id"),
    ("created", False),
    ("type", "payment_intent.processing"),
])
def test_reject_invalid_event(field, value):
    payload = event()
    payload[field] = value
    with pytest.raises(ValueError):
        capture(payload)


@pytest.mark.parametrize("field,value", [
    ("id", "pi_other"),
    ("amount", 1999),
    ("amount_received", 1999),
    ("currency", "inr"),
    ("status", "processing"),
    ("transfer_group", "other"),
    ("metadata", {}),
    ("latest_charge", None),
    ("livemode", True),
])
def test_reject_mismatched_payment(field, value):
    payload = event()
    payload["data"]["object"][field] = value
    with pytest.raises(ValueError):
        capture(payload)


def test_reject_tampered_and_stale_signatures_and_production():
    raw, signature = sign(event())
    with pytest.raises(ValueError):
        capture_entry(BOOKING, "pi_fixture", raw + b" ", signature, SECRET, "test")
    raw, signature = sign(event(), age=600)
    with pytest.raises(ValueError):
        capture_entry(BOOKING, "pi_fixture", raw, signature, SECRET, "test")
    with pytest.raises(ValueError):
        capture(event(), "production")


@pytest.mark.parametrize("kind", ["refund.created", "refund.updated"])
def test_signed_successful_refund(kind):
    entry = refund(event(kind))
    assert entry.entry_type == "refund"
    assert entry.provider_object_id == "re_fixture"
    assert entry.amount_cents == 500


@pytest.mark.parametrize("field,value", [
    ("status", "pending"),
    ("status", "failed"),
    ("id", "re_other"),
    ("charge", "ch_other"),
    ("payment_intent", "pi_other"),
    ("currency", "inr"),
    ("amount", 499),
    ("amount", True),
])
def test_reject_unconfirmed_or_mismatched_refund(field, value):
    payload = event("refund.updated")
    payload["data"]["object"][field] = value
    with pytest.raises(ValueError):
        refund(payload)


def test_refund_must_not_exceed_booking():
    raw, signature = sign(event("refund.updated"))
    with pytest.raises(ValueError):
        refund_entry(
            BOOKING, "pi_fixture", "ch_fixture", "re_fixture", 2001,
            raw, signature, SECRET, "test",
        )

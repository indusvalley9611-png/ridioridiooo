"""Unwired Stripe Connect request/verification primitives for sandbox integration.

No API calls or public routes are provided here. A future transaction service must
load booking, driver ownership and amount from locked server-side records, persist
idempotency/reconciliation state, and check approved Connect and tax configuration.
"""
from dataclasses import dataclass
from uuid import UUID

MAX_GROSS_CENTS = 1_000_000


def _uuid(value: str) -> str:
    if not isinstance(value, str):
        raise ValueError("Invalid internal record identifier")
    return str(UUID(value))


def _stripe_id(value: str, prefix: str) -> str:
    if (
        not isinstance(value, str)
        or not value.startswith(prefix)
        or not 1 <= len(value.removeprefix(prefix)) <= 128
        or not value.removeprefix(prefix).isascii()
        or not value.removeprefix(prefix).isalnum()
    ):
        raise ValueError("Invalid Stripe record identifier")
    return value


def _cents(value: int) -> int:
    if type(value) is not int or not 0 <= value <= MAX_GROSS_CENTS:
        raise ValueError("Invalid amount")
    return value


@dataclass(frozen=True)
class BookingPayment:
    """Server-owned snapshot; never instantiate using untrusted checkout input."""
    booking_id: str
    driver_id: str
    connected_account: str
    gross_cents: int

    def __post_init__(self):
        object.__setattr__(self, "booking_id", _uuid(self.booking_id))
        object.__setattr__(self, "driver_id", _uuid(self.driver_id))
        _stripe_id(self.connected_account, "acct_")
        _cents(self.gross_cents)
        if self.gross_cents < 50:
            raise ValueError("Below conservative minimum charge; use approved zero-cost path")

    @property
    def fee_cents(self) -> int:
        return (self.gross_cents + 5) // 10

    @property
    def driver_cents(self) -> int:
        return self.gross_cents - self.fee_cents

    @property
    def group(self) -> str:
        return f"yana-fr-{self.booking_id}"

    @property
    def metadata(self) -> dict[str, str]:
        return {"booking_id": self.booking_id, "market": "FR", "model": "full-charge-v1"}


def require_sandbox_configuration(environment: str, secret_key: str) -> None:
    """Even a future caller cannot use a live key through the proposed sandbox adapter."""
    if environment not in {"test", "development"} or not secret_key.startswith("sk_test_"):
        raise ValueError("Only a dedicated Stripe test environment is permitted")


def require_eligible_account(booking: BookingPayment, account: dict) -> None:
    if (
        account.get("id") != booking.connected_account
        or account.get("country") != "FR"
        or account.get("details_submitted") is not True
        or account.get("payouts_enabled") is not True
        or (account.get("capabilities") or {}).get("transfers") != "active"
        or (account.get("requirements") or {}).get("disabled_reason")
    ):
        raise ValueError("Connected driver account is not ready for transfers and payouts")


def build_payment_intent(booking: BookingPayment) -> tuple[dict, dict]:
    """Proposed separate charge on platform; no transfer before completed-trip review."""
    return (
        {
            "amount": booking.gross_cents,
            "currency": "eur",
            "automatic_payment_methods": {"enabled": True},
            "transfer_group": booking.group,
            "metadata": booking.metadata,
        },
        {"idempotency_key": f"{booking.group}:charge:v1"},
    )


def verify_paid_intent(
    booking: BookingPayment, stored_intent_id: str, intent: dict
) -> str:
    """Return the verified source charge ID. Never trust client confirmation."""
    _stripe_id(stored_intent_id, "pi_")
    metadata = intent.get("metadata") or {}
    if (
        intent.get("id") != stored_intent_id
        or intent.get("livemode") is not False
        or intent.get("status") != "succeeded"
        or intent.get("currency") != "eur"
        or type(intent.get("amount")) is not int
        or intent.get("amount") != booking.gross_cents
        or type(intent.get("amount_received")) is not int
        or intent.get("amount_received") != booking.gross_cents
        or intent.get("transfer_group") != booking.group
        or any(metadata.get(key) != val for key, val in booking.metadata.items())
    ):
        raise ValueError("Payment intent does not match server-owned booking")
    return _stripe_id(intent.get("latest_charge"), "ch_")


def build_transfer(
    booking: BookingPayment,
    stored_intent_id: str,
    intent: dict,
    account: dict,
    trip_completed: bool,
    has_open_dispute: bool,
    refunded_cents: int,
) -> tuple[dict, dict]:
    """Proposed transfer only after confirmed completion and no refund/dispute.

    Future orchestration must lock booking/ledger and use persisted operation IDs.
    A refunded booking needs separate reviewed reconciliation logic.
    """
    if trip_completed is not True or has_open_dispute is not False or _cents(refunded_cents) != 0:
        raise ValueError("Transfer requires undisputed completed booking with no refund")
    require_eligible_account(booking, account)
    source = verify_paid_intent(booking, stored_intent_id, intent)
    return (
        {
            "amount": booking.driver_cents,
            "currency": "eur",
            "destination": booking.connected_account,
            "source_transaction": source,
            "transfer_group": booking.group,
            "metadata": booking.metadata,
        },
        {"idempotency_key": f"{booking.group}:transfer:v1"},
    )


def refund_allocation(
    booking: BookingPayment, previously_refunded_cents: int, requested_refund_cents: int
) -> tuple[int, int]:
    """Cumulative fee and driver reversals for an approved proportional-refund policy.

    Returns incremental gross platform-fee reversal and driver allocation reversal.
    Actual transfer reversal may fail; never record refunded/reversed before provider acknowledgement.
    """
    prior = _cents(previously_refunded_cents)
    new = _cents(requested_refund_cents)
    if new <= 0 or prior + new > booking.gross_cents:
        raise ValueError("Refund exceeds remaining amount")
    fee_before = (prior + 5) // 10
    fee_after = (prior + new + 5) // 10
    fee_delta = fee_after - fee_before
    return fee_delta, new - fee_delta

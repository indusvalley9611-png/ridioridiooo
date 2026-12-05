"""France carpool endpoints.

France payment collection, driver payouts and the provisional-seat model are disabled
by default. They require approved business rules, legal review and a Stripe Connect
configuration before any live activation. The endpoints below therefore fail closed.
"""

import csv
import io
import logging
from datetime import UTC, datetime, timedelta

import httpx
import stripe
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status

from backend.app.auth import AuthenticatedUser, get_current_user, require_admin
from backend.app.config import settings
from backend.app.schemas.france_carpool import (
    FranceBoardingConfirmRequest,
    FranceBoardingConfirmResponse,
    FranceCarpoolBookRequest,
    FranceCarpoolBookResponse,
    FranceCarpoolCancelRequest,
    FranceCarpoolCancelResponse,
    FranceFinanceStatsResponse,
    FrancePaymentConfirmRequest,
    FrancePaymentConfirmResponse,
    FrancePriceCapCheckRequest,
    FrancePriceCapCheckResponse,
)

logger = logging.getLogger("nexora.france_carpool")

router = APIRouter(prefix="/api/v1/france", tags=["France Carpool & Payments"])

def _get_supabase_headers() -> dict[str, str]:
    if not settings.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="SUPABASE_SERVICE_ROLE_KEY is required for France carpool service operations.",
        )
    key = settings.SUPABASE_SERVICE_ROLE_KEY.get_secret_value()
    return {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


def _get_stripe_key() -> str | None:
    if settings.STRIPE_SECRET_KEY:
        return settings.STRIPE_SECRET_KEY.get_secret_value()
    return None


def _get_stripe_client() -> stripe.StripeClient | None:
    """Return a request-scoped Stripe client instead of mutating module globals."""
    stripe_key = _get_stripe_key()
    if not stripe_key:
        return None
    return stripe.StripeClient(stripe_key, max_network_retries=2)


def _require_france_payments_enabled() -> None:
    """Fail closed until the full-charge Connect flow replaces the legacy advance route."""
    if not settings.FRANCE_PAYMENTS_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Les paiements France ne sont pas encore activés.",
        )
    # The current route below is the retired 10% advance model. The replacement
    # full-charge/10% commission Connect flow is sandbox-tested but not wired to
    # persisted operations, verified driver accounts, or production webhooks.
    # Never let a feature-flag change make the legacy route charge a customer.
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=(
            "Le paiement intégral avec Stripe Connect n'est pas encore disponible. "
            "Aucun paiement n'a été créé."
        ),
    )



@router.post("/driver/payout-onboarding")
def start_driver_payout_onboarding(user: AuthenticatedUser = Depends(get_current_user)):
    """Payout onboarding is deliberately unavailable until Connect approval."""
    if not settings.FRANCE_CONNECT_PAYOUTS_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="L'inscription aux versements n'est pas encore activée.",
        )

    # Do not create or onboard connected accounts until a reviewed Connect design
    # is implemented. The legacy Express-account implementation was intentionally
    # removed because it could activate live payout capabilities prematurely.
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="La configuration Stripe Connect est en cours de validation.",
    )


def calculate_france_amounts(
    price_per_seat: float, seats_booked: int
) -> tuple[float, float, float, float]:
    """Calculate total, 10% advance (NEXORA fee), 90% direct payout and platform fee using exact cents."""
    total_amount = round(price_per_seat * seats_booked, 2)
    advance_amount = round(total_amount * 0.10, 2)
    remaining_due = round(total_amount - advance_amount, 2)
    platform_fee = advance_amount
    return total_amount, advance_amount, remaining_due, platform_fee


@router.post(
    "/check-price-cap",
    response_model=FrancePriceCapCheckResponse,
    summary="Validate carpool price against YANA configured cost-sharing cap",
)
def check_price_cap(payload: FrancePriceCapCheckRequest):
    """Enforces Code des transports L3132-1: Price per seat cannot exceed distance * 0.20 EUR/km."""
    max_price = round(payload.distance_km * settings.FR_MAX_EUR_PER_KM, 2)
    is_valid = payload.price_per_seat <= max_price

    error_msg = None
    if not is_valid:
        error_msg = (
            f"Le prix par place ({payload.price_per_seat:.2f} €) dépasse le plafond de partage de frais configuré par YANA "
            f"(Code des transports L3132-1). Pour ce trajet de {payload.distance_km:.1f} km, le montant maximum "
            f"autorisé est de {max_price:.2f} € par passager."
        )

    return FrancePriceCapCheckResponse(
        is_valid=is_valid,
        distance_km=payload.distance_km,
        price_per_seat=payload.price_per_seat,
        max_allowed_price=max_price,
        rate_per_km=settings.FR_MAX_EUR_PER_KM,
        currency="EUR",
        error_message=error_msg,
    )


@router.post(
    "/carpool/book",
    response_model=FranceCarpoolBookResponse,
    summary="France booking is unavailable until full-charge Stripe Connect is deployed",
)
def book_france_carpool(
    payload: FranceCarpoolBookRequest,
    user: AuthenticatedUser = Depends(get_current_user),
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
):
    """Retired 10% advance route; _require_france_payments_enabled always blocks it."""
    _require_france_payments_enabled()
    if not idempotency_key or len(idempotency_key) > 128:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Une clé Idempotency-Key valide est obligatoire.",
        )
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    # 1. Fetch ride details from Supabase
    with httpx.Client(timeout=10.0) as client:
        r_ride = client.get(
            f"{base_url}/rest/v1/rides",
            headers=headers,
            params={"id": f"eq.{payload.ride_id}", "select": "*"},
        )
        if r_ride.status_code != 200 or not r_ride.json():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trajet de covoiturage introuvable ou indisponible.",
            )
        ride = r_ride.json()[0]

    # Validate ride status & availability
    if ride.get("status") != "active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ce trajet n'est plus actif.",
        )
    if ride.get("country_code") != "FR" or ride.get("currency") != "EUR":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ce trajet n'est pas disponible dans le marché France.",
        )
    if ride.get("driver_id") == user.customer_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vous ne pouvez pas réserver sur votre propre trajet.",
        )
    available_seats = int(ride.get("available_seats", 0))
    if available_seats < payload.seats_booked:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Places insuffisantes. Disponibles : {available_seats}, Demandées : {payload.seats_booked}",
        )

    price_per_seat = float(ride.get("price_per_seat", 0))
    distance_km = float(ride.get("distance_km", 0) or 0)
    if distance_km <= 0 or price_per_seat < 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Le trajet France ne contient pas une distance et un prix valides.",
        )
    max_allowed_price = round(distance_km * settings.FR_MAX_EUR_PER_KM, 2)
    if price_per_seat > max_allowed_price:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Le prix par place ({price_per_seat:.2f} €) dépasse le plafond configuré par YANA "
                f"de partage de frais ({max_allowed_price:.2f} € maximum)."
            ),
        )
    total_amount = round(price_per_seat * payload.seats_booked, 2)
    advance_amount = round(total_amount * 0.10, 2)  # 10% NEXORA fee
    remaining_due = round(total_amount - advance_amount, 2)  # 90% direct to driver

    # Stripe's minimum EUR charge is €0.50. Rejecting smaller advances keeps
    # the stored 10% ledger amount identical to the amount Stripe settles.
    if advance_amount < 0.50:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le montant total doit être d'au moins 5,00 € pour l'acompte Stripe de 10 %.",
        )

    # 2. Create Stripe PaymentIntent for 10% advance (in cents)
    stripe_client = _get_stripe_client()
    stripe_client_secret = None
    stripe_intent_id = None

    advance_cents = max(50, int(round(advance_amount * 100)))  # Stripe min 50 cents EUR

    if stripe_client:
        try:
            # Stripe persists this key for 24 hours. A retry therefore returns the
            # same PaymentIntent rather than creating a second customer charge.
            intent = stripe_client.v1.payment_intents.create(
                {
                    "amount": advance_cents,
                    "currency": "eur",
                    "description": f"NEXORA RIDE 10% Advance Fee — Ride {payload.ride_id[:8]}",
                    "metadata": {
                        "ride_id": payload.ride_id,
                        "user_id": user.customer_id,
                        "seats_booked": str(payload.seats_booked),
                        "passenger_name": payload.passenger_name,
                        "total_amount": str(total_amount),
                        "advance_amount": str(advance_amount),
                        "remaining_due": str(remaining_due),
                    },
                },
                options={"idempotency_key": f"france-hold:{user.customer_id}:{idempotency_key}"},
            )
            stripe_client_secret = intent.client_secret
            stripe_intent_id = intent.id
        except Exception as e:
            logger.error("Stripe PaymentIntent creation failed: %s", e)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Erreur lors de l'initialisation du paiement sécurisé Stripe.",
            ) from e
    else:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Payment provider is not configured. No booking was created.",
        )

    # 3. Atomic database hold. The RPC locks the ride row, creates the hold and
    # decrements seats in one transaction. It is service-role-only in the migration.
    with httpx.Client(timeout=10.0) as client:
        r_insert = client.post(
            f"{base_url}/rest/v1/rpc/create_france_payment_hold",
            headers=headers,
            json={
                "p_ride_id": payload.ride_id,
                "p_user_id": user.customer_id,
                "p_seats": payload.seats_booked,
                "p_passenger_name": payload.passenger_name,
                "p_passenger_phone": payload.passenger_phone,
                "p_total_amount": total_amount,
                "p_advance_amount": advance_amount,
                "p_stripe_payment_intent_id": stripe_intent_id,
                "p_idempotency_key": idempotency_key,
            },
        )
        if r_insert.status_code not in (200, 201):
            if stripe_client and stripe_intent_id and not stripe_intent_id.startswith("pi_mock_"):
                try:
                    stripe_client.v1.payment_intents.cancel(stripe_intent_id)
                except Exception:
                    logger.warning("Failed to cancel orphaned Stripe PaymentIntent %s", stripe_intent_id)
            logger.error("Failed to insert held booking: %s", r_insert.text)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Impossible de réserver la place dans la base de données.",
            )
        created_booking = r_insert.json()[0]

    return FranceCarpoolBookResponse(
        booking_id=created_booking["id"],
        ride_id=payload.ride_id,
        booking_code=created_booking.get("booking_code", "NX-HOLD"),
        boarding_pin=created_booking.get("boarding_pin", "0000"),
        total_amount=total_amount,
        advance_amount=advance_amount,
        remaining_due=remaining_due,
        currency="EUR",
        status=created_booking.get("status", "pending_payment"),
        payment_status="unpaid",
        stripe_client_secret=stripe_client_secret,
        stripe_payment_intent_id=stripe_intent_id,
        stripe_checkout_url=None,
        expires_at=created_booking.get("expires_at"),
    )


@router.post(
    "/carpool/webhook",
    summary="Verified Stripe Webhook handler for carpool advance payments",
)
async def stripe_carpool_webhook(
    request: Request,
    stripe_signature: str | None = Header(None, alias="Stripe-Signature"),
):
    """Processes Stripe payment_intent.succeeded events idempotently by event id."""
    body_bytes = await request.body()
    webhook_secret = (
        settings.STRIPE_WEBHOOK_SECRET.get_secret_value()
        if settings.STRIPE_WEBHOOK_SECRET
        else None
    )

    if webhook_secret:
        if not stripe_signature:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="En-tête stripe-signature manquant.",
            )
        try:
            event = stripe.Webhook.construct_event(body_bytes, stripe_signature, webhook_secret)
        except Exception as e:
            logger.error("Stripe webhook signature verification failed: %s", e)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Signature de webhook Stripe invalide.",
            ) from e
    else:
        if settings.ENVIRONMENT in {"production", "staging"}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Stripe webhook verification is unavailable.",
            )
        # Development fallback parsing
        try:
            import json

            event = json.loads(body_bytes.decode("utf-8"))
        except Exception as e:
            raise HTTPException(status_code=400, detail="Invalid JSON body") from e

    event_id = event.get("id")
    if not event_id:
        return {"status": "ignored", "reason": "no event id"}

    event_type = event.get("type")

    if not settings.FRANCE_PAYMENTS_ENABLED:
        # Return a retryable response so Stripe does not consider a payment
        # fulfilled while the launch gate is closed.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Les paiements France ne sont pas encore activés.",
        )

    if event_type != "payment_intent.succeeded":
        return {"status": "unhandled_event", "event_type": event_type}

    intent = event.get("data", {}).get("object", {})
    intent_id = intent.get("id")
    if not intent_id:
        return {"status": "ignored", "reason": "no payment intent", "event_id": event_id}

    # The database RPC records the receipt, confirms the matching booking and
    # creates its ledger entry in one transaction. Inserting a receipt first in
    # the API would otherwise turn a transient write failure into a permanent
    # replay skip.
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")
    with httpx.Client(timeout=10.0) as client:
        result = client.post(
            f"{base_url}/rest/v1/rpc/process_france_stripe_payment_webhook",
            headers=headers,
            json={
                "p_event_id": event_id,
                "p_event_type": event_type,
                "p_payment_intent_id": intent_id,
                "p_amount_cents": int(intent.get("amount", 0)),
            },
        )
    if result.status_code not in (200, 201):
        logger.error("France payment webhook transaction failed: %s", result.text)
        raise HTTPException(status_code=503, detail="Webhook ledger unavailable.")

    result_status = result.json()
    if result_status == "duplicate":
        return {"status": "duplicate_ignored", "event_id": event_id}
    if result_status != "processed":
        logger.error("Unexpected France payment webhook transaction result: %r", result_status)
        raise HTTPException(status_code=503, detail="Webhook ledger unavailable.")
    return {"status": "success", "event_id": event_id}


@router.post(
    "/carpool/confirm-payment",
    response_model=FrancePaymentConfirmResponse,
    summary="Synchronously verify Stripe PaymentIntent and confirm booking",
)
def confirm_france_payment(
    payload: FrancePaymentConfirmRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Read payment state only; verified webhooks are the sole state writer."""
    _require_france_payments_enabled()
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    # 1. Fetch booking
    with httpx.Client(timeout=10.0) as client:
        r_bkg = client.get(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"id": f"eq.{payload.booking_id}", "select": "*"},
        )
        if r_bkg.status_code != 200 or not r_bkg.json():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Réservation introuvable.",
            )
        bkg = r_bkg.json()[0]

    if bkg.get("user_id") != user.customer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Accès refusé pour cette réservation.",
        )

    stripe_intent_id = bkg.get("stripe_payment_intent_id")
    if payload.payment_intent_id and payload.payment_intent_id != stripe_intent_id:
        raise HTTPException(status_code=400, detail="Paiement incompatible avec la réservation.")
    stripe_client = _get_stripe_client()

    is_paid = False
    if stripe_client and stripe_intent_id and not stripe_intent_id.startswith("pi_mock"):
        try:
            intent = stripe_client.v1.payment_intents.retrieve(stripe_intent_id)
            if intent.status == "succeeded":
                is_paid = True
            elif intent.status == "requires_payment_method":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Le paiement n'a pas encore été validé.",
                )
        except Exception as e:
            logger.error("Failed to retrieve Stripe PaymentIntent %s: %s", stripe_intent_id, e)

    if not is_paid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le paiement de l'acompte n'a pas pu être confirmé par Stripe.",
        )

    return FrancePaymentConfirmResponse(
        success=bkg.get("payment_status") == "paid",
        booking_id=payload.booking_id,
        status=bkg.get("status", "pending_payment"),
        payment_status=bkg.get("payment_status", "unpaid"),
        advance_amount=float(bkg.get("advance_amount", 0.0)),
        message="Le statut est confirmé uniquement par un webhook Stripe vérifié.",
    )


@router.post(
    "/carpool/cancel",
    response_model=FranceCarpoolCancelResponse,
    summary="Cancel France carpool booking with conditional Stripe refund",
)
def cancel_france_booking(
    payload: FranceCarpoolCancelRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Enforces cancellation rules: Passenger >=24h before departure gets 100% advance refund. Driver cancel gets 100% refund. Later cancels are non-refundable."""
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    # 1. Fetch booking with ride details
    with httpx.Client(timeout=10.0) as client:
        r_bkg = client.get(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"id": f"eq.{payload.booking_id}", "select": "*,rides(*)"},
        )
        if r_bkg.status_code != 200 or not r_bkg.json():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Réservation introuvable.",
            )
        bkg = r_bkg.json()[0]

    # Verify authorization
    ride_info = bkg.get("rides") or {}
    is_passenger = bkg.get("user_id") == user.customer_id
    is_driver = ride_info.get("driver_id") == user.customer_id

    if not is_passenger and not is_driver:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Réservation introuvable ou accès non autorisé.",
        )

    if bkg.get("status") in ("cancelled", "completed"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"La réservation est déjà {bkg.get('status')}.",
        )

    # 2. Determine refund eligibility (>= 24h before departure or driver cancellation)
    dep_date_str = ride_info.get("departure_date")
    dep_time_str = ride_info.get("departure_time", "00:00")
    eligible_for_refund = False

    if is_driver:
        eligible_for_refund = True
    else:
        dep_dt = None
        if dep_date_str:
            try:
                dep_dt = datetime.strptime(
                    f"{dep_date_str} {dep_time_str[:5]}", "%Y-%m-%d %H:%M"
                ).replace(tzinfo=UTC)
            except Exception:
                pass
        if not dep_dt and dep_time_str:
            try:
                dep_dt = datetime.fromisoformat(dep_time_str.replace("Z", "+00:00"))
            except Exception:
                pass
        if dep_dt:
            hours_until_departure = (dep_dt - datetime.now(UTC)).total_seconds() / 3600.0
            eligible_for_refund = hours_until_departure >= 24.0

    advance_amount = float(bkg.get("advance_amount", 0))
    stripe_intent_id = bkg.get("stripe_payment_intent_id")
    refund_status = (
        "non_refundable"
        if not eligible_for_refund and bkg.get("payment_status") == "paid"
        else "no_charge"
    )
    refund_amount = 0.0

    # 3. Process Stripe refund if applicable
    if eligible_for_refund and bkg.get("payment_status") == "paid" and stripe_intent_id:
        stripe_client = _get_stripe_client()
        if not settings.FRANCE_PAYMENTS_ENABLED:
            # A disabled market may cancel a booking, but it must never reach a
            # live Stripe account. An operator can process the refund after the
            # payment programme is reviewed and enabled.
            refund_status = "refund_pending_admin"
        elif stripe_client:
            try:
                refund = stripe_client.v1.refunds.create(
                    {"payment_intent": stripe_intent_id},
                    options={"idempotency_key": f"france-refund:{payload.booking_id}"},
                )
                if refund.status == "succeeded":
                    refund_status = "refunded"
                    refund_amount = advance_amount
                else:
                    refund_status = "refund_pending_admin"
            except Exception as e:
                logger.error("Stripe refund failed: %s", e)
                refund_status = "refund_pending_admin"
        else:
            # Never report a refund until Stripe has actually accepted it.
            refund_status = "refund_pending_admin"
    elif not eligible_for_refund and bkg.get("payment_status") == "paid":
        refund_status = "non_refundable"

    # 4. Update booking & restore seats
    with httpx.Client(timeout=10.0) as client:
        update = client.patch(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"id": f"eq.{payload.booking_id}"},
            json={
                "status": "cancelled",
                "payment_status": refund_status,
                "updated_at": datetime.now(UTC).isoformat(),
            },
        )
    if update.status_code not in (200, 204):
        logger.error("Failed to cancel France booking %s: %s", payload.booking_id, update.text)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Impossible d'annuler la réservation pour le moment.",
        )
    # The database cancellation trigger is the single seat-restoration writer.

    msg = (
        f"Réservation annulée. Acompte de {refund_amount:.2f} € remboursé intégralement."
        if refund_status == "refunded"
        else "Réservation annulée. Conformément aux conditions d'annulation (<24h), l'acompte n'est pas remboursable."
    )

    return FranceCarpoolCancelResponse(
        success=True,
        booking_id=payload.booking_id,
        status="cancelled",
        refund_status=refund_status,
        refund_amount=refund_amount,
        message=msg,
    )


@router.post(
    "/carpool/board",
    response_model=FranceBoardingConfirmResponse,
    summary="Driver confirms passenger 4-digit boarding PIN",
)
def confirm_france_boarding(
    payload: FranceBoardingConfirmRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Driver validates the passenger's 4-digit PIN upon vehicle boarding. Marks status as 'boarded' and displays remaining balance to collect in person."""
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    with httpx.Client(timeout=10.0) as client:
        r_bkg = client.get(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"id": f"eq.{payload.booking_id}", "select": "*,rides(*)"},
        )
        if r_bkg.status_code != 200 or not r_bkg.json():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Réservation introuvable.",
            )
        bkg = r_bkg.json()[0]

    ride_info = bkg.get("rides") or {}
    if ride_info.get("driver_id") != user.customer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seul le conducteur vérifié de ce trajet peut valider l'embarquement.",
        )

    if bkg.get("boarding_pin") != payload.boarding_pin.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Code PIN d'embarquement incorrect. Veuillez vérifier auprès du passager.",
        )

    remaining_due = float(bkg.get("remaining_due", 0))

    with httpx.Client(timeout=10.0) as client:
        client.patch(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"id": f"eq.{payload.booking_id}"},
            json={
                "status": "boarded",
                "updated_at": datetime.now(UTC).isoformat(),
            },
        )

    return FranceBoardingConfirmResponse(
        success=True,
        booking_id=payload.booking_id,
        status="boarded",
        remaining_due_to_collect=remaining_due,
        currency="EUR",
        message=f"Embarquement validé avec succès. Montant à percevoir en direct : {remaining_due:.2f} €.",
    )


@router.post(
    "/carpool/sweep-expired-holds",
    summary="Sweep expired 15-minute pending payment holds",
)
def sweep_expired_holds(admin: AuthenticatedUser = Depends(require_admin)):
    """Cancels bookings stuck in 'pending_payment' past 15 minutes and restores seats."""
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    with httpx.Client(timeout=10.0) as client:
        r = client.post(f"{base_url}/rest/v1/rpc/sweep_expired_payment_holds", headers=headers)
        if r.status_code not in (200, 201):
            logger.error("Failed to release payment holds: %s", r.text)
            raise HTTPException(status_code=503, detail="Le balayage des réservations est indisponible.")
        count = int(r.json() or 0)

    return {"status": "success", "released_holds_count": count}


@router.get(
    "/admin/finance",
    response_model=FranceFinanceStatsResponse,
    summary="France financial dashboard: advances, refunds, and platform fees",
)
def get_france_finance_stats(admin: AuthenticatedUser = Depends(require_admin)):
    """Computes real financial aggregates for the French market (Code des transports L3132-1 compliance)."""
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    with httpx.Client(timeout=10.0) as client:
        r = client.get(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"country_code": "eq.FR", "select": "*"},
        )
        bookings = r.json() if r.status_code == 200 and isinstance(r.json(), list) else []

    total_advances = 0.0
    total_refunds = 0.0
    confirmed_count = 0
    driver_map: dict[str, float] = {}

    for b in bookings:
        adv = float(b.get("advance_amount", 0))
        st = b.get("status")
        pay_st = b.get("payment_status")
        d_id = b.get("driver_id", "unknown")

        if pay_st == "paid" or st in ("confirmed", "boarded", "completed"):
            total_advances += adv
            confirmed_count += 1
            driver_map[d_id] = driver_map.get(d_id, 0.0) + float(b.get("remaining_due", 0))

        if pay_st == "refunded":
            total_refunds += adv

    net_platform_fees = round(total_advances - total_refunds, 2)

    return FranceFinanceStatsResponse(
        total_advances_collected=round(total_advances, 2),
        total_refunds_processed=round(total_refunds, 2),
        net_platform_fees=net_platform_fees,
        total_confirmed_bookings=confirmed_count,
        period_start=(datetime.now(UTC) - timedelta(days=30)).isoformat(),
        period_end=datetime.now(UTC).isoformat(),
        daily_breakdown=[],
        driver_totals=[{"driver_id": k, "direct_amount_eur": v} for k, v in driver_map.items()],
    )


@router.get(
    "/admin/finance/csv",
    summary="Export France finance data as compliant CSV",
)
def export_france_finance_csv(admin: AuthenticatedUser = Depends(require_admin)):
    """Exports French market transaction log for fiscal audit and transport regulatory inspection."""
    stats = get_france_finance_stats(admin=admin)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Métrique", "Valeur (EUR)", "Note Légale"])
    writer.writerow(
        [
            "Total Acomptes Collectés (10%)",
            f"{stats.total_advances_collected:.2f}",
            "Frais de service plateforme",
        ]
    )
    writer.writerow(
        ["Total Remboursements", f"{stats.total_refunds_processed:.2f}", "Annulations >= 24h"]
    )
    writer.writerow(
        [
            "Revenu Net Plateforme NEXORA",
            f"{stats.net_platform_fees:.2f}",
            "Frais de mise en relation",
        ]
    )
    writer.writerow(
        [
            "Nombre de Réservations Confirmées",
            str(stats.total_confirmed_bookings),
            "Partage de frais L3132-1",
        ]
    )

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="nexora_france_finance.csv"'},
    )


# ─── GDPR ENDPOINTS (France / EU Compliance) ───


@router.get(
    "/users/gdpr/export",
    summary="Export all personal data for authenticated user (GDPR Article 15)",
)
def export_user_gdpr_data(user: AuthenticatedUser = Depends(get_current_user)):
    """Generates a complete JSON archive of all personal data held for this user."""
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    with httpx.Client(timeout=10.0) as client:
        r_profile = client.get(
            f"{base_url}/rest/v1/profiles?id=eq.{user.customer_id}&select=*", headers=headers
        )
        r_bookings = client.get(
            f"{base_url}/rest/v1/carpool_bookings?user_id=eq.{user.customer_id}&select=*",
            headers=headers,
        )
        r_driver = client.get(
            f"{base_url}/rest/v1/drivers?id=eq.{user.customer_id}&select=*", headers=headers
        )

    return {
        "user_id": user.customer_id,
        "exported_at": datetime.now(UTC).isoformat(),
        "gdpr_compliance": "Regulation (EU) 2016/679 (General Data Protection Regulation)",
        "profile": r_profile.json()[0] if r_profile.status_code == 200 and r_profile.json() else {},
        "carpool_bookings": r_bookings.json()
        if r_bookings.status_code == 200 and r_bookings.json()
        else [],
        "driver_record": r_driver.json()[0]
        if r_driver.status_code == 200 and r_driver.json()
        else None,
    }


@router.delete(
    "/users/gdpr/delete",
    summary="Submit erasure request for review",
    status_code=202,
)
def request_user_gdpr_deletion(user: AuthenticatedUser = Depends(get_current_user)):
    """Queue an authenticated user's request; do not perform unreviewed partial erasure."""
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")
    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.post(
                f"{base_url}/rest/v1/privacy_requests",
                headers=headers,
                json={"user_id": user.customer_id, "request_type": "data_deletion",
                      "status": "pending", "notes": "Account holder requested erasure."},
            )
            if response.status_code not in (200, 201):
                raise HTTPException(status_code=503, detail="Demande non enregistrée.")
    except httpx.RequestError as exc:
        raise HTTPException(status_code=503, detail="Service indisponible.") from exc
    return {"success": True, "status": "pending",
            "message": "Demande enregistrée, sous réserve de vérification et des obligations de conservation."}

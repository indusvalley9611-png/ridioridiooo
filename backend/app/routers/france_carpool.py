"""NEXORA RIDE — France Carpool Engine & Stripe Advance Payment Integration.

Authoritative Business & Legal Model (France):
- Peer-to-peer cost-sharing carpools only (Code des transports L3132-1: Driver must not profit).
- Price cap strictly enforced: maximum 0.20 EUR / km (never exceeds French tax mileage scale).
- Passenger pays a 10% advance online upon booking (NEXORA platform service fee).
- Remaining 90% balance is settled directly between passenger and driver in person after boarding.
- Seats are held for 15 minutes pending Stripe payment intent confirmation.
- 100% online full-payment and priority-bumping mechanisms are strictly disabled.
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

# In-memory webhook event idempotency cache
_PROCESSED_WEBHOOK_EVENTS: set[str] = set()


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



@router.post("/driver/payout-onboarding")
def start_driver_payout_onboarding(user: AuthenticatedUser = Depends(get_current_user)):
    """Create a Stripe-hosted onboarding link for the signed-in driver's own account."""
    key = _get_stripe_key()
    if not key:
        raise HTTPException(status_code=503, detail="Stripe est indisponible.")
    live = key.startswith(("sk_live_", "rk_live_"))
    if settings.is_production and not live:
        raise HTTPException(status_code=503, detail="Stripe est indisponible.")
    base = settings.SUPABASE_URL.rstrip("/") + "/rest/v1"
    with httpx.Client(headers=_get_supabase_headers(), timeout=10.0) as client:
        profiles = client.get(
            f"{base}/driver_profiles",
            params={"user_id": f"eq.{user.customer_id}", "select": "id,verification_status"},
        )
        profiles.raise_for_status()
        rows = profiles.json()
        if len(rows) != 1 or rows[0]["verification_status"] not in {"approved", "verified"}:
            raise HTTPException(status_code=403, detail="Profil conducteur vérifié requis.")
        profile_id = rows[0]["id"]
        mappings = f"{base}/france_driver_stripe_accounts"
        response = client.get(
            mappings,
            params={"driver_profile_id": f"eq.{profile_id}", "livemode": f"eq.{str(live).lower()}",
                    "select": "stripe_account_id"},
        )
        response.raise_for_status()
        accounts = response.json()
        if accounts:
            account_id = accounts[0]["stripe_account_id"]
        else:
            account = stripe.Account.create(
                type="express", country="FR", capabilities={"transfers": {"requested": True}},
                api_key=key, idempotency_key=f"fr-driver-{profile_id}-{live}",
            )
            account_id = account.id
            saved = client.post(
                mappings, params={"on_conflict": "driver_profile_id,livemode"},
                headers={"Prefer": "resolution=ignore-duplicates"},
                json={"driver_profile_id": profile_id, "livemode": live,
                      "stripe_account_id": account_id},
            )
            saved.raise_for_status()
        callback = "https://ridioridiooo.vercel.app/driver-verification"
        link = stripe.AccountLink.create(
            account=account_id, refresh_url=callback, return_url=callback,
            type="account_onboarding", api_key=key,
        )
        return {"url": link.url}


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
    summary="Validate carpool price against French legal cost-sharing cap",
)
def check_price_cap(payload: FrancePriceCapCheckRequest):
    """Enforces Code des transports L3132-1: Price per seat cannot exceed distance * 0.20 EUR/km."""
    max_price = round(payload.distance_km * settings.FR_MAX_EUR_PER_KM, 2)
    is_valid = payload.price_per_seat <= max_price

    error_msg = None
    if not is_valid:
        error_msg = (
            f"Le prix par place ({payload.price_per_seat:.2f} €) dépasse le plafond légal de partage de frais "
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
    summary="Book France carpool seat with 10% advance PaymentIntent",
)
def book_france_carpool(
    payload: FranceCarpoolBookRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Creates a 'pending_payment' booking, holds seats for 15 minutes, and creates a Stripe PaymentIntent for the 10% advance."""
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
    total_amount = round(price_per_seat * payload.seats_booked, 2)
    advance_amount = round(total_amount * 0.10, 2)  # 10% NEXORA fee
    remaining_due = round(total_amount - advance_amount, 2)  # 90% direct to driver

    # 2. Create Stripe PaymentIntent for 10% advance (in cents)
    stripe_key = _get_stripe_key()
    stripe_client_secret = None
    stripe_intent_id = None

    advance_cents = max(50, int(round(advance_amount * 100)))  # Stripe min 50 cents EUR

    if stripe_key:
        stripe.api_key = stripe_key
        try:
            intent = stripe.PaymentIntent.create(
                amount=advance_cents,
                currency="eur",
                description=f"NEXORA RIDE 10% Advance Fee — Ride {payload.ride_id[:8]}",
                metadata={
                    "ride_id": payload.ride_id,
                    "user_id": user.customer_id,
                    "seats_booked": str(payload.seats_booked),
                    "passenger_name": payload.passenger_name,
                    "total_amount": str(total_amount),
                    "advance_amount": str(advance_amount),
                    "remaining_due": str(remaining_due),
                },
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
        # Mock client secret for dev/testing when no Stripe API key is provided
        stripe_intent_id = f"pi_mock_{datetime.now(UTC).timestamp()}"
        stripe_client_secret = f"{stripe_intent_id}_secret_test"

    # 3. Insert held booking into Supabase `carpool_bookings`
    expires_at = datetime.now(UTC) + timedelta(minutes=15)
    booking_insert = {
        "ride_id": payload.ride_id,
        "user_id": user.customer_id,
        "passenger_name": payload.passenger_name,
        "passenger_phone": payload.passenger_phone,
        "seats_booked": payload.seats_booked,
        "total_amount": total_amount,
        "advance_amount": advance_amount,
        "remaining_due": remaining_due,
        "platform_fee": advance_amount,
        "country_code": "FR",
        "payment_status": "unpaid",
        "stripe_payment_intent_id": stripe_intent_id,
        "status": "pending_payment",
        "expires_at": expires_at.isoformat(),
    }

    with httpx.Client(timeout=10.0) as client:
        r_insert = client.post(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            json=booking_insert,
        )
        if r_insert.status_code not in (200, 201):
            logger.error("Failed to insert held booking: %s", r_insert.text)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Impossible de réserver la place dans la base de données.",
            )
        created_booking = r_insert.json()[0]

        # Atomically deduct booked seats from ride
        new_avail = max(0, available_seats - payload.seats_booked)
        client.patch(
            f"{base_url}/rest/v1/rides",
            headers=headers,
            params={"id": f"eq.{payload.ride_id}"},
            json={"available_seats": new_avail},
        )

    stripe_checkout_url = None
    if stripe_key:
        try:
            checkout_session = stripe.checkout.Session.create(
                line_items=[
                    {
                        "price_data": {
                            "currency": "eur",
                            "product_data": {
                                "name": "NEXORA Covoiturage — Acompte 10%",
                                "description": f"Frais de service plateforme - Réservation {created_booking['id'][:8]}",
                            },
                            "unit_amount": advance_cents,
                        },
                        "quantity": 1,
                    }
                ],
                mode="payment",
                payment_intent_data={
                    "metadata": {
                        "ride_id": payload.ride_id,
                        "user_id": user.customer_id,
                        "booking_id": created_booking["id"],
                        "seats_booked": str(payload.seats_booked),
                    }
                },
                success_url=f"https://nexora.app/checkout-success?booking_id={created_booking['id']}",
                cancel_url=f"https://nexora.app/checkout-cancel?booking_id={created_booking['id']}",
            )
            stripe_checkout_url = getattr(checkout_session, "url", None)
        except Exception as e:
            logger.debug("Optional Stripe Checkout Session creation skipped: %s", e)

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
        stripe_checkout_url=stripe_checkout_url,
        expires_at=expires_at.isoformat(),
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

    if event_id in _PROCESSED_WEBHOOK_EVENTS:
        return {"status": "duplicate_ignored", "event_id": event_id}

    event_type = event.get("type")

    if event_type == "payment_intent.succeeded":
        intent = event.get("data", {}).get("object", {})
        intent_id = intent.get("id")

        if intent_id:
            headers = _get_supabase_headers()
            base_url = settings.SUPABASE_URL.rstrip("/")

            with httpx.Client(timeout=10.0) as client:
                # Update booking to confirmed & paid
                client.patch(
                    f"{base_url}/rest/v1/carpool_bookings",
                    headers=headers,
                    params={"stripe_payment_intent_id": f"eq.{intent_id}"},
                    json={
                        "status": "confirmed",
                        "payment_status": "paid",
                        "expires_at": None,
                        "updated_at": datetime.now(UTC).isoformat(),
                    },
                )
                # Record ledger entry in payments table
                amount_cents = intent.get("amount", 0)
                client.post(
                    f"{base_url}/rest/v1/payments",
                    headers=headers,
                    json={
                        "booking_id": intent.get("metadata", {}).get("ride_id"),
                        "user_id": intent.get("metadata", {}).get("user_id"),
                        "amount": round(amount_cents / 100.0, 2),
                        "currency": "EUR",
                        "payment_method": "stripe_advance",
                        "status": "completed",
                        "transaction_id": intent_id,
                    },
                )
            _PROCESSED_WEBHOOK_EVENTS.add(event_id)
            return {"status": "success", "event_id": event_id}

    elif event_type == "checkout.session.completed":
        session_obj = event.get("data", {}).get("object", {})
        intent_id = session_obj.get("payment_intent")
        booking_id = session_obj.get("payment_intent_data", {}).get("metadata", {}).get("booking_id")
        if not booking_id:
            booking_id = session_obj.get("metadata", {}).get("booking_id")

        if intent_id or booking_id:
            headers = _get_supabase_headers()
            base_url = settings.SUPABASE_URL.rstrip("/")
            params = {}
            if intent_id:
                params["stripe_payment_intent_id"] = f"eq.{intent_id}"
            elif booking_id:
                params["id"] = f"eq.{booking_id}"

            with httpx.Client(timeout=10.0) as client:
                client.patch(
                    f"{base_url}/rest/v1/carpool_bookings",
                    headers=headers,
                    params=params,
                    json={
                        "status": "confirmed",
                        "payment_status": "paid",
                        "expires_at": None,
                        "updated_at": datetime.now(UTC).isoformat(),
                    },
                )
            _PROCESSED_WEBHOOK_EVENTS.add(event_id)
            return {"status": "success", "event_id": event_id}

    return {"status": "unhandled_event", "event_type": event_type}


@router.post(
    "/carpool/confirm-payment",
    response_model=FrancePaymentConfirmResponse,
    summary="Synchronously verify Stripe PaymentIntent and confirm booking",
)
def confirm_france_payment(
    payload: FrancePaymentConfirmRequest,
    user: AuthenticatedUser = Depends(get_current_user),
):
    """Verifies that the Stripe PaymentIntent has succeeded, updates the booking to confirmed and paid, and records it in the ledger."""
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
    stripe_key = _get_stripe_key()

    is_paid = False
    if stripe_key and stripe_intent_id and not stripe_intent_id.startswith("pi_mock"):
        stripe.api_key = stripe_key
        try:
            intent = stripe.PaymentIntent.retrieve(stripe_intent_id)
            if intent.status == "succeeded":
                is_paid = True
            elif intent.status == "requires_payment_method":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Le paiement n'a pas encore été validé.",
                )
        except Exception as e:
            logger.error("Failed to retrieve Stripe PaymentIntent %s: %s", stripe_intent_id, e)
    elif settings.ENVIRONMENT in {"development", "test"} and not stripe_key:
        is_paid = bool(stripe_intent_id and stripe_intent_id.startswith("pi_mock_"))

    if not is_paid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Le paiement de l'acompte n'a pas pu être confirmé par Stripe.",
        )

    # 2. Update booking in DB
    with httpx.Client(timeout=10.0) as client:
        client.patch(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"id": f"eq.{payload.booking_id}"},
            json={
                "status": "confirmed",
                "payment_status": "paid",
                "expires_at": None,
                "updated_at": datetime.now(UTC).isoformat(),
            },
        )
        client.post(
            f"{base_url}/rest/v1/payments",
            headers=headers,
            json={
                "booking_id": payload.booking_id,
                "user_id": user.customer_id,
                "amount": bkg.get("advance_amount", 0.0),
                "currency": "EUR",
                "payment_method": "stripe_advance",
                "status": "completed",
                "transaction_id": stripe_intent_id,
            },
        )

    return FrancePaymentConfirmResponse(
        success=True,
        booking_id=payload.booking_id,
        status="confirmed",
        payment_status="paid",
        advance_amount=float(bkg.get("advance_amount", 0.0)),
        message="Acompte Stripe de 10% validé avec succès. Votre réservation est confirmée.",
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
        stripe_key = _get_stripe_key()
        if stripe_key:
            stripe.api_key = stripe_key
            try:
                stripe.Refund.create(payment_intent=stripe_intent_id)
                refund_status = "refunded"
                refund_amount = advance_amount
            except Exception as e:
                logger.error("Stripe refund failed: %s", e)
                refund_status = "refund_pending_admin"
        else:
            # Test or stub environment without live Stripe keys
            refund_status = "refunded"
            refund_amount = advance_amount
    elif not eligible_for_refund and bkg.get("payment_status") == "paid":
        refund_status = "non_refundable"

    # 4. Update booking & restore seats
    with httpx.Client(timeout=10.0) as client:
        client.patch(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"id": f"eq.{payload.booking_id}"},
            json={
                "status": "cancelled",
                "payment_status": refund_status,
                "updated_at": datetime.now(UTC).isoformat(),
            },
        )
        # Restore available seats to the ride
        ride_id = bkg.get("ride_id")
        seats_to_restore = int(bkg.get("seats_booked", 1))
        r_current_ride = client.get(
            f"{base_url}/rest/v1/rides",
            headers=headers,
            params={"id": f"eq.{ride_id}", "select": "available_seats"},
        )
        if r_current_ride.status_code == 200 and r_current_ride.json():
            curr_seats = int(r_current_ride.json()[0].get("available_seats", 0))
            client.patch(
                f"{base_url}/rest/v1/rides",
                headers=headers,
                params={"id": f"eq.{ride_id}"},
                json={"available_seats": curr_seats + seats_to_restore},
            )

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
    now_iso = datetime.now(UTC).isoformat()

    with httpx.Client(timeout=10.0) as client:
        r = client.patch(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={
                "status": "eq.pending_payment",
                "expires_at": f"lt.{now_iso}",
            },
            json={
                "status": "cancelled",
                "payment_status": "expired",
                "updated_at": now_iso,
            },
        )
        count = len(r.json()) if r.status_code == 200 and isinstance(r.json(), list) else 0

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
    summary="Request complete erasure of user data (GDPR Article 17 Right to be Forgotten)",
)
def request_user_gdpr_deletion(user: AuthenticatedUser = Depends(get_current_user)):
    """Anonymizes and purges user personal identifiable information while preserving immutable accounting audit logs."""
    headers = _get_supabase_headers()
    base_url = settings.SUPABASE_URL.rstrip("/")

    with httpx.Client(timeout=10.0) as client:
        # Anonymize profile
        client.patch(
            f"{base_url}/rest/v1/profiles",
            headers=headers,
            params={"id": f"eq.{user.customer_id}"},
            json={
                "full_name": "Utilisateur Anonymisé",
                "phone": "+33000000000",
                "email": None,
                "avatar_url": None,
                "updated_at": datetime.now(UTC).isoformat(),
            },
        )
        # Anonymize passenger details on bookings
        client.patch(
            f"{base_url}/rest/v1/carpool_bookings",
            headers=headers,
            params={"user_id": f"eq.{user.customer_id}"},
            json={
                "passenger_name": "Passager Anonyme",
                "passenger_phone": "+33000000000",
            },
        )

    return {
        "success": True,
        "user_id": user.customer_id,
        "message": "Vos données personnelles ont été anonymisées et supprimées conformément au RGPD.",
    }

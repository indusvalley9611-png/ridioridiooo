"""NEXORA RIDE - Rides Booking REST API Router."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy import desc
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.app.auth import AuthenticatedUser, get_current_user
from backend.app.config import settings
from backend.app.database import get_db
from backend.app.models.booking import Booking, BookingStatus
from backend.app.pricing import calculate_authoritative_fare
from backend.app.schemas.booking import (
    BookingListResponse,
    BookingResponse,
    CancelBookingRequest,
    CreateBookingRequest,
    LocationSchema,
)

router = APIRouter(prefix="/api/v1/rides", tags=["Rides"])

ACTIVE_BOOKING_STATUSES = {
    BookingStatus.REQUESTED.value,
    BookingStatus.SEARCHING.value,
    BookingStatus.ASSIGNED.value,
    BookingStatus.ARRIVING.value,
    BookingStatus.IN_PROGRESS.value,
}


def _to_booking_response(b: Booking) -> BookingResponse:
    """Converts ORM model to validated Pydantic BookingResponse."""
    return BookingResponse(
        id=b.id,
        customer_id=b.customer_id,
        pickup=LocationSchema(
            name=b.pickup_name,
            address=b.pickup_address,
            latitude=b.pickup_latitude,
            longitude=b.pickup_longitude,
            is_demo=b.pickup_is_demo,
        ),
        destination=LocationSchema(
            name=b.destination_name,
            address=b.destination_address,
            latitude=b.destination_latitude,
            longitude=b.destination_longitude,
            is_demo=b.destination_is_demo,
        ),
        ride_category=b.ride_category,
        estimated_distance_km=b.estimated_distance_km,
        estimated_duration_minutes=b.estimated_duration_minutes,
        estimated_fare_min=b.estimated_fare_min,
        estimated_fare_max=b.estimated_fare_max,
        currency=b.currency,
        status=b.status,
        created_at=b.created_at,
        updated_at=b.updated_at,
        cancelled_at=b.cancelled_at,
        cancellation_reason=b.cancellation_reason,
    )


@router.post(
    "",
    response_model=BookingResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new ride request",
)
def create_ride(
    payload: CreateBookingRequest,
    db: Session = Depends(get_db),
    customer: AuthenticatedUser = Depends(get_current_user),
    idempotency_key_header: str | None = Header(None, alias="Idempotency-Key"),
):
    """Creates a persistent ride booking request after strictly calculating authoritative fare.

    Enforces:
    - Composite customer idempotency (safe against retries and races)
    - Active bookings limit per user
    - Geometric distance validation and server-authoritative fare calculation
    """
    idempotency_key = (payload.idempotency_key or idempotency_key_header or "").strip() or None

    # 1. Check France Taxi Prohibition (Code des transports L3132-1: Carpool only)
    is_france_location = (
        41.0 <= payload.pickup.latitude <= 51.5 and -5.5 <= payload.pickup.longitude <= 10.0
    ) or (bool(customer.phone and customer.phone.startswith("+33")))
    if is_france_location and not settings.FR_TAXI_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Taxi and on-demand rides are not available in France. Only peer-to-peer carpool is permitted (Code des transports L3132-1).",
        )

    # 2. Check existing idempotent booking for this customer
    if idempotency_key:
        existing = (
            db.query(Booking)
            .filter(
                Booking.customer_id == customer.customer_id,
                Booking.idempotency_key == idempotency_key,
            )
            .first()
        )
        if existing:
            return _to_booking_response(existing)

    # 2. Check active bookings cap per user
    active_count = (
        db.query(Booking)
        .filter(
            Booking.customer_id == customer.customer_id,
            Booking.status.in_(ACTIVE_BOOKING_STATUSES),
        )
        .count()
    )
    if active_count >= settings.MAX_ACTIVE_BOOKINGS_PER_USER:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Active booking limit reached. You have {active_count} active ride(s). "
                f"Maximum allowed is {settings.MAX_ACTIVE_BOOKINGS_PER_USER}. "
                "Please complete or cancel an existing ride first."
            ),
        )

    # 3. Server-authoritative fare & distance calculation (never trusts client numbers)
    pickup_coords = (payload.pickup.latitude, payload.pickup.longitude)
    dest_coords = (payload.destination.latitude, payload.destination.longitude)

    fare_calc = calculate_authoritative_fare(
        category=payload.ride_category,
        pickup_coords=pickup_coords,
        destination_coords=dest_coords,
        client_distance_km=payload.estimated_distance_km,
        client_duration_minutes=payload.estimated_duration_minutes,
    )

    # 4. Generate unique booking identifier
    ride_id = f"ride_{uuid.uuid4().hex[:12]}"
    now_utc = datetime.now(UTC)

    # 5. Create persistent record with server-calculated values
    booking = Booking(
        id=ride_id,
        customer_id=customer.customer_id,
        pickup_name=payload.pickup.name,
        pickup_address=payload.pickup.address,
        pickup_latitude=payload.pickup.latitude,
        pickup_longitude=payload.pickup.longitude,
        pickup_is_demo=payload.pickup.is_demo,
        destination_name=payload.destination.name,
        destination_address=payload.destination.address,
        destination_latitude=payload.destination.latitude,
        destination_longitude=payload.destination.longitude,
        destination_is_demo=payload.destination.is_demo,
        ride_category=fare_calc.category,
        estimated_distance_km=fare_calc.validated_distance_km,
        estimated_duration_minutes=fare_calc.validated_duration_minutes,
        estimated_fare_min=fare_calc.fare_min,
        estimated_fare_max=fare_calc.fare_max,
        currency="INR",
        status=BookingStatus.REQUESTED.value,
        idempotency_key=idempotency_key,
        created_at=now_utc,
        updated_at=now_utc,
    )

    try:
        db.add(booking)
        db.commit()
        db.refresh(booking)
        return _to_booking_response(booking)
    except IntegrityError as exc:
        # Race condition on composite idempotency key (customer_id, idempotency_key)
        db.rollback()
        if idempotency_key:
            existing = (
                db.query(Booking)
                .filter(
                    Booking.customer_id == customer.customer_id,
                    Booking.idempotency_key == idempotency_key,
                )
                .first()
            )
            if existing:
                return _to_booking_response(existing)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Conflict processing booking request. Please retry.",
        ) from exc


@router.get(
    "",
    response_model=BookingListResponse,
    summary="List customer bookings",
)
def list_rides(
    status_filter: str | None = Query(
        None, alias="status", description="Filter by status (e.g. requested, completed, cancelled)"
    ),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    customer: AuthenticatedUser = Depends(get_current_user),
):
    """Returns bookings belonging strictly to the authenticated customer."""
    query = db.query(Booking).filter(Booking.customer_id == customer.customer_id)

    if status_filter:
        clean_status = status_filter.strip().lower()
        valid_statuses = {s.value for s in BookingStatus}
        if clean_status not in valid_statuses:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid status filter '{status_filter}'. Allowed: {sorted(valid_statuses)}",
            )
        query = query.filter(Booking.status == clean_status)

    total = query.count()
    records = query.order_by(desc(Booking.created_at)).offset(offset).limit(limit).all()

    return BookingListResponse(
        bookings=[_to_booking_response(b) for b in records],
        total=total,
    )


@router.get(
    "/{ride_id}",
    response_model=BookingResponse,
    summary="Get single ride booking",
)
def get_ride(
    ride_id: str,
    db: Session = Depends(get_db),
    customer: AuthenticatedUser = Depends(get_current_user),
):
    """Retrieves a single booking only if the requesting customer owns it.

    Returns 404 (not 403) for other users' bookings to prevent ID enumeration.
    """
    booking = db.query(Booking).filter(Booking.id == ride_id).first()
    if not booking or booking.customer_id != customer.customer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Ride booking '{ride_id}' not found",
        )

    return _to_booking_response(booking)


@router.post(
    "/{ride_id}/cancel",
    response_model=BookingResponse,
    summary="Cancel an eligible ride booking",
)
def cancel_ride(
    ride_id: str,
    payload: CancelBookingRequest = CancelBookingRequest(),
    db: Session = Depends(get_db),
    customer: AuthenticatedUser = Depends(get_current_user),
):
    """Cancels an eligible booking using a validated state transition.

    Returns 404 (not 403) for other users' bookings to prevent ID enumeration.
    """
    booking = db.query(Booking).filter(Booking.id == ride_id).first()
    if not booking or booking.customer_id != customer.customer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Ride booking '{ride_id}' not found",
        )

    # Check status transitions
    if booking.status == BookingStatus.CANCELLED.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ride booking is already cancelled",
        )

    if booking.status in (BookingStatus.COMPLETED.value, BookingStatus.IN_PROGRESS.value):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot cancel a ride that is '{booking.status}'",
        )

    now_utc = datetime.now(UTC)
    booking.status = BookingStatus.CANCELLED.value
    booking.cancelled_at = now_utc
    booking.cancellation_reason = payload.reason
    booking.updated_at = now_utc

    db.commit()
    db.refresh(booking)

    return _to_booking_response(booking)

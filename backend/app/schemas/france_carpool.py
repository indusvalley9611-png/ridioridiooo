"""Pydantic schemas for France Carpool, Stripe Payments, and GDPR."""

from pydantic import BaseModel, Field


class FranceCarpoolBookRequest(BaseModel):
    ride_id: str = Field(..., description="UUID of the carpool ride in Supabase")
    seats_booked: int = Field(..., ge=1, le=6, description="Number of seats to reserve")
    passenger_name: str = Field(..., min_length=2, max_length=100)
    passenger_phone: str = Field(..., min_length=8, max_length=20)


class FranceCarpoolBookResponse(BaseModel):
    booking_id: str
    ride_id: str
    booking_code: str
    boarding_pin: str
    total_amount: float
    advance_amount: float  # 10% NEXORA fee
    remaining_due: float  # 90% in-person to driver
    currency: str = "EUR"
    status: str
    payment_status: str
    stripe_client_secret: str | None = None
    stripe_payment_intent_id: str | None = None
    stripe_checkout_url: str | None = None
    expires_at: str | None = None


class FrancePaymentConfirmRequest(BaseModel):
    booking_id: str
    payment_intent_id: str | None = None


class FrancePaymentConfirmResponse(BaseModel):
    success: bool
    booking_id: str
    status: str
    payment_status: str
    advance_amount: float
    message: str


class FranceCarpoolCancelRequest(BaseModel):
    booking_id: str
    reason: str = Field("Cancelled by user", max_length=255)


class FranceCarpoolCancelResponse(BaseModel):
    success: bool
    booking_id: str
    status: str
    refund_status: str  # "refunded" | "non_refundable" | "no_charge"
    refund_amount: float
    message: str


class FranceBoardingConfirmRequest(BaseModel):
    booking_id: str
    boarding_pin: str = Field(..., min_length=4, max_length=4)


class FranceBoardingConfirmResponse(BaseModel):
    success: bool
    booking_id: str
    status: str
    remaining_due_to_collect: float
    currency: str = "EUR"
    message: str


class FrancePriceCapCheckRequest(BaseModel):
    distance_km: float = Field(..., gt=0)
    price_per_seat: float = Field(..., ge=0)


class FrancePriceCapCheckResponse(BaseModel):
    is_valid: bool
    distance_km: float
    price_per_seat: float
    max_allowed_price: float
    rate_per_km: float = 0.20
    currency: str = "EUR"
    error_message: str | None = None


class FranceFinanceStatsResponse(BaseModel):
    total_advances_collected: float
    total_refunds_processed: float
    net_platform_fees: float
    total_confirmed_bookings: int
    period_start: str
    period_end: str
    daily_breakdown: list[dict]
    driver_totals: list[dict]

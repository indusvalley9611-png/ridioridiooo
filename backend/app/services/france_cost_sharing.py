"""Internal French shared-cost quotation primitives. Not a launch authorization.

Only trusted server-side routing and reviewed expense evidence may feed this module.
No public endpoint, payment operation, tax determination or legal approval is implied.
"""
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_CEILING, ROUND_FLOOR
from math import isfinite

import httpx

from backend.app.pricing import haversine_distance_km

IGN_ROUTE_URL = "https://data.geopf.fr/navigation/itineraire"
IGN_RESOURCE = "bdtopo-osrm"
POLICY_VERSION = "fr-equal-share-proposal-v1"
MAX_DISTANCE_METRES = 2_500_000
MAX_DURATION_SECONDS = 172_800
MAX_EXPENSE_CENTS = 1_000_000


class RouteUnavailable(ValueError):
    """No usable provider route; never substitute estimated distance."""


@dataclass(frozen=True)
class VerifiedPoint:
    """Construct only after server-side location/country resolution, never from request JSON."""

    latitude: float
    longitude: float
    country: str

    def __post_init__(self):
        if self.country != "FR":
            raise ValueError("French market requires French endpoints")
        if (
            not isfinite(self.latitude)
            or not isfinite(self.longitude)
            or not -90 <= self.latitude <= 90
            or not -180 <= self.longitude <= 180
        ):
            raise ValueError("Invalid coordinates")


@dataclass(frozen=True)
class RoadRoute:
    origin: VerifiedPoint
    destination: VerifiedPoint
    distance_metres: int
    duration_seconds: int
    resource_version: str

    def __post_init__(self):
        if type(self.distance_metres) is not int or not 0 < self.distance_metres <= MAX_DISTANCE_METRES:
            raise RouteUnavailable("Invalid road distance")
        if type(self.duration_seconds) is not int or not 0 < self.duration_seconds <= MAX_DURATION_SECONDS:
            raise RouteUnavailable("Invalid road duration")
        baseline = haversine_distance_km(
            self.origin.latitude, self.origin.longitude,
            self.destination.latitude, self.destination.longitude,
        ) * 1000
        if baseline < 50 or self.distance_metres < baseline * 0.95:
            raise RouteUnavailable("Inconsistent route endpoints or distance")
        if self.distance_metres > baseline * 6 + 10_000:
            raise RouteUnavailable("Route requires manual review")
        if self.distance_metres / self.duration_seconds > 45:
            raise RouteUnavailable("Unrealistic road duration")
        if not isinstance(self.resource_version, str) or not self.resource_version.strip():
            raise RouteUnavailable("Missing route dataset version")


def _provider_integer(value, rounding, maximum):
    if type(value) not in (float, int):
        raise RouteUnavailable("Invalid provider measurement")
    try:
        number = Decimal(str(value))
        if not number.is_finite() or not 0 < number <= maximum:
            raise RouteUnavailable("Invalid provider measurement")
        return int(number.to_integral_value(rounding=rounding))
    except InvalidOperation as exc:
        raise RouteUnavailable("Invalid provider measurement") from exc


def fetch_ign_road_route(
    client: httpx.Client, origin: VerifiedPoint, destination: VerifiedPoint
) -> RoadRoute:
    """Fixed-provider adapter; caller owns quota, privacy and country-verification gates."""
    if origin == destination:
        raise RouteUnavailable("Identical endpoints")
    try:
        response = client.get(
            IGN_ROUTE_URL,
            params={
                "resource": IGN_RESOURCE,
                "start": f"{origin.longitude},{origin.latitude}",
                "end": f"{destination.longitude},{destination.latitude}",
                "profile": "car",
                "optimization": "fastest",
                "distanceUnit": "meter",
                "timeUnit": "second",
                "crs": "EPSG:4326",
                "geometryFormat": "geojson",
                "getSteps": "false",
                "getBbox": "false",
            },
            timeout=8.0,
            follow_redirects=False,
        )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            raise RouteUnavailable("Invalid provider response")
        if (
            payload.get("resource") != IGN_RESOURCE
            or payload.get("distanceUnit") != "meter"
            or payload.get("timeUnit") != "second"
            or payload.get("profile") != "car"
        ):
            raise RouteUnavailable("Unexpected route provider, units or profile")
        _validate_geometry(payload.get("geometry"), origin, destination)
        return RoadRoute(
            origin=origin,
            destination=destination,
            distance_metres=_provider_integer(payload.get("distance"), ROUND_FLOOR, MAX_DISTANCE_METRES),
            duration_seconds=_provider_integer(payload.get("duration"), ROUND_CEILING, MAX_DURATION_SECONDS),
            resource_version=payload.get("resourceVersion"),
        )
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        raise RouteUnavailable("Verified IGN road route unavailable") from exc


def _validate_geometry(geometry, origin: VerifiedPoint, destination: VerifiedPoint) -> None:
    """Check both snapped endpoints of the provider's road geometry."""
    if not isinstance(geometry, dict) or geometry.get("type") != "LineString":
        raise RouteUnavailable("Missing road geometry")
    points = geometry.get("coordinates")
    if not isinstance(points, list) or len(points) < 2:
        raise RouteUnavailable("Missing road geometry")
    for point, expected in ((points[0], origin), (points[-1], destination)):
        if (
            not isinstance(point, list)
            or len(point) < 2
            or any(type(v) not in (int, float) or not isfinite(v) for v in point[:2])
            or not -180 <= point[0] <= 180
            or not -90 <= point[1] <= 90
        ):
            raise RouteUnavailable("Invalid route geometry")
        if haversine_distance_km(expected.latitude, expected.longitude, point[1], point[0]) > 0.5:
            raise RouteUnavailable("Route endpoint is too far from requested location")


def _cents(value: int, name: str) -> int:
    if type(value) is not int or not 0 <= value <= MAX_EXPENSE_CENTS:
        raise ValueError(f"Invalid {name} cents")
    return value


@dataclass(frozen=True)
class ReviewedExpenses:
    """Reviewed trip-specific expenses: no client-supplied rates or double-counted fuel.

    Mileage-based composite costs must not also include their component costs.
    The evidence reference belongs to a future restricted server-side review record.
    """
    energy_cents: int
    toll_cents: int
    other_eligible_cents: int
    evidence_reference: str
    reviewed_distance_metres: int

    def __post_init__(self):
        for name in ("energy_cents", "toll_cents", "other_eligible_cents"):
            _cents(getattr(self, name), name)
        if not isinstance(self.evidence_reference, str) or not self.evidence_reference.strip():
            raise ValueError("Expense evidence required")
        if type(self.reviewed_distance_metres) is not int or not 0 < self.reviewed_distance_metres <= MAX_DISTANCE_METRES:
            raise ValueError("Invalid reviewed distance")
        if self.total_cents > MAX_EXPENSE_CENTS:
            raise ValueError("Expense total exceeds review limit")

    @property
    def total_cents(self) -> int:
        return self.energy_cents + self.toll_cents + self.other_eligible_cents


@dataclass(frozen=True)
class PaymentAllocation:
    gross_cents: int
    platform_fee_cents: int
    driver_allocation_cents: int


def allocate_payment(gross_cents: int) -> PaymentAllocation:
    """10% gross platform fee rounded half-up, 90% residual; not net Stripe proceeds."""
    _cents(gross_cents, "gross")
    fee = (gross_cents + 5) // 10
    return PaymentAllocation(gross_cents, fee, gross_cents - fee)


@dataclass(frozen=True)
class CostSharingQuote:
    policy_version: str
    route: RoadRoute
    expenses: ReviewedExpenses
    passenger_capacity: int
    maximum_driver_reimbursement_per_seat_cents: int
    passenger_payment_per_seat: PaymentAllocation
    minimum_driver_own_cost_at_full_capacity_cents: int


def quote_shared_cost(
    route: RoadRoute,
    expenses: ReviewedExpenses,
    passenger_capacity: int,
    requested_gross_per_seat_cents: int,
) -> CostSharingQuote:
    """Conservative equal-share proposal (not a statutory tariff).

    All passengers share the entire one-way trip. Partial legs, round trips and
    subsidies require separate policies. Driver bears rounding remainder and
    empty-seat costs. Fee is included in passenger gross, not driver reimbursement.
    """
    if type(passenger_capacity) is not int or not 1 <= passenger_capacity <= 7:
        raise ValueError("Invalid passenger capacity")
    if expenses.reviewed_distance_metres != route.distance_metres:
        raise ValueError("Expense review does not match road route")
    max_share = expenses.total_cents // (passenger_capacity + 1)
    payment = allocate_payment(requested_gross_per_seat_cents)
    # Round the theoretical 90% share upward to ensure that splitting seats
    # across separate payments or one multi-seat payment never exceeds the cap.
    worst_case_per_seat = (payment.gross_cents * 9 + 9) // 10
    if worst_case_per_seat > max_share or (max_share == 0 and payment.gross_cents != 0):
        raise ValueError("Requested reimbursement exceeds equal-share cost limit")
    driver_cost = expenses.total_cents - passenger_capacity * worst_case_per_seat
    return CostSharingQuote(
        POLICY_VERSION, route, expenses, passenger_capacity, max_share, payment, driver_cost
    )

"""Network-isolated tests for French route and cost-sharing primitives."""
from dataclasses import replace

import httpx
import pytest

from backend.app.services.france_cost_sharing import (
    IGN_RESOURCE,
    IGN_ROUTE_URL,
    ReviewedExpenses,
    RoadRoute,
    RouteUnavailable,
    VerifiedPoint,
    allocate_payment,
    fetch_ign_road_route,
    quote_shared_cost,
)

ORIGIN = VerifiedPoint(48.849319, 2.337306, "FR")
DESTINATION = VerifiedPoint(48.852891, 2.367776, "FR")


def sample_payload():
    return {
        "resource": IGN_RESOURCE,
        "profile": "car",
        "resourceVersion": "synthetic-test-version",
        "distanceUnit": "meter",
        "timeUnit": "second",
        "distance": 3500.7,
        "duration": 660.2,
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [ORIGIN.longitude, ORIGIN.latitude],
                [DESTINATION.longitude, DESTINATION.latitude],
            ],
        },
    }


def fake_client(payload=None, status_code=200):
    def handler(request):
        assert str(request.url).split("?")[0] == IGN_ROUTE_URL
        assert request.url.params["resource"] == IGN_RESOURCE
        assert request.url.params["profile"] == "car"
        assert request.url.params["distanceUnit"] == "meter"
        assert request.url.params["timeUnit"] == "second"
        assert request.url.params["start"] == f"{ORIGIN.longitude},{ORIGIN.latitude}"
        return httpx.Response(status_code, json=payload)

    return httpx.Client(transport=httpx.MockTransport(handler))


def route():
    with fake_client(sample_payload()) as client:
        return fetch_ign_road_route(client, ORIGIN, DESTINATION)


def test_server_road_distance_and_duration_are_taken_from_provider():
    result = route()
    assert result.distance_metres == 3500
    assert result.duration_seconds == 661
    assert result.resource_version == "synthetic-test-version"


@pytest.mark.parametrize("status_code", [301, 400, 429, 500, 503])
def test_provider_failures_never_fall_back(status_code):
    with fake_client(sample_payload(), status_code) as client, pytest.raises(RouteUnavailable):
        fetch_ign_road_route(client, ORIGIN, DESTINATION)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("resource", "other"),
        ("profile", "pedestrian"),
        ("distanceUnit", "kilometer"),
        ("timeUnit", "minute"),
        ("distance", None),
        ("distance", -1),
        ("distance", 0),
        ("distance", 20),
        ("distance", 999_999_999),
        ("distance", "3500"),
        ("distance", True),
        ("duration", 0),
        ("duration", 1),
        ("resourceVersion", ""),
        ("geometry", None),
        ("geometry", {"type": "LineString", "coordinates": [[0, 0], [1, 1]]}),
    ],
)
def test_invalid_route_evidence_is_rejected(field, value):
    payload = sample_payload()
    payload[field] = value
    with fake_client(payload) as client, pytest.raises(RouteUnavailable):
        fetch_ign_road_route(client, ORIGIN, DESTINATION)


def test_country_and_identical_endpoint_rejected():
    with pytest.raises(ValueError):
        VerifiedPoint(13.0, 77.0, "IN")
    with fake_client(sample_payload()) as client, pytest.raises(RouteUnavailable):
        fetch_ign_road_route(client, ORIGIN, ORIGIN)


def test_long_trip_with_tolls_and_driver_share():
    road = RoadRoute(
        ORIGIN, VerifiedPoint(45.764, 4.8357, "FR"), 465_000, 18_000, "fixture"
    )
    expenses = ReviewedExpenses(6000, 2500, 1500, "review-fixture", 465_000)
    result = quote_shared_cost(road, expenses, 3, 2500)
    assert result.maximum_driver_reimbursement_per_seat_cents == 2500
    assert result.passenger_payment_per_seat.platform_fee_cents == 250
    assert result.passenger_payment_per_seat.driver_allocation_cents == 2250
    assert result.minimum_driver_own_cost_at_full_capacity_cents == 3250
    with pytest.raises(ValueError):
        quote_shared_cost(road, expenses, 3, 3000)


def test_short_trip_expense_evidence_bound_to_route():
    road = route()
    expenses = ReviewedExpenses(200, 0, 100, "review-fixture", road.distance_metres)
    assert quote_shared_cost(road, expenses, 2, 100).maximum_driver_reimbursement_per_seat_cents == 100
    with pytest.raises(ValueError):
        quote_shared_cost(road, replace(expenses, reviewed_distance_metres=3501), 2, 100)
    with pytest.raises(ValueError):
        replace(expenses, evidence_reference="")
    with pytest.raises(ValueError):
        replace(expenses, energy_cents=-10)


@pytest.mark.parametrize("capacity", [0, 8, True, 1.5])
def test_invalid_capacity(capacity):
    road = route()
    expenses = ReviewedExpenses(1000, 0, 0, "review-fixture", road.distance_metres)
    with pytest.raises(ValueError):
        quote_shared_cost(road, expenses, capacity, 100)


@pytest.mark.parametrize("gross", [-1, 10.5, True, 1_000_001])
def test_invalid_money(gross):
    with pytest.raises(ValueError):
        allocate_payment(gross)


def test_money_conservation_and_rounding():
    for gross in range(10001):
        allocation = allocate_payment(gross)
        assert allocation.platform_fee_cents + allocation.driver_allocation_cents == gross
        assert allocation.platform_fee_cents == (gross + 5) // 10
    assert allocate_payment(10_000).driver_allocation_cents == 9000
    assert allocate_payment(10_000).platform_fee_cents == 1000


def test_booking_grouping_cannot_exceed_reviewed_share():
    road = route()
    for max_share in range(1, 101):
        for capacity in range(1, 8):
            expenses = ReviewedExpenses(max_share * (capacity + 1), 0, 0, "review-fixture", road.distance_metres)
            for gross in range(max_share, max_share * 2 + 1):
                try:
                    quote_shared_cost(road, expenses, capacity, gross)
                except ValueError:
                    continue
                for seats in range(1, capacity + 1):
                    assert allocate_payment(gross * seats).driver_allocation_cents <= max_share * seats


def test_zero_cost_requires_zero_price():
    road = route()
    expenses = ReviewedExpenses(0, 0, 0, "review-fixture", road.distance_metres)
    assert quote_shared_cost(road, expenses, 1, 0).passenger_payment_per_seat.gross_cents == 0
    with pytest.raises(ValueError):
        quote_shared_cost(road, expenses, 1, 1)

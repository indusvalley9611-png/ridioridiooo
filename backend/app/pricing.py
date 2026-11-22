"""NEXORA RIDE - Server-Authoritative Pricing & Route Verification.

Mirrors the client fare estimation algorithm in src/services/fareEstimation.ts:
- Bike: base 25, perKm 12, perMin 1.0, minimum 30
- Auto: base 30, perKm 15, perMin 1.5, minimum 40
- Cab:  base 50, perKm 20, perMin 2.0, minimum 80
- Range: -10% / +10%

Enforces:
- Haversine distance consistency check (rejects spoofed or manipulated distances)
- Server-authoritative calculation of duration if missing or invalid
- Never trust client-provided fare amounts
"""

import math

from fastapi import HTTPException, status
from pydantic import BaseModel

# Exact parameters matching src/services/fareEstimation.ts
FARE_CONFIGS: dict[str, dict[str, float]] = {
    "bike": {
        "base_fare": 25.0,
        "per_km_rate": 12.0,
        "per_minute_rate": 1.0,
        "minimum_fare": 30.0,
    },
    "auto": {
        "base_fare": 30.0,
        "per_km_rate": 15.0,
        "per_minute_rate": 1.5,
        "minimum_fare": 40.0,
    },
    "cab": {
        "base_fare": 50.0,
        "per_km_rate": 20.0,
        "per_minute_rate": 2.0,
        "minimum_fare": 80.0,
    },
}

AVERAGE_SPEEDS_KMH: dict[str, float] = {
    "bike": 25.0,
    "auto": 20.0,
    "cab": 22.0,
}

EARTH_RADIUS_KM = 6371.0


class ServerFareEstimate(BaseModel):
    category: str
    fare: int
    fare_min: int
    fare_max: int
    validated_distance_km: float
    validated_duration_minutes: int
    currency: str = "INR"


def haversine_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculates great-circle distance between two GPS coordinates in kilometers."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = math.sin(delta_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * (
        math.sin(delta_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return EARTH_RADIUS_KM * c


def estimate_duration_minutes(distance_km: float, category: str) -> int:
    """Estimates realistic travel duration in minutes based on urban transit speeds."""
    speed = AVERAGE_SPEEDS_KMH.get(category.lower(), 20.0)
    minutes = round((distance_km / speed) * 60.0)
    return max(3, minutes)


def calculate_authoritative_fare(
    category: str,
    pickup_coords: tuple[float, float],
    destination_coords: tuple[float, float],
    client_distance_km: float | None = None,
    client_duration_minutes: int | None = None,
) -> ServerFareEstimate:
    """Computes server-authoritative fare and verifies distance against coordinate geometry.

    Rejects fraudulent or wildly inconsistent distances with HTTP 400.
    """
    cat_key = category.strip().lower()
    if cat_key not in FARE_CONFIGS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported ride category '{category}'. Allowed: {list(FARE_CONFIGS.keys())}",
        )

    config = FARE_CONFIGS[cat_key]

    lat1, lon1 = pickup_coords
    lat2, lon2 = destination_coords

    # Compute straight-line baseline
    straight_line_km = haversine_distance_km(lat1, lon1, lat2, lon2)

    # Validate coordinates are not identical / distance not practically 0 for a trip
    if straight_line_km < 0.05:  # less than 50 meters
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pickup and destination locations are too close to form a valid trip.",
        )

    # Determine validated road distance
    if client_distance_km is not None and client_distance_km > 0:
        # Physical road distance cannot be shorter than straight-line distance
        # Allow 15% tolerance for small GPS jitter or rounding
        min_feasible = straight_line_km * 0.85
        # Road distance rarely exceeds 4x straight-line distance in urban geography
        max_feasible = max(straight_line_km * 4.0 + 3.0, 10.0)

        if client_distance_km < min_feasible or client_distance_km > max_feasible:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Provided distance ({client_distance_km:.2f} km) is inconsistent with route "
                    f"coordinates (straight-line distance is {straight_line_km:.2f} km)."
                ),
            )
        distance_km = round(client_distance_km, 2)
    else:
        # Approximated urban road factor (~1.25x straight line)
        distance_km = round(max(straight_line_km * 1.25, 0.5), 2)

    # Validate or compute duration
    if client_duration_minutes is not None and client_duration_minutes > 0:
        # Check for absurd durations (e.g. 1000 hours for a 5km ride or 1 minute for a 50km ride)
        min_possible_minutes = max(1, int((distance_km / 120.0) * 60))  # Max speed 120 km/h
        max_possible_minutes = max(30, int((distance_km / 3.0) * 60))  # Min speed 3 km/h
        if (
            client_duration_minutes < min_possible_minutes
            or client_duration_minutes > max_possible_minutes
        ):
            duration_minutes = estimate_duration_minutes(distance_km, cat_key)
        else:
            duration_minutes = client_duration_minutes
    else:
        duration_minutes = estimate_duration_minutes(distance_km, cat_key)

    # Calculate exact fare
    distance_fare = distance_km * config["per_km_rate"]
    duration_fare = duration_minutes * config["per_minute_rate"]
    raw_fare = config["base_fare"] + distance_fare + duration_fare
    fare = max(int(config["minimum_fare"]), int(round(raw_fare)))

    # -10% / +10% interval
    fare_min = max(int(config["minimum_fare"]), int(math.floor(fare * 0.9)))
    fare_max = int(math.ceil(fare * 1.1))

    return ServerFareEstimate(
        category=cat_key,
        fare=fare,
        fare_min=fare_min,
        fare_max=fare_max,
        validated_distance_km=distance_km,
        validated_duration_minutes=duration_minutes,
        currency="INR",
    )

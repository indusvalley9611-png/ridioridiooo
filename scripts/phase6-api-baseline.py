"""Measure an isolated CI API with synthetic data; never target a hosted service."""

import json
import math
import os
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from backend_http_smoke import token

ORIGIN = "http://127.0.0.1:8000"


def measure(path, bearer):
    request = urllib.request.Request(
        ORIGIN + path,
        headers={"Authorization": "Bearer " + bearer, "Accept": "application/json"},
    )
    started = time.perf_counter()
    with urllib.request.urlopen(request, timeout=10) as response:
        assert response.status == 200
        assert response.geturl() == ORIGIN + path
        body = json.loads(response.read())
    elapsed = (time.perf_counter() - started) * 1000
    if path == "/health":
        assert body["status"] == "healthy" and body["environment"] == "test"
    elif path == "/ready":
        assert body["status"] == "ready"
    else:
        assert body["total"] == 0 and body["bookings"] == []
    return elapsed


def main():
    if os.environ.get("ENVIRONMENT") != "test" or os.environ.get("BACKEND_PREVIEW_URL", ORIGIN) != ORIGIN:
        raise SystemExit("Isolated local test only")
    bearer = token("ci-performance-read-only")
    measure("/health", bearer)
    results = {}
    for path in ("/health", "/ready", "/api/v1/rides"):
        started = time.perf_counter()
        with ThreadPoolExecutor(max_workers=4) as executor:
            values = sorted(executor.map(lambda _: measure(path, bearer), range(16)))
        duration = time.perf_counter() - started
        results[path] = {
            "requests": len(values), "concurrency": 4,
            "p50_ms": round(values[math.ceil(len(values) * 0.5) - 1], 2),
            "p95_ms": round(values[math.ceil(len(values) * 0.95) - 1], 2),
            "max_ms": round(values[-1], 2),
            "requests_per_second": round(len(values) / duration, 2),
        }
    print("PHASE6_API_BASELINE " + json.dumps(results, sort_keys=True))


if __name__ == "__main__":
    main()

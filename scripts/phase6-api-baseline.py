"""Measure an isolated CI API with synthetic data; never target a hosted service."""

import json
import math
import os
import time
import urllib.request
from urllib.parse import urlsplit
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
    db = urlsplit(os.environ.get("DATABASE_URL", ""))
    if db.hostname not in {"127.0.0.1", "localhost", "::1"} or db.path != "/nexora_test":
        raise SystemExit("Disposable loopback CI database required")
    if os.environ.get("SUPABASE_URL") != "https://test.supabase.co" or os.environ.get("FRANCE_PAYMENTS_ENABLED") != "false":
        raise SystemExit("Synthetic auth and disabled payments required")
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
    # Fixed loopback only. Unique synthetic sessions exercise the real auth and
    # database read path without bypassing per-session throttling or calling vendors.
    stages = []
    for users in (20, 50, 100):
        bearers = [token(f"ci-capacity-{users}-{index}") for index in range(users)]
        for path in ("/health", "/ready", "/api/v1/rides"):
            started = time.perf_counter()
            def attempt(bearer):
                try:
                    return measure(path, bearer)
                except Exception:
                    return None
            with ThreadPoolExecutor(max_workers=users) as executor:
                responses = list(executor.map(attempt, bearers))
            elapsed = time.perf_counter() - started
            successful = sorted(value for value in responses if value is not None)
            failures = len(responses) - len(successful)
            p95 = round(successful[math.ceil(len(successful) * 0.95) - 1], 2) if successful else None
            stages.append({"path": path, "concurrent_users": users, "requests": len(responses),
                           "failures": failures, "failure_rate": failures / len(responses),
                           "p95_ms": p95, "requests_per_second": round(len(responses) / elapsed, 2),
                           "target_met": failures / len(responses) < 0.01 and p95 is not None and p95 < 500})
    print("YANA_ISOLATED_CAPACITY " + json.dumps(stages, sort_keys=True))
    # Latency is diagnostic on shared CI runners; functional failures are a release gate.
    if any(stage["failures"] for stage in stages):
        raise AssertionError("Isolated load requests failed")


if __name__ == "__main__":
    main()

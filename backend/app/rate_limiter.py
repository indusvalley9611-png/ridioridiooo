"""NEXORA RIDE - In-Memory Sliding-Window Rate Limiter.

Note: This implementation is in-memory and per-process. For multi-worker or
horizontally scaled deployments, configure a centralized cache such as Redis.
"""

import threading
import time
from collections import OrderedDict
from hashlib import sha256

from fastapi import HTTPException, Request, status


class SlidingWindowRateLimiter:
    """Thread-safe sliding window rate limiter."""

    def __init__(self, max_requests: int = 60, window_seconds: int = 60, max_keys: int = 10000):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._history: OrderedDict[str, list[float]] = OrderedDict()
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            # Oldest last-seen buckets are first; expire inactive clients.
            cutoff = now - self.window_seconds
            while self._history:
                oldest_key = next(iter(self._history))
                if self._history[oldest_key][-1] > cutoff:
                    break
                self._history.popitem(last=False)
            if key not in self._history and len(self._history) >= self.max_keys:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limiter temporarily at capacity.",
                    headers={"Retry-After": str(self.window_seconds)},
                )
            timestamps = self._history.get(key, [])
            # Evict timestamps outside the sliding window
            recent = [t for t in timestamps if t > cutoff]

            if len(recent) >= self.max_requests:
                oldest = recent[0]
                retry_after = max(1, int(self.window_seconds - (now - oldest)))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Rate limit exceeded. Maximum {self.max_requests} requests per {self.window_seconds}s.",
                    headers={"Retry-After": str(retry_after)},
                )

            recent.append(now)
            self._history[key] = recent
            self._history.move_to_end(key)


# Default global rate limiter: 120 requests per minute per IP / User
global_rate_limiter = SlidingWindowRateLimiter(max_requests=120, window_seconds=60)


def rate_limit_dependency(request: Request) -> None:
    """Dependency that applies rate limiting per client IP or authenticated subject."""
    # Health checks are intentionally unmetered. Webhooks are metered by source IP;
    # signature verification remains the authorization boundary.
    path = request.url.path
    if path.endswith("/health"):
        return

    # Never trust an unverified JWT subject for rate limiting. A token fingerprint
    # preserves a stable bucket without parsing attacker-controlled claims.
    auth_header = request.headers.get("Authorization", "")
    key: str | None = None
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        if token:
            key = f"token:{sha256(token.encode('utf-8')).hexdigest()[:24]}"

    if not key:
        client_host = request.client.host if request.client else "unknown"
        forwarded_for = request.headers.get("X-Forwarded-For")
        if forwarded_for:
            client_host = forwarded_for.split(",")[0].strip()
        key = f"ip:{client_host}"
    else:
        key = key

    global_rate_limiter.check(key)


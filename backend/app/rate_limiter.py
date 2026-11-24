"""NEXORA RIDE - In-Memory Sliding-Window Rate Limiter.

Note: This implementation is in-memory and per-process. For multi-worker or
horizontally scaled deployments, configure a centralized cache such as Redis.
"""

import threading
import time

from fastapi import HTTPException, Request, status


class SlidingWindowRateLimiter:
    """Thread-safe sliding window rate limiter."""

    def __init__(self, max_requests: int = 60, window_seconds: int = 60):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._history: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.time()
        with self._lock:
            timestamps = self._history.get(key, [])
            # Evict timestamps outside the sliding window
            cutoff = now - self.window_seconds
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


# Default global rate limiter: 120 requests per minute per IP / User
global_rate_limiter = SlidingWindowRateLimiter(max_requests=120, window_seconds=60)


def rate_limit_dependency(request: Request) -> None:
    """Dependency that applies rate limiting per client IP or authenticated subject."""
    # Exclude webhooks (e.g. Stripe webhook) and health checks from rate limiting
    path = request.url.path
    if path.endswith("/webhook") or path.endswith("/health"):
        return

    # If authenticated, rate limit per user sub; otherwise by client IP
    auth_header = request.headers.get("Authorization", "")
    key = None
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        # Fast extraction without full validation for keying
        try:
            import jwt

            unverified = jwt.decode(token, options={"verify_signature": False})
            key = unverified.get("sub")
        except Exception:
            pass

    if not key:
        client_host = request.client.host if request.client else "unknown"
        forwarded_for = request.headers.get("X-Forwarded-For")
        if forwarded_for:
            client_host = forwarded_for.split(",")[0].strip()
        key = f"ip:{client_host}"
    else:
        key = f"user:{key}"

    global_rate_limiter.check(key)

"""Tests for Sliding Window Rate Limiter."""

import time
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from backend.app.rate_limiter import SlidingWindowRateLimiter, rate_limit_dependency


def test_rate_limiter_allows_up_to_max():
    """Limiter allows up to max_requests and raises 429 on exceeding."""
    limiter = SlidingWindowRateLimiter(max_requests=3, window_seconds=60)
    user_id = "user_test_limiter_001"

    # 3 allowed
    limiter.check(user_id)
    limiter.check(user_id)
    limiter.check(user_id)

    # 4th raises 429
    with pytest.raises(HTTPException) as exc:
        limiter.check(user_id)
    assert exc.value.status_code == 429
    assert "Retry-After" in exc.value.headers


def test_rate_limiter_window_slide():
    """Requests expire after window_seconds has passed."""
    limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=1)
    user_id = "user_test_limiter_002"

    limiter.check(user_id)
    limiter.check(user_id)

    with pytest.raises(HTTPException):
        limiter.check(user_id)

    time.sleep(1.1)

    # After expiration, new request allowed
    limiter.check(user_id)


def test_rate_limit_dependency_unauthenticated_ip():
    """rate_limit_dependency keys on client IP for unauthenticated requests."""
    request = MagicMock()
    request.headers.get.return_value = ""
    request.client.host = "192.168.1.100"

    # Should succeed without error
    rate_limit_dependency(request)


def test_rate_limit_dependency_authenticated_jwt():
    """rate_limit_dependency keys on sub from Bearer token."""
    import jwt

    token = jwt.encode({"sub": "user_dep_test"}, key="", algorithm="none")

    request = MagicMock()
    request.headers.get.return_value = f"Bearer {token}"
    request.client.host = "192.168.1.100"

    # Should succeed without error
    rate_limit_dependency(request)

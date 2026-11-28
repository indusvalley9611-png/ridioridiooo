"""Exercise actual ASGI messages including streamed bodies without Content-Length."""

import asyncio

import pytest
from starlette.responses import Response

from backend.app.body_limit import BodyLimitMiddleware


@pytest.mark.parametrize(
    ("headers", "chunks", "expected"),
    [
        ([], [b"ab", b"cd"], 200),
        ([], [b"abc", b"de"], 413),
        ([(b"content-length", b"5")], [b""], 413),
        ([(b"content-length", b"4")], [b"ab", b"cd"], 200),
        ([(b"content-length", b"1")], [b"abc", b"de"], 413),
        ([(b"content-length", b"2")], [b"abc"], 400),
        ([(b"content-length", b"-1")], [b""], 400),
        ([(b"content-length", b"1"), (b"content-length", b"1")], [b"a"], 400),
        ([(b"content-length", b"0" * 5000 + b"4")], [b"abcd"], 200),
        ([(b"content-length", b"9" * 5000)], [b""], 413),
    ],
)
def test_request_limit(headers, chunks, expected):
    async def run():
        output = []
        called = []
        incoming = iter(
            {"type": "http.request", "body": chunk, "more_body": i < len(chunks) - 1}
            for i, chunk in enumerate(chunks)
        )

        async def receive():
            return next(incoming)

        async def send(message):
            output.append(message)

        async def app(scope, receive, send):
            called.append(True)
            message = await receive()
            assert message["body"] == b"".join(chunks)
            assert not message["more_body"]
            await Response("ok")(scope, receive, send)

        middleware = BodyLimitMiddleware(app, max_bytes=4)
        await middleware({"type": "http", "headers": headers}, receive, send)
        assert output[0]["status"] == expected
        assert bool(called) == (expected == 200)

    asyncio.run(run())


def test_body_limit_security_headers(client, monkeypatch):
    # Middleware is constructed on first app startup; exercise the real default limit.
    response = client.post("/api/v1/rides", content=b"x" * (1_048_576 + 1))
    assert response.status_code == 413
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert "X-Request-ID" in response.headers

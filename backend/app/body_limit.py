"""Bound incoming HTTP request bodies before passing them to application handlers."""

from starlette.datastructures import Headers
from starlette.responses import JSONResponse


class BodyLimitMiddleware:
    def __init__(self, app, max_bytes: int):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def reject(code):
            detail = "Payload too large" if code == 413 else "Invalid Content-Length"
            response = JSONResponse({"detail": detail}, status_code=code)
            await response(scope, receive, send)

        lengths = Headers(scope=scope).getlist("content-length")
        if lengths:
            if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
                await reject(400)
                return
            # Compare before integer conversion, including arbitrarily long values.
            declared = lengths[0].lstrip("0") or "0"
            limit = str(self.max_bytes)
            if len(declared) > len(limit) or (
                len(declared) == len(limit) and declared > limit
            ):
                await reject(413)
                return

        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > self.max_bytes:
                await reject(413)
                return
            body.extend(chunk)
            if not message.get("more_body", False):
                break

        if lengths and len(body) != int(declared):
            await reject(400)
            return

        sent = False

        async def replay():
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        await self.app(scope, replay, send)

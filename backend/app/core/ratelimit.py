import threading
import time
from collections import defaultdict, deque

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import get_settings


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Simple per-IP sliding-window rate limiter for single-instance deployments."""

    def __init__(self, app):
        super().__init__(app)
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next):
        if request.url.path.endswith("/health"):
            return await call_next(request)
        limit = get_settings().rate_limit_per_minute
        if limit <= 0:
            return await call_next(request)

        now = time.monotonic()
        window = 60.0
        client_ip = request.client.host if request.client else "unknown"
        bucket = "auth" if "/auth/" in request.url.path else "api"
        effective_limit = min(limit, 30) if bucket == "auth" else limit
        key = f"{client_ip}:{bucket}"

        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > window:
                q.popleft()
            if len(q) >= effective_limit:
                retry_after = max(1, int(window - (now - q[0])))
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded. Please try again later.", "code": "rate_limited"},
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)
            # Periodic cleanup to avoid unbounded memory growth
            if len(self._hits) > 5000:
                stale_keys = [k for k, v in self._hits.items() if not v or now - v[-1] > window]
                for k in stale_keys:
                    del self._hits[k]

        return await call_next(request)

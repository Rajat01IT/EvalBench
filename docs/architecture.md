# Architecture

EvalBench uses a decoupled React + FastAPI + SQLAlchemy architecture with optional Celery/Redis background workers.

```mermaid
flowchart LR
  Browser["React 19 + Vite UI"] --> API["FastAPI (/api/v1)"]
  API --> DB["PostgreSQL / SQLite"]
  API --> Redis["Redis Broker/Backend"]
  Redis --> Worker["Celery Worker"]
  API --> Engine["Benchmark Engine"]
  Worker --> Engine
  Engine --> Providers["OpenAI / Gemini / Anthropic / Groq / Compatible"]
  Engine --> Webhooks["Signed Webhooks (HMAC-SHA256)"]
```

## Key Design Decisions

- **Security:** User authentication (`scrypt` + HS256 JWT + hashed personal API tokens), strict `owner_id` data isolation, HKDF-derived Fernet encryption for provider keys, `x-goog-api-key` header auth for Gemini, centralized secret-redacting error sanitizer, SSRF URL validator on provider `base_url` and webhook URLs, and sliding-window rate limiting.
- **Database safety:** Explicit Alembic DDL migrations (`001_initial.py`), SQLite `PRAGMA foreign_keys=ON` & `WAL` mode, isolated `SessionLocal()` inside background tasks/Celery workers, and `asyncio.Lock` serialization for concurrent writes.
- **Reliability:** Cooperative cancellation preserved against completion overwrites, per-model error isolation, shared `httpx.AsyncClient` connection pooling, bounded exponential backoff retries honoring `Retry-After`, and startup crash recovery for stale `running` runs.

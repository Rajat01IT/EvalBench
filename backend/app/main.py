import hashlib
import json
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select

from app.api.routes import auth, benchmarks, datasets, health, models, pricing, prompts, providers, webhooks
from app.benchmark.engine import recover_stale_runs
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
from app.core.logging import configure_logging, get_logger
from app.core.ratelimit import RateLimitMiddleware
from app.core.security import sanitize_error
from app.models import entities  # noqa: F401
from app.models.entities import Dataset, DatasetTestCase, PricingRecord

logger = get_logger("main")

_GLOBAL_PRICING_SEED = [
    ("openai", "gpt-4o-mini", 0.15, 0.60, "2025-01-01", "https://openai.com/api/pricing/ (verify current rates)"),
    ("openai", "gpt-4o", 2.50, 10.00, "2025-01-01", "https://openai.com/api/pricing/ (verify current rates)"),
    ("anthropic", "claude-3-5-haiku-latest", 0.80, 4.00, "2025-01-01", "https://www.anthropic.com/pricing (verify current rates)"),
    ("anthropic", "claude-3-7-sonnet-latest", 3.00, 15.00, "2025-02-24", "https://www.anthropic.com/pricing (verify current rates)"),
    ("gemini", "gemini-1.5-flash", 0.075, 0.30, "2025-01-01", "https://ai.google.dev/pricing (verify current rates)"),
    ("gemini", "gemini-2.0-flash", 0.10, 0.40, "2025-02-01", "https://ai.google.dev/pricing (verify current rates)"),
    ("groq", "llama-3.1-8b-instant", 0.05, 0.08, "2025-01-01", "https://groq.com/pricing/ (verify current rates)"),
    ("groq", "llama-3.3-70b-versatile", 0.59, 0.79, "2025-01-01", "https://groq.com/pricing/ (verify current rates)"),
]


def seed_database() -> None:
    settings = get_settings()
    if not settings.seed_demo_data:
        return
    db = SessionLocal()
    try:
        # Seed public demo dataset if absent
        if not db.scalar(select(Dataset).where(Dataset.is_public_demo.is_(True))):
            samples = [
                ("test_001", "mathematics", "A train travels 120 km in 2 hours. Calculate average speed.", "60 km/h", "numeric_tolerance", {"relative_tolerance": 0.01}),
                ("test_002", "instruction", "Respond with valid JSON containing a key named status.", '{"status":"ok"}', "json_validation", {"json_mode": "keys_only"}),
                ("test_003", "general", "What is the capital of France?", "Paris", "exact_match", {"case_sensitive": False}),
                ("test_004", "reasoning", "If all roses are flowers and some flowers fade quickly, can we conclude that every rose fades quickly?", "No", "contains", {}),
            ]
            digest = hashlib.sha256(json.dumps(samples, sort_keys=True).encode("utf-8")).hexdigest()
            dataset = Dataset(
                owner_id=None,
                name="Demo Reasoning Dataset",
                description="Clearly labeled public sample dataset for demo and smoke testing.",
                source_format="jsonl",
                version=1,
                content_hash=digest,
                is_public_demo=True,
            )
            db.add(dataset)
            db.flush()
            for ext_id, category, prompt, expected, eval_type, meta in samples:
                db.add(
                    DatasetTestCase(
                        dataset_id=dataset.id,
                        external_id=ext_id,
                        category=category,
                        input=prompt,
                        expected_output=expected,
                        evaluation_type=eval_type,
                        extra_metadata={**meta, "demo": True},
                    )
                )

        # Seed global sourced pricing reference catalog if empty
        if not db.scalar(select(PricingRecord).where(PricingRecord.owner_id.is_(None))):
            for ptype, model_id, in_p, out_p, eff_date, source in _GLOBAL_PRICING_SEED:
                db.add(
                    PricingRecord(
                        owner_id=None,
                        provider_type=ptype,
                        model_id=model_id,
                        input_price_per_million=in_p,
                        output_price_per_million=out_p,
                        currency="USD",
                        effective_date=eff_date,
                        source=source,
                        version="seed-1.0",
                    )
                )
        db.commit()
    finally:
        db.close()


def init_app_state() -> None:
    configure_logging()
    Base.metadata.create_all(bind=engine)
    seed_database()
    recovered = recover_stale_runs()
    if recovered:
        logger.warning("recovered_stale_runs", count=recovered)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_app_state()
    yield


settings = get_settings()
app = FastAPI(
    title="LLM Benchmarking Platform",
    version="2.0.0",
    description="Secure, reproducible multi-provider LLM benchmarking platform.",
    lifespan=lifespan,
)

app.add_middleware(RateLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)


@app.middleware("http")
async def add_security_and_request_headers(request: Request, call_next):
    req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
    response = await call_next(request)
    response.headers["X-Request-ID"] = req_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.exception_handler(ValueError)
async def value_error_handler(_request: Request, exc: ValueError):
    return JSONResponse(status_code=422, content={"detail": sanitize_error(exc), "code": "validation_error"})


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception):
    logger.error("unhandled_exception", error=sanitize_error(exc))
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred.", "code": "internal_error"},
    )


app.include_router(health.router, prefix="/api/v1")
app.include_router(auth.router, prefix="/api/v1")
app.include_router(providers.router, prefix="/api/v1")
app.include_router(models.router, prefix="/api/v1")
app.include_router(datasets.router, prefix="/api/v1")
app.include_router(pricing.router, prefix="/api/v1")
app.include_router(prompts.router, prefix="/api/v1")
app.include_router(webhooks.router, prefix="/api/v1")
app.include_router(benchmarks.router, prefix="/api/v1")

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.core.config import get_settings
from app.core.database import engine, Base, SessionLocal
from app.models import entities
from app.models.entities import Dataset, DatasetTestCase
from app.api.routes import health, providers, datasets, benchmarks, models

settings = get_settings()
app = FastAPI(
    title="LLM Benchmarking Platform",
    version="1.0.0",
    description="Run and compare real or synthetic LLM benchmarks.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router, prefix="/api/v1")
app.include_router(providers.router, prefix="/api/v1")
app.include_router(models.router, prefix="/api/v1")
app.include_router(datasets.router, prefix="/api/v1")
app.include_router(benchmarks.router, prefix="/api/v1")


@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    return JSONResponse(status_code=422, content={"detail": str(exc), "code": "validation_error"})


@app.on_event("startup")
def startup():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if not db.query(Dataset).first():
            dataset = Dataset(name="Demo Reasoning Dataset", description="Clearly labeled synthetic demo dataset")
            db.add(dataset)
            db.flush()
            samples = [
                ("test_001", "mathematics", "A train travels 120 km in 2 hours. Calculate average speed.", "60 km/h", "numeric_tolerance"),
                ("test_002", "instruction", "Respond with valid JSON containing a key named status.", '{"status":"ok"}', "json_validation"),
                ("test_003", "general", "What is the capital of France?", "Paris", "exact_match"),
                ("test_004", "reasoning", "If all roses are flowers and some flowers fade quickly, can every rose fade quickly?", "No", "contains"),
            ]
            for external_id, category, prompt, expected, evaluation in samples:
                db.add(DatasetTestCase(
                    dataset_id=dataset.id, external_id=external_id, category=category,
                    input=prompt, expected_output=expected, evaluation_type=evaluation,
                    extra_metadata={"demo": True},
                ))
            db.commit()
    finally:
        db.close()

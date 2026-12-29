import asyncio

from celery import Celery

from app.core.config import get_settings
from app.core.logging import get_logger

settings = get_settings()
logger = get_logger("celery")

celery_app = Celery("llm_benchmarks", broker=settings.redis_url, backend=settings.redis_url)
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    worker_prefetch_multiplier=1,
    task_acks_late=True,
)


@celery_app.task(name="benchmarks.execute_run", bind=True)
def execute_benchmark_task(self, run_id: str) -> dict:
    """Execute a benchmark run inside a Celery worker with an isolated DB session."""
    from app.benchmark.engine import execute_benchmark_sync

    logger.info("celery_benchmark_started", run_id=run_id, task_id=self.request.id)
    try:
        asyncio.run(execute_benchmark_sync(run_id))
        return {"run_id": run_id, "status": "finished"}
    except Exception as exc:
        logger.error("celery_benchmark_failed", run_id=run_id, error=str(exc))
        raise

import asyncio
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.config import get_settings
from app.models.entities import BenchmarkRun, BenchmarkModel, BenchmarkResult, EvaluationResult, Dataset
from app.schemas.benchmarks import BenchmarkCreate
from app.benchmark.engine import execute_benchmark
from app.analytics.statistics import latency_summary, mean_ci

router = APIRouter(prefix="/benchmarks", tags=["benchmarks"])


def run_in_background(db: Session, run_id: str) -> None:
    asyncio.run(execute_benchmark(db, run_id))


@router.post("")
def start_benchmark(payload: BenchmarkCreate, background: BackgroundTasks, db: Session = Depends(get_db)):
    dataset = db.get(Dataset, payload.dataset_id)
    if not dataset:
        raise HTTPException(404, "Dataset not found")
    run = BenchmarkRun(
        dataset_id=payload.dataset_id,
        status="pending",
        is_demo=get_settings().demo_mode,
        configuration={
            "temperature": payload.temperature,
            "max_output_tokens": payload.max_output_tokens,
            "concurrency": payload.concurrency,
            "repeat_runs": payload.repeat_runs,
            "evaluation_methods": payload.evaluation_methods,
            "timeout": 60,
        },
    )
    db.add(run)
    db.flush()
    for model in payload.models:
        db.add(BenchmarkModel(
            run_id=run.id,
            provider_type=model.provider_type,
            model_id=model.model_id,
            display_name=model.display_name or model.model_id,
        ))
    db.commit()
    db.refresh(run)
    background.add_task(run_in_background, db, run.id)
    return {"id": run.id, "status": "pending", "progress": 0.0, "is_demo": run.is_demo}


@router.get("")
def list_benchmarks(db: Session = Depends(get_db)):
    runs = db.scalars(select(BenchmarkRun).order_by(BenchmarkRun.created_at.desc())).all()
    return [{"id": r.id, "dataset_id": r.dataset_id, "status": r.status,
             "progress": r.progress, "completed_cases": r.completed_cases,
             "failed_cases": r.failed_cases, "total_cases": r.total_cases,
             "is_demo": r.is_demo, "created_at": r.created_at.isoformat()} for r in runs]


@router.get("/{run_id}")
def get_benchmark(run_id: str, db: Session = Depends(get_db)):
    run = db.get(BenchmarkRun, run_id)
    if not run:
        raise HTTPException(404, "Benchmark run not found")
    return {"id": run.id, "dataset_id": run.dataset_id, "status": run.status,
            "progress": run.progress, "completed_cases": run.completed_cases,
            "failed_cases": run.failed_cases, "total_cases": run.total_cases,
            "configuration": run.configuration, "is_demo": run.is_demo,
            "created_at": run.created_at.isoformat()}


@router.post("/{run_id}/cancel")
def cancel_benchmark(run_id: str, db: Session = Depends(get_db)):
    run = db.get(BenchmarkRun, run_id)
    if not run:
        raise HTTPException(404, "Benchmark run not found")
    if run.status == "completed":
        raise HTTPException(409, "Completed benchmark cannot be cancelled")
    run.status = "cancelled"
    db.commit()
    return {"id": run.id, "status": "cancelled"}


@router.get("/{run_id}/results")
def benchmark_results(run_id: str, db: Session = Depends(get_db)):
    run = db.get(BenchmarkRun, run_id)
    if not run:
        raise HTTPException(404, "Benchmark run not found")
    models = db.scalars(select(BenchmarkModel).where(BenchmarkModel.run_id == run_id)).all()
    output = []
    for model in models:
        results = db.scalars(select(BenchmarkResult).where(
            BenchmarkResult.run_id == run_id,
            BenchmarkResult.benchmark_model_id == model.id,
        )).all()
        latencies = [r.latency_ms for r in results if r.latency_ms is not None]
        evaluations = []
        for result in results:
            evaluation = db.scalar(select(EvaluationResult).where(EvaluationResult.benchmark_result_id == result.id))
            if evaluation:
                evaluations.append(evaluation)
        passed = sum(1 for evaluation in evaluations if evaluation.passed)
        valid = sum(1 for evaluation in evaluations if evaluation.passed is not None)
        failed = sum(1 for result in results if not result.success)
        output.append({
            "model_id": model.model_id,
            "display_name": model.display_name,
            "provider_type": model.provider_type,
            "accuracy": passed / valid if valid else None,
            "latency": latency_summary(latencies),
            "token_usage": {
                "input": sum(r.input_tokens or 0 for r in results),
                "output": sum(r.output_tokens or 0 for r in results),
                "total": sum(r.total_tokens or 0 for r in results),
            },
            "estimated_cost": sum(r.estimated_cost for r in results),
            "error_rate": failed / len(results) if results else None,
            "success_rate": (len(results) - failed) / len(results) if results else None,
            "sample_size": len(results),
        })
    return {"run_id": run_id, "is_demo": run.is_demo, "models": output}


@router.get("/{run_id}/analytics")
def benchmark_analytics(run_id: str, db: Session = Depends(get_db)):
    results = db.scalars(select(BenchmarkResult).where(BenchmarkResult.run_id == run_id)).all()
    latencies = [r.latency_ms for r in results if r.success and r.latency_ms is not None]
    accuracy_values = []
    for result in results:
        evaluation = db.scalar(select(EvaluationResult).where(EvaluationResult.benchmark_result_id == result.id))
        if evaluation and evaluation.passed is not None:
            accuracy_values.append(1.0 if evaluation.passed else 0.0)
    return {
        "latency": latency_summary(latencies),
        "latency_mean_ci": mean_ci(latencies),
        "accuracy_mean_ci": mean_ci(accuracy_values),
        "methods": {
            "latency": "Wilcoxon signed-rank for paired samples when n >= 3",
            "accuracy": "Paired accuracy results require McNemar's test; small samples are reported but not claimed significant",
        },
        "note": "Failed requests are excluded from metric calculations and reported separately.",
    }


@router.get("/{run_id}/report")
def benchmark_report(run_id: str, db: Session = Depends(get_db)):
    run = db.get(BenchmarkRun, run_id)
    if not run:
        raise HTTPException(404, "Benchmark run not found")
    from fastapi.responses import JSONResponse
    return JSONResponse({
        "run": {"id": run.id, "status": run.status, "configuration": run.configuration, "is_demo": run.is_demo},
        "dataset_id": run.dataset_id,
        "results": benchmark_results(run_id, db),
        "analytics": benchmark_analytics(run_id, db),
    })

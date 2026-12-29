import asyncio
import csv
import io
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.analytics.statistics import (
    bootstrap_ci,
    compute_consistency,
    latency_summary,
    mcnemar_test,
    mean_ci,
    paired_latency_test,
    wilson_ci,
)
from app.benchmark.engine import TERMINAL_STATUSES, execute_benchmark_sync
from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.logging import get_logger
from app.models.entities import (
    BenchmarkModel,
    BenchmarkResult,
    BenchmarkRun,
    Dataset,
    DatasetTestCase,
    EvaluationResult,
    PromptTemplate,
    Provider,
    User,
)
from app.providers import SUPPORTED_PROVIDER_TYPES
from app.schemas.benchmarks import BenchmarkCreate

router = APIRouter(prefix="/benchmarks", tags=["benchmarks"])
logger = get_logger("benchmarks")


def _safe_csv_cell(value: object) -> str:
    text = "" if value is None else str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def _run_in_background(run_id: str) -> None:
    asyncio.run(execute_benchmark_sync(run_id))


def _get_owned_run(db: Session, run_id: str, user: User) -> BenchmarkRun:
    run = db.get(BenchmarkRun, run_id)
    if not run or run.owner_id != user.id:
        raise HTTPException(404, "Benchmark run not found.")
    return run


def _bulk_load_run_data(db: Session, run_id: str):
    models = db.scalars(
        select(BenchmarkModel).where(BenchmarkModel.run_id == run_id).order_by(BenchmarkModel.created_at.asc())
    ).all()
    results = db.scalars(
        select(BenchmarkResult).where(BenchmarkResult.run_id == run_id).order_by(BenchmarkResult.created_at.asc())
    ).all()
    result_ids = [r.id for r in results]
    evals_by_result: dict[str, list[EvaluationResult]] = defaultdict(list)
    if result_ids:
        all_evals = db.scalars(
            select(EvaluationResult)
            .where(EvaluationResult.benchmark_result_id.in_(result_ids))
            .order_by(EvaluationResult.created_at.asc(), EvaluationResult.id.asc())
        ).all()
        for ev in all_evals:
            evals_by_result[ev.benchmark_result_id].append(ev)
    results_by_model: dict[str, list[BenchmarkResult]] = defaultdict(list)
    for r in results:
        results_by_model[r.benchmark_model_id].append(r)
    return models, results, results_by_model, evals_by_result


def _summarize_model(
    model: BenchmarkModel,
    results: list[BenchmarkResult],
    evals_by_result: dict[str, list[EvaluationResult]],
) -> dict:
    success_results = [r for r in results if r.success]
    failed_results = [r for r in results if not r.success]
    success_latencies = [r.latency_ms for r in success_results if r.latency_ms is not None]
    failure_latencies = [r.latency_ms for r in failed_results if r.latency_ms is not None]
    ttft_values = [r.ttft_ms for r in success_results if r.ttft_ms is not None]
    tps_values = [r.tokens_per_sec for r in success_results if r.tokens_per_sec is not None]

    det_passed = 0
    det_valid = 0
    judge_scores: list[float] = []
    judge_passed = 0
    judge_valid = 0

    grouped_outputs: dict[str, list[str]] = defaultdict(list)
    grouped_passes: dict[str, list[bool]] = defaultdict(list)

    for r in results:
        case_key = r.test_case_external_id or r.test_case_id or r.id
        if r.success and r.output_text is not None:
            grouped_outputs[case_key].append(r.output_text)
        evs = evals_by_result.get(r.id, [])
        for ev in evs:
            if ev.is_judge_based:
                if ev.score is not None:
                    judge_scores.append(ev.score)
                if ev.passed is not None:
                    judge_valid += 1
                    if ev.passed:
                        judge_passed += 1
            else:
                if ev.passed is not None:
                    det_valid += 1
                    if ev.passed:
                        det_passed += 1
                    grouped_passes[case_key].append(bool(ev.passed))

    in_tokens = sum(r.input_tokens or 0 for r in results)
    out_tokens = sum(r.output_tokens or 0 for r in results)
    tot_tokens = in_tokens + out_tokens
    reported_count = sum(1 for r in results if r.usage_reported)
    estimated_count = sum(1 for r in success_results if not r.usage_reported)

    known_cost_results = [r for r in results if r.cost_known and r.estimated_cost is not None]
    cost_known = len(known_cost_results) > 0
    total_cost = sum(r.estimated_cost or 0.0 for r in known_cost_results) if cost_known else None
    cost_per_req = (total_cost / len(known_cost_results)) if (total_cost is not None and known_cost_results) else None
    # Avoid double-counting cases when both deterministic and LLM-judge evaluators run.
    correct_count = det_passed if det_valid > 0 else judge_passed
    cost_per_correct = (total_cost / correct_count) if (total_cost is not None and correct_count > 0) else None
    currency = known_cost_results[0].currency if known_cost_results else "USD"

    timeout_count = sum(1 for r in failed_results if r.error_type == "timeout")
    rate_limit_count = sum(1 for r in failed_results if r.error_type == "rate_limit")
    auth_error_count = sum(1 for r in failed_results if r.error_type == "auth")
    total_retries = sum(r.retry_count or 0 for r in results)

    accuracy = (det_passed / det_valid) if det_valid else None
    judge_accuracy = (judge_passed / judge_valid) if judge_valid else None
    avg_judge_score = (sum(judge_scores) / len(judge_scores)) if judge_scores else None
    total_n = len(results)

    return {
        "benchmark_model_id": model.id,
        "provider_id": model.provider_id,
        "model_id": model.model_id,
        "display_name": model.display_name,
        "provider_type": model.provider_type,
        "status": model.status,
        "completed_cases": model.completed_cases,
        "failed_cases": model.failed_cases,
        "error_message": model.error_message,
        "accuracy": accuracy,
        "accuracy_ci": wilson_ci(det_passed, det_valid),
        "deterministic_evaluations": {"passed": det_passed, "valid": det_valid},
        "judge_evaluations": {
            "passed": judge_passed,
            "valid": judge_valid,
            "accuracy": judge_accuracy,
            "average_score": avg_judge_score,
            "advisory": True,
        },
        "latency": latency_summary(success_latencies),
        "failure_latency_avg": (sum(failure_latencies) / len(failure_latencies)) if failure_latencies else None,
        "streaming": {
            "ttft_ms_avg": (sum(ttft_values) / len(ttft_values)) if ttft_values else None,
            "tokens_per_sec_avg": (sum(tps_values) / len(tps_values)) if tps_values else None,
            "samples": len(ttft_values),
        },
        "token_usage": {
            "input": in_tokens,
            "output": out_tokens,
            "total": tot_tokens,
            "reported_count": reported_count,
            "estimated_count": estimated_count,
        },
        "estimated_cost": total_cost,
        "cost_known": cost_known,
        "cost_label": f"{total_cost:.6f} {currency}" if total_cost is not None else "Pricing unavailable",
        "currency": currency,
        "cost_per_request": cost_per_req,
        "cost_per_correct_answer": cost_per_correct,
        "error_rate": (len(failed_results) / total_n) if total_n else None,
        "success_rate": (len(success_results) / total_n) if total_n else None,
        "reliability": {
            "total_requests": total_n,
            "successful_requests": len(success_results),
            "failed_requests": len(failed_results),
            "timeout_count": timeout_count,
            "rate_limit_count": rate_limit_count,
            "auth_error_count": auth_error_count,
            "total_retries": total_retries,
            "timeout_rate": (timeout_count / total_n) if total_n else None,
        },
        "consistency": compute_consistency(grouped_outputs, grouped_passes),
        "sample_size": total_n,
    }


@router.post("")
def start_benchmark(
    payload: BenchmarkCreate,
    background: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    if len(payload.models) > settings.max_models_per_run:
        raise HTTPException(422, f"Maximum {settings.max_models_per_run} models per benchmark run.")

    dataset = db.get(Dataset, payload.dataset_id)
    if not dataset or (not dataset.is_public_demo and dataset.owner_id != current_user.id):
        raise HTTPException(404, "Dataset not found.")

    case_count = db.scalar(select(func.count(DatasetTestCase.id)).where(DatasetTestCase.dataset_id == dataset.id)) or 0
    if case_count == 0:
        raise HTTPException(422, "Dataset contains no test cases. Upload or add test cases before running a benchmark.")

    total_planned = int(case_count) * len(payload.models) * payload.repeat_runs
    if total_planned > settings.max_cases_per_run:
        raise HTTPException(
            422,
            f"Run size ({total_planned} requests) exceeds MAX_CASES_PER_RUN ({settings.max_cases_per_run}). Reduce models, repeat_runs, or dataset size.",
        )

    if payload.prompt_template_id:
        tpl = db.get(PromptTemplate, payload.prompt_template_id)
        if not tpl or tpl.owner_id != current_user.id:
            raise HTTPException(404, "Prompt template not found.")

    if payload.baseline_run_id:
        base = db.get(BenchmarkRun, payload.baseline_run_id)
        if not base or base.owner_id != current_user.id:
            raise HTTPException(404, "Baseline run not found.")

    # Validate model provider configs
    validated_models = []
    for m in payload.models:
        ptype = m.provider_type.lower().strip()
        if ptype not in SUPPORTED_PROVIDER_TYPES:
            raise HTTPException(422, f"Unsupported provider_type: {m.provider_type}")
        prov_id = m.provider_id
        if prov_id:
            prov = db.get(Provider, prov_id)
            if not prov or prov.owner_id != current_user.id:
                raise HTTPException(404, f"Provider '{prov_id}' not found.")
            ptype = prov.provider_type
        validated_models.append((prov_id, ptype, m.model_id.strip(), (m.display_name or m.model_id).strip()))

    is_demo = settings.demo_mode if payload.is_demo is None else bool(payload.is_demo)
    run_config = {
        "temperature": payload.temperature,
        "max_output_tokens": payload.max_output_tokens,
        "concurrency": payload.concurrency,
        "repeat_runs": payload.repeat_runs,
        "timeout": payload.timeout,
        "max_retries": payload.max_retries,
        "stream": payload.stream,
        "evaluation_methods": payload.evaluation_methods,
        "judge_model": payload.judge_model.model_dump() if payload.judge_model else None,
        "judge_rubric": payload.judge_rubric,
    }

    run = BenchmarkRun(
        owner_id=current_user.id,
        name=(payload.name.strip() if payload.name else None) or f"{dataset.name} ({len(validated_models)} models)",
        dataset_id=dataset.id,
        dataset_name=dataset.name,
        dataset_version=dataset.version,
        prompt_template_id=payload.prompt_template_id,
        baseline_run_id=payload.baseline_run_id,
        status="pending",
        is_demo=is_demo,
        total_cases=total_planned,
        configuration=run_config,
    )
    db.add(run)
    db.flush()
    for prov_id, ptype, model_id, display_name in validated_models:
        db.add(
            BenchmarkModel(
                run_id=run.id,
                provider_id=prov_id,
                provider_type=ptype,
                model_id=model_id,
                display_name=display_name,
                status="pending",
            )
        )
    db.commit()
    db.refresh(run)

    if settings.enable_celery:
        from app.tasks.celery_app import execute_benchmark_task

        execute_benchmark_task.delay(run.id)
    else:
        background.add_task(_run_in_background, run.id)

    logger.info("benchmark_created", run_id=run.id, owner_id=current_user.id, is_demo=is_demo, total_cases=total_planned)
    return {"id": run.id, "name": run.name, "status": "pending", "progress": 0.0, "is_demo": run.is_demo}


@router.get("")
def list_benchmarks(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    runs = db.scalars(
        select(BenchmarkRun)
        .where(BenchmarkRun.owner_id == current_user.id)
        .order_by(BenchmarkRun.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    if not runs:
        return []
    run_ids = [r.id for r in runs]
    model_counts = dict(
        db.execute(
            select(BenchmarkModel.run_id, func.count(BenchmarkModel.id))
            .where(BenchmarkModel.run_id.in_(run_ids))
            .group_by(BenchmarkModel.run_id)
        ).all()
    )
    return [
        {
            "id": r.id,
            "name": r.name,
            "dataset_id": r.dataset_id,
            "dataset_name": r.dataset_name,
            "dataset_version": r.dataset_version,
            "model_count": int(model_counts.get(r.id, 0)),
            "status": r.status,
            "progress": r.progress,
            "completed_cases": r.completed_cases,
            "failed_cases": r.failed_cases,
            "total_cases": r.total_cases,
            "is_demo": r.is_demo,
            "error_message": r.error_message,
            "baseline_run_id": r.baseline_run_id,
            "created_at": r.created_at.isoformat(),
            "finished_at": r.finished_at.isoformat() if r.finished_at else None,
        }
        for r in runs
    ]


@router.get("/leaderboard")
def leaderboard(
    category: str | None = Query(default=None),
    include_demo: bool = Query(default=True),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = select(BenchmarkRun).where(
        BenchmarkRun.owner_id == current_user.id,
        BenchmarkRun.status.in_(["completed", "completed_with_errors"]),
    )
    if not include_demo:
        query = query.where(BenchmarkRun.is_demo.is_(False))
    runs = db.scalars(query.order_by(BenchmarkRun.created_at.desc()).limit(100)).all()
    if not runs:
        return {"entries": [], "pareto": []}

    run_map = {r.id: r for r in runs}
    run_ids = list(run_map.keys())
    models = db.scalars(select(BenchmarkModel).where(BenchmarkModel.run_id.in_(run_ids))).all()
    model_map = {m.id: m for m in models}
    results = db.scalars(select(BenchmarkResult).where(BenchmarkResult.run_id.in_(run_ids))).all()
    result_ids = [r.id for r in results]
    evals_by_result: dict[str, list[EvaluationResult]] = defaultdict(list)
    if result_ids:
        for ev in db.scalars(select(EvaluationResult).where(EvaluationResult.benchmark_result_id.in_(result_ids))).all():
            evals_by_result[ev.benchmark_result_id].append(ev)

    case_cats: dict[str, str] = {}
    if category:
        case_ids = {r.test_case_id for r in results if r.test_case_id}
        if case_ids:
            for c_id, c_cat in db.execute(select(DatasetTestCase.id, DatasetTestCase.category).where(DatasetTestCase.id.in_(case_ids))).all():
                case_cats[c_id] = c_cat

    buckets: dict[tuple[str, str], dict] = defaultdict(lambda: {
        "provider_type": "",
        "model_id": "",
        "display_name": "",
        "runs": set(),
        "passed": 0,
        "valid": 0,
        "latencies": [],
        "cost_sum": 0.0,
        "cost_count": 0,
        "success": 0,
        "total": 0,
        "has_demo": False,
    })

    for r in results:
        if category and case_cats.get(r.test_case_id or "") != category:
            continue
        m = model_map.get(r.benchmark_model_id)
        if not m:
            continue
        key = (m.provider_type, m.model_id)
        b = buckets[key]
        b["provider_type"] = m.provider_type
        b["model_id"] = m.model_id
        b["display_name"] = m.display_name
        b["runs"].add(r.run_id)
        b["total"] += 1
        if run_map[r.run_id].is_demo:
            b["has_demo"] = True
        if r.success:
            b["success"] += 1
            if r.latency_ms is not None:
                b["latencies"].append(r.latency_ms)
        if r.cost_known and r.estimated_cost is not None:
            b["cost_sum"] += r.estimated_cost
            b["cost_count"] += 1
        for ev in evals_by_result.get(r.id, []):
            if not ev.is_judge_based and ev.passed is not None:
                b["valid"] += 1
                if ev.passed:
                    b["passed"] += 1

    entries = []
    for b in buckets.values():
        acc = (b["passed"] / b["valid"]) if b["valid"] else None
        lat = latency_summary(b["latencies"])
        avg_cost = (b["cost_sum"] / b["cost_count"]) if b["cost_count"] else None
        entries.append({
            "provider_type": b["provider_type"],
            "model_id": b["model_id"],
            "display_name": b["display_name"],
            "run_count": len(b["runs"]),
            "sample_size": b["total"],
            "accuracy": acc,
            "avg_latency_ms": lat["average"],
            "p95_latency_ms": lat["p95"],
            "avg_cost_per_request": avg_cost,
            "cost_known": b["cost_count"] > 0,
            "success_rate": (b["success"] / b["total"]) if b["total"] else None,
            "includes_demo": b["has_demo"],
        })

    entries.sort(key=lambda x: ((x["accuracy"] if x["accuracy"] is not None else -1.0), -(x["avg_latency_ms"] or 1e12)), reverse=True)

    # Identify Pareto-optimal points (higher accuracy, lower latency)
    pareto = []
    for i, item in enumerate(entries):
        if item["accuracy"] is None or item["avg_latency_ms"] is None:
            continue
        dominated = any(
            j != i
            and other["accuracy"] is not None
            and other["avg_latency_ms"] is not None
            and other["accuracy"] >= item["accuracy"]
            and other["avg_latency_ms"] <= item["avg_latency_ms"]
            and (other["accuracy"] > item["accuracy"] or other["avg_latency_ms"] < item["avg_latency_ms"])
            for j, other in enumerate(entries)
        )
        if not dominated:
            pareto.append({"model_id": item["model_id"], "display_name": item["display_name"], "accuracy": item["accuracy"], "avg_latency_ms": item["avg_latency_ms"]})

    return {"entries": entries, "pareto": pareto}


@router.get("/compare")
def compare_runs(
    run_id: str = Query(...),
    baseline_run_id: str = Query(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_run = _get_owned_run(db, run_id, current_user)
    base_run = _get_owned_run(db, baseline_run_id, current_user)
    t_models, _, t_res_map, t_evals = _bulk_load_run_data(db, target_run.id)
    b_models, _, b_res_map, b_evals = _bulk_load_run_data(db, base_run.id)

    t_summaries = {(m.provider_type, m.model_id): _summarize_model(m, t_res_map[m.id], t_evals) for m in t_models}
    b_summaries = {(m.provider_type, m.model_id): _summarize_model(m, b_res_map[m.id], b_evals) for m in b_models}

    diffs = []
    for key in sorted(set(t_summaries.keys()) | set(b_summaries.keys())):
        t = t_summaries.get(key)
        b = b_summaries.get(key)
        acc_delta = (t["accuracy"] - b["accuracy"]) if (t and b and t["accuracy"] is not None and b["accuracy"] is not None) else None
        lat_t = t["latency"]["average"] if t else None
        lat_b = b["latency"]["average"] if b else None
        lat_delta = (lat_t - lat_b) if (lat_t is not None and lat_b is not None) else None
        regressed = bool(
            (acc_delta is not None and acc_delta < -0.05)
            or (lat_t is not None and lat_b is not None and lat_b > 0 and lat_t > lat_b * 1.25)
        )
        diffs.append({
            "provider_type": key[0],
            "model_id": key[1],
            "target_accuracy": t["accuracy"] if t else None,
            "baseline_accuracy": b["accuracy"] if b else None,
            "accuracy_delta": acc_delta,
            "target_latency_ms": lat_t,
            "baseline_latency_ms": lat_b,
            "latency_delta_ms": lat_delta,
            "regression_detected": regressed,
        })

    return {
        "run_id": target_run.id,
        "baseline_run_id": base_run.id,
        "any_regression": any(d["regression_detected"] for d in diffs),
        "comparisons": diffs,
    }


@router.get("/{run_id}")
def get_benchmark(
    run_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _get_owned_run(db, run_id, current_user)
    models = db.scalars(
        select(BenchmarkModel).where(BenchmarkModel.run_id == run_id).order_by(BenchmarkModel.created_at.asc())
    ).all()
    return {
        "id": run.id,
        "name": run.name,
        "dataset_id": run.dataset_id,
        "dataset_name": run.dataset_name,
        "dataset_version": run.dataset_version,
        "prompt_template_id": run.prompt_template_id,
        "baseline_run_id": run.baseline_run_id,
        "status": run.status,
        "progress": run.progress,
        "completed_cases": run.completed_cases,
        "failed_cases": run.failed_cases,
        "total_cases": run.total_cases,
        "configuration": run.configuration,
        "is_demo": run.is_demo,
        "error_message": run.error_message,
        "created_at": run.created_at.isoformat(),
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        "models": [
            {
                "id": m.id,
                "provider_id": m.provider_id,
                "provider_type": m.provider_type,
                "model_id": m.model_id,
                "display_name": m.display_name,
                "status": m.status,
                "completed_cases": m.completed_cases,
                "failed_cases": m.failed_cases,
                "error_message": m.error_message,
            }
            for m in models
        ],
    }


@router.post("/{run_id}/cancel")
def cancel_benchmark(
    run_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _get_owned_run(db, run_id, current_user)
    if run.status in TERMINAL_STATUSES:
        raise HTTPException(409, f"Benchmark in status '{run.status}' cannot be cancelled.")
    run.status = "cancelled"
    run.finished_at = datetime.now(timezone.utc)
    active_models = db.scalars(
        select(BenchmarkModel).where(
            BenchmarkModel.run_id == run_id,
            BenchmarkModel.status.in_(["pending", "running"]),
        )
    ).all()
    for m in active_models:
        m.status = "cancelled"
    db.commit()
    return {"id": run.id, "status": "cancelled"}


@router.delete("/{run_id}")
def delete_benchmark(
    run_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _get_owned_run(db, run_id, current_user)
    db.delete(run)
    db.commit()
    return {"deleted": True}


@router.get("/{run_id}/results")
def benchmark_results(
    run_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _get_owned_run(db, run_id, current_user)
    models, _, results_by_model, evals_by_result = _bulk_load_run_data(db, run_id)
    output = [_summarize_model(m, results_by_model[m.id], evals_by_result) for m in models]
    return {
        "run_id": run_id,
        "name": run.name,
        "status": run.status,
        "is_demo": run.is_demo,
        "dataset_name": run.dataset_name,
        "dataset_version": run.dataset_version,
        "models": output,
    }


@router.get("/{run_id}/cases")
def benchmark_cases(
    run_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    category: str | None = Query(default=None),
    only_failed: bool = Query(default=False),
    only_disagreements: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _get_owned_run(db, run_id, current_user)
    models, results, _, evals_by_result = _bulk_load_run_data(db, run_id)
    case_ids = {r.test_case_id for r in results if r.test_case_id}
    case_map: dict[str, DatasetTestCase] = {}
    if case_ids:
        for c in db.scalars(select(DatasetTestCase).where(DatasetTestCase.id.in_(case_ids))).all():
            case_map[c.id] = c

    grouped: dict[str, dict] = {}
    for r in results:
        ext_id = r.test_case_external_id or (case_map[r.test_case_id].external_id if r.test_case_id in case_map else r.id)
        tc = case_map.get(r.test_case_id or "")
        entry = grouped.setdefault(ext_id, {
            "external_id": ext_id,
            "category": tc.category if tc else "unknown",
            "input": tc.input if tc else "(dataset case removed)",
            "expected_output": tc.expected_output if tc else None,
            "evaluation_type": tc.evaluation_type if tc else "unknown",
            "outputs": [],
        })
        evs = evals_by_result.get(r.id, [])
        entry["outputs"].append({
            "benchmark_model_id": r.benchmark_model_id,
            "repeated_run": r.repeated_run,
            "success": r.success,
            "output_text": r.output_text,
            "error": r.error,
            "error_type": r.error_type,
            "retry_count": r.retry_count,
            "latency_ms": r.latency_ms,
            "ttft_ms": r.ttft_ms,
            "tokens_per_sec": r.tokens_per_sec,
            "input_tokens": r.input_tokens,
            "output_tokens": r.output_tokens,
            "usage_reported": r.usage_reported,
            "estimated_cost": r.estimated_cost,
            "cost_known": r.cost_known,
            "evaluations": [
                {
                    "evaluation_type": ev.evaluation_type,
                    "score": ev.score,
                    "passed": ev.passed,
                    "is_judge_based": ev.is_judge_based,
                    "explanation": ev.explanation,
                }
                for ev in evs
            ],
        })

    rows = list(grouped.values())
    if category:
        rows = [row for row in rows if row["category"] == category]
    if only_failed:
        rows = [
            row for row in rows
            if any((not o["success"]) or any(ev["passed"] is False for ev in o["evaluations"]) for o in row["outputs"])
        ]
    if only_disagreements:
        rows = [
            row for row in rows
            if len({ev["passed"] for o in row["outputs"] for ev in o["evaluations"] if ev["passed"] is not None}) > 1
        ]

    total = len(rows)
    return {
        "run_id": run.id,
        "is_demo": run.is_demo,
        "total": total,
        "models": [{"id": m.id, "display_name": m.display_name, "model_id": m.model_id, "provider_type": m.provider_type} for m in models],
        "cases": rows[offset: offset + limit],
    }


@router.get("/{run_id}/analytics")
def benchmark_analytics(
    run_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _get_owned_run(db, run_id, current_user)
    models, _, results_by_model, evals_by_result = _bulk_load_run_data(db, run_id)

    per_model = []
    # Maps benchmark_model_id -> { (external_id, repeat): (latency_ms, passed) }
    aligned_data: dict[str, dict[tuple[str, int], tuple[float | None, bool | None]]] = {}

    for m in models:
        m_results = results_by_model[m.id]
        success_latencies = [r.latency_ms for r in m_results if r.success and r.latency_ms is not None]
        det_passed = 0
        det_valid = 0
        aligned: dict[tuple[str, int], tuple[float | None, bool | None]] = {}
        for r in m_results:
            key = (r.test_case_external_id or r.test_case_id or r.id, r.repeated_run)
            passed_val: bool | None = None
            for ev in evals_by_result.get(r.id, []):
                if not ev.is_judge_based and ev.passed is not None:
                    det_valid += 1
                    if ev.passed:
                        det_passed += 1
                    passed_val = bool(ev.passed)
                    break
            aligned[key] = (r.latency_ms if r.success else None, passed_val)
        aligned_data[m.id] = aligned

        per_model.append({
            "benchmark_model_id": m.id,
            "model_id": m.model_id,
            "display_name": m.display_name,
            "provider_type": m.provider_type,
            "latency": latency_summary(success_latencies),
            "latency_mean_ci": mean_ci(success_latencies),
            "latency_bootstrap_ci": bootstrap_ci(success_latencies, n_resamples=500),
            "accuracy_wilson_ci": wilson_ci(det_passed, det_valid),
        })

    paired_comparisons = []
    for i in range(len(models)):
        for j in range(i + 1, len(models)):
            m1, m2 = models[i], models[j]
            common_keys = sorted(set(aligned_data[m1.id].keys()) & set(aligned_data[m2.id].keys()))
            lat1, lat2 = [], []
            p1, p2 = [], []
            for k in common_keys:
                l1, b1 = aligned_data[m1.id][k]
                l2, b2 = aligned_data[m2.id][k]
                if l1 is not None and l2 is not None:
                    lat1.append(l1)
                    lat2.append(l2)
                if b1 is not None and b2 is not None:
                    p1.append(b1)
                    p2.append(b2)
            paired_comparisons.append({
                "model_a": m1.display_name,
                "model_b": m2.display_name,
                "latency_test": paired_latency_test(lat1, lat2),
                "accuracy_test": mcnemar_test(p1, p2),
            })

    return {
        "run_id": run.id,
        "is_demo": run.is_demo,
        "per_model": per_model,
        "paired_comparisons": paired_comparisons,
        "note": "Failed requests are excluded from latency summaries. Accuracy CIs use Wilson score intervals bounded to [0, 1]. Paired tests align strictly by test_case_id and repeat_run. Small samples are flagged and must not be interpreted as conclusive superiority.",
    }


@router.get("/{run_id}/report")
def benchmark_report(
    run_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    run = _get_owned_run(db, run_id, current_user)
    return JSONResponse({
        "run": {
            "id": run.id,
            "name": run.name,
            "status": run.status,
            "configuration": run.configuration,
            "dataset_name": run.dataset_name,
            "dataset_version": run.dataset_version,
            "is_demo": run.is_demo,
            "created_at": run.created_at.isoformat(),
            "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        },
        "results": benchmark_results(run_id, current_user, db),
        "analytics": benchmark_analytics(run_id, current_user, db),
    })


@router.get("/{run_id}/export")
def export_benchmark(
    run_id: str,
    format: str = Query(default="csv", pattern="^(csv|json)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if format == "json":
        return benchmark_report(run_id, current_user, db)
    data = benchmark_results(run_id, current_user, db)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "run_id", "is_demo", "provider", "model_id", "display_name",
        "accuracy", "accuracy_ci_low", "accuracy_ci_high",
        "avg_latency_ms", "p50_latency_ms", "p95_latency_ms", "p99_latency_ms", "std_latency_ms",
        "input_tokens", "output_tokens", "total_tokens",
        "estimated_cost", "cost_known", "currency", "cost_per_correct_answer",
        "success_rate", "error_rate", "timeout_count", "rate_limit_count", "sample_size",
    ])
    for m in data["models"]:
        writer.writerow([
            _safe_csv_cell(run_id),
            _safe_csv_cell(data["is_demo"]),
            _safe_csv_cell(m["provider_type"]),
            _safe_csv_cell(m["model_id"]),
            _safe_csv_cell(m["display_name"]),
            _safe_csv_cell(m["accuracy"]),
            _safe_csv_cell(m["accuracy_ci"]["low"]),
            _safe_csv_cell(m["accuracy_ci"]["high"]),
            _safe_csv_cell(m["latency"]["average"]),
            _safe_csv_cell(m["latency"]["p50"]),
            _safe_csv_cell(m["latency"]["p95"]),
            _safe_csv_cell(m["latency"]["p99"]),
            _safe_csv_cell(m["latency"]["std"]),
            _safe_csv_cell(m["token_usage"]["input"]),
            _safe_csv_cell(m["token_usage"]["output"]),
            _safe_csv_cell(m["token_usage"]["total"]),
            _safe_csv_cell(m["estimated_cost"]),
            _safe_csv_cell(m["cost_known"]),
            _safe_csv_cell(m["currency"]),
            _safe_csv_cell(m["cost_per_correct_answer"]),
            _safe_csv_cell(m["success_rate"]),
            _safe_csv_cell(m["error_rate"]),
            _safe_csv_cell(m["reliability"]["timeout_count"]),
            _safe_csv_cell(m["reliability"]["rate_limit_count"]),
            _safe_csv_cell(m["sample_size"]),
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="benchmark-{run_id}.csv"'},
    )

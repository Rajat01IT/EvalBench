import asyncio
import json
import time
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.benchmark.evaluations import build_judge_prompts, evaluate, parse_judge_response
from app.core.crypto import decrypt_secret
from app.core.database import SessionLocal
from app.core.logging import get_logger
from app.core.security import sanitize_error, sign_webhook_payload, validate_outbound_url
from app.models.entities import (
    BenchmarkModel,
    BenchmarkResult,
    BenchmarkRun,
    DatasetTestCase,
    EvaluationResult,
    PricingRecord,
    PromptTemplate,
    Provider,
    Webhook,
)
from app.providers import ProviderError, create_provider

logger = get_logger("engine")

TERMINAL_STATUSES = {"completed", "completed_with_errors", "failed", "cancelled"}


def lookup_pricing(
    db: Session,
    owner_id: str | None,
    provider_type: str,
    model_id: str,
) -> PricingRecord | None:
    """Find user-specific pricing first, falling back to global curated catalog. Returns None if unpriced."""
    if owner_id:
        user_record = db.scalar(
            select(PricingRecord)
            .where(
                PricingRecord.owner_id == owner_id,
                PricingRecord.provider_type == provider_type.lower(),
                PricingRecord.model_id == model_id,
            )
            .order_by(PricingRecord.effective_date.desc(), PricingRecord.created_at.desc())
        )
        if user_record:
            return user_record
    return db.scalar(
        select(PricingRecord)
        .where(
            PricingRecord.owner_id.is_(None),
            PricingRecord.provider_type == provider_type.lower(),
            PricingRecord.model_id == model_id,
        )
        .order_by(PricingRecord.effective_date.desc(), PricingRecord.created_at.desc())
    )


def _is_cancelled(run_id: str) -> bool:
    check_db = SessionLocal()
    try:
        status = check_db.scalar(select(BenchmarkRun.status).where(BenchmarkRun.id == run_id))
        return status == "cancelled"
    finally:
        check_db.close()


def _resolve_provider_record(db: Session, owner_id: str | None, model: BenchmarkModel) -> Provider | None:
    if model.provider_id:
        provider = db.get(Provider, model.provider_id)
        if provider and (owner_id is None or provider.owner_id == owner_id):
            return provider
        return None
    query = select(Provider).where(Provider.provider_type == model.provider_type.lower(), Provider.is_active.is_(True))
    if owner_id is not None:
        query = query.where(Provider.owner_id == owner_id)
    return db.scalar(query.order_by(Provider.created_at.asc()))


def _render_prompt(template: PromptTemplate | None, case_input: str) -> tuple[str | None, str]:
    if not template:
        return None, case_input
    system_prompt = template.system_prompt
    user_tpl = template.user_template or "{input}"
    if "{input}" in user_tpl:
        return system_prompt, user_tpl.replace("{input}", case_input)
    return system_prompt, f"{user_tpl}\n\n{case_input}"


async def _dispatch_webhooks(run_id: str, event_name: str, payload: dict[str, Any]) -> None:
    db = SessionLocal()
    try:
        owner_id = payload.get("owner_id")
        if not owner_id:
            return
        hooks = db.scalars(
            select(Webhook).where(Webhook.owner_id == owner_id, Webhook.is_active.is_(True))
        ).all()
        matching = [h for h in hooks if event_name in (h.events or [])]
        if not matching:
            return
        body = json.dumps({"event": event_name, "data": payload}, separators=(",", ":")).encode("utf-8")
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            for hook in matching:
                try:
                    safe_url = validate_outbound_url(hook.url)
                    headers = {"Content-Type": "application/json", "X-Webhook-Event": event_name}
                    if hook.secret_encrypted:
                        secret = decrypt_secret(hook.secret_encrypted)
                        headers["X-Webhook-Signature"] = sign_webhook_payload(secret, body)
                    resp = await client.post(safe_url, content=body, headers=headers)
                    hook.last_status_code = resp.status_code
                    hook.last_triggered_at = datetime.now(timezone.utc)
                except Exception as exc:
                    hook.last_status_code = 0
                    hook.last_triggered_at = datetime.now(timezone.utc)
                    logger.warning("webhook_delivery_failed", hook_id=hook.id, run_id=run_id, error=sanitize_error(exc))
            db.commit()
    finally:
        db.close()


def recover_stale_runs() -> int:
    """Mark runs left in 'running' state after a server crash/restart as 'failed'."""
    db = SessionLocal()
    try:
        stale = db.scalars(select(BenchmarkRun).where(BenchmarkRun.status == "running")).all()
        for run in stale:
            run.status = "failed"
            run.error_message = "Run interrupted by server restart or worker crash."
            run.finished_at = datetime.now(timezone.utc)
        if stale:
            db.commit()
        return len(stale)
    finally:
        db.close()


async def execute_benchmark_sync(run_id: str) -> None:
    """Entry point for background tasks and Celery workers; opens its own isolated DB session."""
    db = SessionLocal()
    try:
        await execute_benchmark(db, run_id)
    finally:
        db.close()


async def execute_benchmark(db: Session, run_id: str) -> None:
    run = db.get(BenchmarkRun, run_id)
    if not run:
        return

    # NEVER restart or overwrite an already cancelled run
    if run.status == "cancelled":
        logger.info("benchmark_already_cancelled", run_id=run_id)
        return

    now = datetime.now(timezone.utc)
    run.status = "running"
    run.started_at = now
    run.completed_cases = 0
    run.failed_cases = 0
    run.progress = 0.0
    models = db.scalars(select(BenchmarkModel).where(BenchmarkModel.run_id == run_id).order_by(BenchmarkModel.created_at)).all()
    cases = db.scalars(
        select(DatasetTestCase).where(DatasetTestCase.dataset_id == run.dataset_id).order_by(DatasetTestCase.created_at)
    ).all() if run.dataset_id else []

    config = run.configuration or {}
    repeat_runs = max(1, min(int(config.get("repeat_runs", 1)), 10))
    concurrency = max(1, min(int(config.get("concurrency", 3)), 20))
    timeout_s = max(5.0, min(float(config.get("timeout", 60.0)), 180.0))
    temperature = float(config.get("temperature", 0.2))
    max_output_tokens = int(config.get("max_output_tokens", 1024))
    max_retries = max(0, min(int(config.get("max_retries", 2)), 5))
    use_stream = bool(config.get("stream", False))
    eval_methods: list[str] = list(config.get("evaluation_methods") or [])
    judge_config: dict[str, Any] | None = config.get("judge_model")
    judge_rubric: str | None = config.get("judge_rubric")

    prompt_template = db.get(PromptTemplate, run.prompt_template_id) if run.prompt_template_id else None
    run.total_cases = len(cases) * len(models) * repeat_runs
    if run.total_cases == 0:
        run.status = "failed"
        run.error_message = "Dataset has no test cases or no models were selected."
        run.finished_at = datetime.now(timezone.utc)
        db.commit()
        return

    owner_id = run.owner_id
    is_demo = bool(run.is_demo)

    # Snapshot pricing and provider records up front to avoid DB lookups inside timing window
    pricing_map: dict[str, PricingRecord | None] = {}
    provider_meta_map: dict[str, tuple[str | None, str | None, str | None]] = {}
    for model in models:
        pricing_map[model.id] = lookup_pricing(db, owner_id, model.provider_type, model.model_id)
        prov = _resolve_provider_record(db, owner_id, model)
        if prov:
            raw_key = decrypt_secret(prov.api_key_encrypted) if prov.api_key_encrypted else ""
            provider_meta_map[model.id] = (raw_key, prov.base_url, None)
        else:
            provider_meta_map[model.id] = (None, None, f"No active '{model.provider_type}' provider configured.")
        model.status = "running"
        model.completed_cases = 0
        model.failed_cases = 0

    judge_creds: tuple[str, str, str, str | None] | None = None
    if judge_config and not is_demo:
        j_type = str(judge_config.get("provider_type", "")).lower()
        j_model_id = str(judge_config.get("model_id", ""))
        j_prov_id = judge_config.get("provider_id")
        j_prov = db.get(Provider, j_prov_id) if j_prov_id else None
        if not j_prov:
            q = select(Provider).where(Provider.provider_type == j_type, Provider.is_active.is_(True))
            if owner_id is not None:
                q = q.where(Provider.owner_id == owner_id)
            j_prov = db.scalar(q.order_by(Provider.created_at.asc()))
        if j_prov and (owner_id is None or j_prov.owner_id == owner_id):
            j_key = decrypt_secret(j_prov.api_key_encrypted) if j_prov.api_key_encrypted else ""
            judge_creds = (j_type, j_key, j_model_id, j_prov.base_url)

    db.commit()

    db_lock = asyncio.Lock()
    semaphore = asyncio.Semaphore(concurrency)
    cancelled_event = asyncio.Event()
    last_cancel_check = [0.0]

    def _check_cancelled_throttled() -> bool:
        if cancelled_event.is_set():
            return True
        now_m = time.monotonic()
        if now_m - last_cancel_check[0] < 0.25:
            return False
        last_cancel_check[0] = now_m
        if _is_cancelled(run_id):
            cancelled_event.set()
            return True
        return False

    limits = httpx.Limits(max_connections=max(10, concurrency * 2), max_keepalive_connections=concurrency)

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(timeout_s, connect=min(15.0, timeout_s)),
        follow_redirects=False,
        limits=limits,
    ) as http_client:

        async def execute_case(model: BenchmarkModel, case: DatasetTestCase, repeat: int) -> None:
            if cancelled_event.is_set():
                return
            async with semaphore:
                if _check_cancelled_throttled():
                    return

                raw_key, base_url, missing_err = provider_meta_map[model.id]
                pricing = pricing_map[model.id]
                system_prompt, rendered_input = _render_prompt(prompt_template, case.input)
                secrets_to_mask = [raw_key] if raw_key else []
                if judge_creds and judge_creds[1]:
                    secrets_to_mask.append(judge_creds[1])

                result = BenchmarkResult(
                    run_id=run_id,
                    benchmark_model_id=model.id,
                    test_case_id=case.id,
                    test_case_external_id=case.external_id,
                    repeated_run=repeat,
                    currency=pricing.currency if pricing else "USD",
                )

                try:
                    if is_demo:
                        started = time.perf_counter()
                        await asyncio.sleep(0.03)
                        if _is_cancelled(run_id):
                            cancelled_event.set()
                            return
                        elapsed_ms = (time.perf_counter() - started) * 1000.0
                        text = f"DEMO DATA: Synthetic response for {case.external_id} ({model.display_name}). Not a real provider output."
                        input_tokens = max(1, len(rendered_input.split()))
                        output_tokens = max(1, len(text.split()))
                        usage_reported = False
                        ttft_ms = 12.0 if use_stream else None
                        tps = (output_tokens / (elapsed_ms / 1000.0)) if elapsed_ms > 0 else None
                        retry_count = 0
                    else:
                        if missing_err:
                            raise ProviderError(missing_err, error_type="auth", retryable=False)
                        if model.provider_type.lower() != "openai-compatible" and not raw_key:
                            raise ProviderError(f"Missing API key for '{model.provider_type}' provider.", error_type="auth", retryable=False)

                        provider = create_provider(
                            model.provider_type,
                            raw_key or "",
                            model.model_id,
                            base_url,
                            timeout=timeout_s,
                            max_retries=max_retries,
                        )
                        response = await provider.generate(
                            rendered_input,
                            temperature=temperature,
                            max_tokens=max_output_tokens,
                            system_prompt=system_prompt,
                            stream=use_stream,
                            client=http_client,
                            cancel_check=_check_cancelled_throttled,
                        )
                        text = response.text
                        input_tokens = response.input_tokens
                        output_tokens = response.output_tokens
                        usage_reported = response.usage_reported
                        elapsed_ms = response.latency_ms or 0.0
                        ttft_ms = response.ttft_ms
                        tps = response.tokens_per_sec
                        retry_count = response.retry_count

                    result.output_text = text
                    result.success = True
                    result.latency_ms = elapsed_ms
                    result.ttft_ms = ttft_ms
                    result.tokens_per_sec = tps
                    result.retry_count = retry_count
                    result.input_tokens = input_tokens
                    result.output_tokens = output_tokens
                    result.total_tokens = (input_tokens + output_tokens) if (input_tokens is not None and output_tokens is not None) else None
                    result.usage_reported = usage_reported

                    if pricing and input_tokens is not None and output_tokens is not None:
                        cost = (
                            (input_tokens / 1_000_000.0) * pricing.input_price_per_million
                            + (output_tokens / 1_000_000.0) * pricing.output_price_per_million
                        )
                        result.estimated_cost = cost
                        result.cost_known = True
                    else:
                        result.estimated_cost = None
                        result.cost_known = False

                except ProviderError as exc:
                    if exc.error_type == "cancelled":
                        cancelled_event.set()
                        return
                    result.success = False
                    result.error_type = exc.error_type
                    result.error = sanitize_error(exc, extra_secrets=secrets_to_mask)
                    result.usage_reported = False
                    result.cost_known = False
                except Exception as exc:
                    result.success = False
                    result.error_type = "provider_error"
                    result.error = sanitize_error(exc, extra_secrets=secrets_to_mask)
                    result.usage_reported = False
                    result.cost_known = False

                # Evaluate successful outputs
                eval_records: list[EvaluationResult] = []
                if result.success:
                    primary_eval_type = case.evaluation_type or "exact_match"
                    types_to_run = [primary_eval_type]
                    for extra in eval_methods:
                        if extra and extra not in types_to_run and extra != "auto":
                            types_to_run.append(extra)

                    for eval_type in types_to_run:
                        if eval_type == "llm_judge":
                            if is_demo:
                                eval_out = {
                                    "score": None,
                                    "passed": None,
                                    "is_judge_based": True,
                                    "explanation": "DEMO DATA: LLM-as-a-judge skipped in synthetic demo mode.",
                                    "details": {"demo": True},
                                }
                            elif judge_creds:
                                try:
                                    j_type, j_key, j_model_id, j_base = judge_creds
                                    judge_provider = create_provider(
                                        j_type, j_key, j_model_id, j_base, timeout=timeout_s, max_retries=1
                                    )
                                    j_sys, j_user = build_judge_prompts(
                                        prompt_input=case.input,
                                        expected_output=case.expected_output,
                                        model_output=result.output_text or "",
                                        rubric=judge_rubric or (case.extra_metadata or {}).get("rubric"),
                                    )
                                    j_resp = await judge_provider.generate(
                                        j_user, temperature=0.0, max_tokens=300, system_prompt=j_sys, client=http_client
                                    )
                                    eval_out = parse_judge_response(j_resp.text, f"{j_type}:{j_model_id}", judge_rubric)
                                except Exception as exc:
                                    eval_out = {
                                        "score": None,
                                        "passed": None,
                                        "is_judge_based": True,
                                        "explanation": f"Judge call failed: {sanitize_error(exc, extra_secrets=secrets_to_mask)}",
                                        "details": {"judge_error": True},
                                    }
                            else:
                                eval_out = evaluate("llm_judge", case.expected_output, result.output_text or "", metadata=case.extra_metadata)
                        else:
                            eval_out = evaluate(eval_type, case.expected_output, result.output_text or "", metadata=case.extra_metadata)

                        eval_records.append(
                            EvaluationResult(
                                evaluation_type=eval_type,
                                score=eval_out["score"],
                                passed=eval_out["passed"],
                                is_judge_based=bool(eval_out.get("is_judge_based", False)),
                                explanation=eval_out.get("explanation"),
                                details=eval_out.get("details") or {},
                            )
                        )

                # Serialize DB writes across concurrent tasks
                async with db_lock:
                    db.add(result)
                    db.flush()
                    for ev in eval_records:
                        ev.benchmark_result_id = result.id
                        db.add(ev)

                    db.refresh(run, attribute_names=["status", "completed_cases", "failed_cases"])
                    db.refresh(model, attribute_names=["completed_cases", "failed_cases"])
                    run.completed_cases += 1
                    model.completed_cases += 1
                    if not result.success:
                        run.failed_cases += 1
                        model.failed_cases += 1
                    run.progress = min(100.0, (run.completed_cases / max(run.total_cases, 1)) * 100.0)
                    if run.status == "cancelled":
                        cancelled_event.set()
                    db.commit()

        # Execute each model independently so one model failure never aborts the whole benchmark
        for model in models:
            if cancelled_event.is_set() or _is_cancelled(run_id):
                cancelled_event.set()
                async with db_lock:
                    model.status = "cancelled"
                    db.commit()
                continue
            try:
                for repeat in range(1, repeat_runs + 1):
                    if cancelled_event.is_set() or _is_cancelled(run_id):
                        cancelled_event.set()
                        break
                    await asyncio.gather(*(execute_case(model, case, repeat) for case in cases))
                async with db_lock:
                    db.refresh(model, attribute_names=["completed_cases", "failed_cases"])
                    if cancelled_event.is_set():
                        model.status = "cancelled"
                    elif model.completed_cases > 0 and model.failed_cases == model.completed_cases:
                        model.status = "failed"
                    elif model.failed_cases > 0:
                        model.status = "completed_with_errors"
                    else:
                        model.status = "completed"
                    db.commit()
            except Exception as exc:
                async with db_lock:
                    model.status = "failed"
                    model.error_message = sanitize_error(exc)
                    db.commit()

    # Finalize status WITHOUT ever overwriting 'cancelled'
    db.refresh(run)
    run.finished_at = datetime.now(timezone.utc)
    if run.status == "cancelled" or cancelled_event.is_set():
        run.status = "cancelled"
    elif run.total_cases > 0 and run.failed_cases >= run.total_cases:
        run.status = "failed"
        run.error_message = "All benchmark test cases failed."
    elif run.failed_cases > 0:
        run.status = "completed_with_errors"
    else:
        run.status = "completed"
    db.commit()

    event_name = "benchmark.failed" if run.status == "failed" else (
        "benchmark.cancelled" if run.status == "cancelled" else "benchmark.completed"
    )
    await _dispatch_webhooks(
        run_id,
        event_name,
        {
            "run_id": run.id,
            "owner_id": run.owner_id,
            "name": run.name,
            "status": run.status,
            "completed_cases": run.completed_cases,
            "failed_cases": run.failed_cases,
            "total_cases": run.total_cases,
            "is_demo": run.is_demo,
        },
    )

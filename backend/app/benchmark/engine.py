import asyncio
import time
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models.entities import BenchmarkRun, BenchmarkModel, BenchmarkResult, EvaluationResult, DatasetTestCase, Provider
from app.core.crypto import decrypt_secret
from app.providers import create_provider
from app.benchmark.evaluations import evaluate


def estimate_cost(input_tokens: int | None, output_tokens: int | None) -> float:
    input_tokens = input_tokens or 0
    output_tokens = output_tokens or 0
    return (input_tokens / 1_000_000 * 2.5) + (output_tokens / 1_000_000 * 10.0)


async def execute_benchmark(db: Session, run_id: str) -> None:
    run = db.get(BenchmarkRun, run_id)
    if not run:
        return
    run.status = "running"
    db.commit()

    models = db.scalars(select(BenchmarkModel).where(BenchmarkModel.run_id == run_id)).all()
    cases = db.scalars(select(DatasetTestCase).where(DatasetTestCase.dataset_id == run.dataset_id)).all()
    run.total_cases = len(cases) * len(models) * int(run.configuration.get("repeat_runs", 1))
    db.commit()

    semaphore = asyncio.Semaphore(int(run.configuration.get("concurrency", 3)))

    async def execute_case(model: BenchmarkModel, case: DatasetTestCase, repeat: int) -> None:
        async with semaphore:
            started = time.perf_counter()
            provider = None
            result = BenchmarkResult(
                run_id=run.id, benchmark_model_id=model.id, test_case_id=case.id,
                repeated_run=repeat,
            )
            try:
                provider_record = db.scalar(select(Provider).where(Provider.provider_type == model.provider_type))
                if run.is_demo:
                    await asyncio.sleep(0.05)
                    text = f"DEMO DATA: Synthetic response for {case.external_id}. This is not a provider result."
                    input_tokens, output_tokens = 40, 24
                    usage_reported = False
                else:
                    if provider_record is None or not provider_record.api_key_encrypted:
                        raise RuntimeError(f"Missing API key for {model.provider_type} provider")
                    api_key = decrypt_secret(provider_record.api_key_encrypted)
                    provider = create_provider(
                        model.provider_type, api_key, model.model_id,
                        provider_record.base_url,
                        float(run.configuration.get("timeout", 60)),
                    )
                    response = await provider.generate(
                        case.input,
                        float(run.configuration.get("temperature", 0.2)),
                        int(run.configuration.get("max_output_tokens", 1024)),
                    )
                    text = response.text
                    input_tokens = response.input_tokens
                    output_tokens = response.output_tokens
                    usage_reported = response.usage_reported
                    if not usage_reported:
                        input_tokens = max(1, len(case.input.split()))
                        output_tokens = max(1, len(text.split()))
                elapsed = (time.perf_counter() - started) * 1000
                result.output_text = text
                result.success = True
                result.latency_ms = elapsed
                result.input_tokens = input_tokens
                result.output_tokens = output_tokens
                result.total_tokens = (input_tokens or 0) + (output_tokens or 0)
                result.usage_reported = usage_reported
                result.estimated_cost = estimate_cost(input_tokens, output_tokens)
            except Exception as exc:
                elapsed = (time.perf_counter() - started) * 1000
                result.success = False
                result.error = str(exc)
                result.latency_ms = elapsed
                result.usage_reported = False
                run.failed_cases += 1

            db.add(result)
            db.flush()
            if result.success:
                evaluation = evaluate(case.evaluation_type, case.expected_output, result.output_text or "")
                db.add(EvaluationResult(
                    benchmark_result_id=result.id,
                    evaluation_type=case.evaluation_type,
                    score=evaluation["score"],
                    passed=evaluation["passed"],
                    explanation=evaluation["explanation"],
                    details={},
                ))
            run.completed_cases += 1
            run.progress = (run.completed_cases / max(run.total_cases, 1)) * 100
            db.commit()

    for model in models:
        for repeat in range(1, int(run.configuration.get("repeat_runs", 1)) + 1):
            await asyncio.gather(*(execute_case(model, case, repeat) for case in cases))
    run.status = "completed"
    db.commit()

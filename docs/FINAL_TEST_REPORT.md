# Final Test & Verification Report

**Date:** 2026-12-29  
**Environment:** Windows, Python 3.11.9 (`.venv311`), Node v24.16.0, npm 11.13.0  
**Docker:** Not installed in this environment  
**External LLM API Keys:** None configured (all provider API tests used mocked HTTP responses)

> This report supersedes the earlier 25-test snapshot and reflects the final reconciled **33-test** backend suite and **84 / 100** engineering score documented in [FINAL_QA_REPORT.md](FINAL_QA_REPORT.md).

---

## 1. Automated Verification Matrix

| Check | Exact Command | Result | Exit Code |
|---|---|---|---|
| **Backend Imports** | `python -c "import app.main; import app.tasks.celery_app; import app.analytics.statistics; import app.benchmark.engine; import app.benchmark.evaluations"` | `ALL_IMPORTS_OK` | `0` |
| **Alembic Upgrade (clean temp SQLite)** | `alembic upgrade head` | `Running upgrade -> 001_initial` | `0` |
| **Alembic Current** | `alembic current` | `001_initial (head)` | `0` |
| **Alembic Downgrade** | `alembic downgrade base` | `Running downgrade 001_initial ->` | `0` |
| **Alembic Re-Upgrade** | `alembic upgrade head` | `Running upgrade -> 001_initial` | `0` |
| **Backend Test Suite** | `cd backend && ..\.venv311\Scripts\python.exe -m pytest -v` | **33 passed, 1 warning** — *only Starlette `httpx2` deprecation warning* | `0` |
| **Frontend TypeScript Check** | `cd frontend && npx tsc --noEmit` | Passed with zero errors | `0` |
| **Frontend Tests (Vitest)** | `cd frontend && npm test` | **3 passed (1 file)** | `0` |
| **Frontend Production Build** | `cd frontend && npm run build` | Passed, **zero chunk warnings** (`index.js` 195.34 kB / gzip 61.49 kB; lazy `charts.js` 408.25 kB) | `0` |
| **Production Dependency Audit** | `cd frontend && npm audit --omit=dev` | **found 0 vulnerabilities** (`react-router-dom@7.18.8`) | `0` |
| **Full Dependency Audit (incl. dev)** | `npm audit` | 4 dev-only vulnerabilities (1 moderate, 3 critical in `vite`/`vitest`/`tinypool`/`@vitest/mocker`, requiring major bumps) | N/A |
| **Live `uvicorn` V2 E2E Smoke** | Temp SQLite DB + `uvicorn app.main:app --port 18002` + auth register + 2-model `repeat_runs=2` demo run | `RUN_STATUS: completed (16/16, 100.0%)`, `COST_KNOWN: True`, `CONSISTENCY_AVAIL: True`, `STREAM_TTFT: 12.0`, `LEADERBOARD_ENTRIES: 2`, `PARETO: 1` | `0` |
| **Docker Build / Compose** | `docker --version` | **NOT TESTED** — Docker CLI not installed | N/A |
| **Real External Provider Calls** | N/A | **NOT TESTED** — no provider API keys present | N/A |
| **Python Linters / Scanners** | `ruff`, `mypy`, `bandit`, `pip-audit` | **NOT INSTALLED** in `.venv311` | N/A |

---

## 2. Backend Pytest Breakdown (33 / 33 Passing)

### `tests/test_security_and_auth.py` (11 tests)
- `test_production_rejects_weak_secret` — PASS
- `test_production_rejects_wildcard_cors` — PASS
- `test_sanitize_error_strips_gemini_key_and_bearer` — PASS
- `test_ssrf_blocks_metadata_private_and_bad_schemes` — PASS
- `test_crypto_hkdf_roundtrip_and_password_hash` — PASS
- `test_jwt_and_webhook_signature` — PASS
- `test_unauthenticated_routes_blocked` — PASS
- `test_user_isolation_across_resources` — PASS
- `test_personal_api_token_auth_and_revoke` — PASS
- `test_ssrf_blocks_decimal_and_hex_loopback` — PASS
- `test_rate_limiter_triggers_429` — PASS

### `tests/test_api.py` (10 tests)
- `test_health_and_models_catalog` — PASS
- `test_demo_dataset_visible_and_immutable_for_users` — PASS
- `test_provider_crud_and_ssrf_rejected` — PASS
- `test_dataset_csv_metadata_json_jsonl_and_duplicates` — PASS
- `test_pricing_catalog_and_unpriced_model` — PASS
- `test_benchmark_multi_model_mocked_cases_analytics_compare_export` — PASS
- `test_cancellation_preserved_and_all_failed_marked_failed` — PASS
- `test_csv_blank_trailing_rows_and_malformed_extra_columns` — PASS
- `test_provider_patch_empty_key_does_not_wipe_stored_secret` — PASS
- `test_cost_per_correct_does_not_double_count_judge_plus_det` — PASS

### `tests/test_core.py` (12 tests)
- `test_exact_match_and_empty_output` — PASS
- `test_json_validation_checks_keys_subset_exact_and_schema` — PASS
- `test_numeric_tolerance_units_answer_phrase_and_zero` — PASS
- `test_keyword_match_and_custom_expression` — PASS
- `test_llm_judge_prompt_injection_delimiters_and_parser` — PASS
- `test_statistics_edge_cases` — PASS
- `test_gemini_uses_header_not_query_param_and_free_validation` — PASS
- `test_anthropic_validation_is_free_get_models` — PASS
- `test_openai_compatible_retries_on_429_and_respects_retry_after` — PASS
- `test_stream_tps_uses_post_ttft_duration` — PASS
- `test_retry_aborts_immediately_on_cancel` — PASS
- `test_numeric_unicode_and_independent_statistics_accuracy` — PASS

---

## 3. Frontend Test Breakdown (3 / 3 Passing)

- `escapeCsvCell neutralizes formula injection and escapes quotes/commas` — PASS
- `shows login screen when unauthenticated and supports switching to register` — PASS
- `authenticated dashboard renders full navigation and allows multi-model benchmark config` — PASS

---

## 4. Production Build Bundle Sizes

```text
dist/index.html                                       0.57 kB │ gzip:   0.33 kB
dist/assets/index-2fsZuzp_.css                        7.48 kB │ gzip:   2.15 kB
dist/assets/DashboardAndAnalyticsPages-dSSPrDzv.js   10.36 kB │ gzip:   2.97 kB
dist/assets/DatasetsPage-u4YmGdLo.js                 10.50 kB │ gzip:   2.77 kB
dist/assets/ProvidersAndPricingPages-Ca0-xb_I.js     14.21 kB │ gzip:   3.60 kB
dist/assets/BenchmarkPages-D9f3ZIc5.js               19.87 kB │ gzip:   5.71 kB
dist/assets/query-DQZ4qo-y.js                        39.58 kB │ gzip:  11.97 kB
dist/assets/react-ae3k0iNY.js                        51.40 kB │ gzip:  18.10 kB
dist/assets/index-DGVGc5O0.js                       195.34 kB │ gzip:  61.49 kB
dist/assets/charts-Ci9kBfmb.js                      408.25 kB │ gzip: 111.43 kB
```
No Vite chunk-size warnings remain (previously a single `674.74 kB` chunk).

---

## 5. Honest Production-Readiness Assessment

**Overall Project Health Score: 84 / 100** (up from **31 / 100** at baseline audit; full category breakdown in [FINAL_QA_REPORT.md](FINAL_QA_REPORT.md)).

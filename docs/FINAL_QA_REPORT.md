# EvalBench — Final End-to-End QA Report

**Audit Date:** 2026-12-28  
**Environment:** Windows, Python 3.11.9 (`.venv311`), Node v24.16.0, npm 11.13.0  
**Git Baseline Checkpoint:** `23ec824` (local repo; nothing pushed)  
**Overall Engineering Health Score:** **84 / 100** *(transparent breakdown below)*

---

## 1. QA Status Matrix

| Category | Status | Evidence |
|---|---|---|
| **Authentication** | **PASS** | `pytest` verified registration, login, `scrypt` hashing, HS256 JWT expiration, HttpOnly cookie behavior, anonymous `401` across 6 protected routes, personal API token create/use/revoke, and Alice-vs-Bob resource isolation. |
| **Security** | **PASS** *(with documented residual notes)* | Gemini header auth (`x-goog-api-key`), secret-redacting `sanitize_error()`, SSRF blocking (metadata, loopback, private, decimal/hex IPv4, bad schemes, embedded creds, `follow_redirects=False`), HKDF-Fernet encryption, prod secret/CORS guards, 429 rate limiter verified, CSV formula neutralization verified, `npm audit --omit=dev` = **0 vulnerabilities**, hardcoded secret scan = **0 hits**, tracked sensitive files = **0 hits**. |
| **Database** | **PASS** *(SQLite verified; Postgres unverified)* | Alembic `upgrade head` → `current` (`001_initial (head)`) → `downgrade base` → `upgrade head` all exited `0` on fresh temp SQLite DB. SQLite `PRAGMA foreign_keys=ON`, `WAL`, and `busy_timeout=5000` enabled. |
| **Providers** | **PASS (Mocked) / NOT TESTED (Live)** | All 5 adapters audited; mocked tests verified Gemini header-only auth & free `/models` validation, Anthropic free `/models` validation, OpenAI-compatible 429 retry + `Retry-After`, post-TTFT streaming TPS fix, and cancellable retry sleep. **No live API keys configured — real paid API calls were NOT executed.** |
| **Benchmark engine** | **PASS** *(Celery/Redis runtime not tested live)* | Multi-model mocked execution, per-model error isolation, all-failed → `failed`, pre-cancelled stays `cancelled`, immediate model-row cancellation status, throttled `_check_cancelled_throttled()` wired into retries, and `SessionLocal()` + `asyncio.Lock` isolation all verified. |
| **Evaluations** | **PASS** | Fixed & tested `exact_match` (whitespace, case, Unicode `café`/`CAFÉ`), `contains`, `keyword_match`, `numeric_tolerance` (units, answer phrases, leading `+`, commas `1,200.5`, zero tolerance), `json_validation` (keys/subset/exact/schema/fences/malformed), safe AST `custom_python` (disabled by default; `__import__` blocked), and `llm_judge` (delimiters, clamped `[0,1]` score, parser). |
| **Statistics & Pricing** | **PASS** | Independently verified textbook values: Wilson 95% CI `(4,4)` = `[0.510109, 1.0]`, sample std `[10,20,30]` = `10.0`, `P95` = `29.0`, `P99` = `29.8`, zero-variance `mean_ci` = `[10.0, 10.0]`, exact McNemar `(b=4,c=0)` `p = 0.125`, Cohen's `d_z` = `2.0`. Fixed double-counting bug in `cost_per_correct_answer`. |
| **Frontend** | **PASS** *(limited E2E breadth)* | `npx tsc --noEmit` Exit `0`, Vitest **3/3 passed**, Vite build Exit `0` with zero chunk warnings (`index.js` 195.34 kB). Added dataset/test-case inline editing, delete confirmation, and file-input reset. Earlier live local dev session confirmed Vite proxy + auth screen. No Playwright/visual screenshot run (`chrome_devtools` MCP unavailable). |
| **Docker** | **NOT TESTED** | `docker` CLI is not installed on this host. Static review completed on `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, and `docker-compose.yml`. |
| **CI/CD** | **NOT TESTED** | `.github/workflows/ci.yml` configured cleanly (Alembic, `pytest`, `tsc`, `npm test`, `npm run build`, `npm audit --omit=dev`). Not executed on GitHub because nothing has been pushed. |

---

## 2. Test Execution Summary

| Suite | Total | Passed | Failed | Skipped | Notes |
|---|---:|---:|---:|---:|---|
| Backend `pytest` (`backend/tests/`) | 33 | **33** | 0 | 0 | 49.35s, Exit `0`, 1 warning (`httpx2` deprecation from Starlette) |
| Frontend `vitest` (`frontend/src/App.test.tsx`) | 3 | **3** | 0 | 0 | 26.64s, Exit `0` |
| TypeScript `tsc --noEmit` | 1 | **1** | 0 | 0 | Exit `0` |
| Vite production `npm run build` | 1 | **1** | 0 | 0 | 25.30s, Exit `0`, zero warnings |
| Alembic round-trip (`upgrade/current/downgrade/upgrade`) | 4 | **4** | 0 | 0 | All Exit `0` |
| Production `npm audit --omit=dev` | 1 | **1** | 0 | 0 | **0 vulnerabilities** |
| Real LLM provider live tests | 0 | 0 | 0 | **All** | **NOT TESTED** (no API keys / no approval) |
| Docker Compose runtime | 0 | 0 | 0 | **All** | **NOT TESTED** (`docker` unavailable) |
| `ruff` / `mypy` / `bandit` / `pip-audit` | 0 | 0 | 0 | **All** | Not installed in `.venv311` |

---

## 3. Additional Bugs Found & Fixed During Final QA Pass

These real bugs were discovered during this independent final QA audit (beyond the earlier 7-phase transformation) and fixed with regression tests:

1. **`ENG-CANCEL-RETRY` (High):** `_with_retries()` accepted `cancel_check`, but `BaseProvider.generate()` and `engine.py` never passed it — cancelling during an HTTP 429 `Retry-After: 30` backoff would wait out the full retry sleep. **Fixed:** Added `cancel_check` parameter across `BaseProvider`/all adapters + chunked `_sleep_cancellable()`, wired throttled cancellation check from `engine.py`. Verified by `test_retry_aborts_immediately_on_cancel`.
2. **`STREAM-TPS` (High):** All 3 streaming `_generate_stream()` methods computed `max((elapsed - ttft), elapsed)`, which always equaled `elapsed_ms` and ignored TTFT. **Fixed:** Added `_compute_stream_tps()` measuring post-TTFT generation duration accurately. Verified by `test_stream_tps_uses_post_ttft_duration`.
3. **`COST-DOUBLE-COUNT` (High):** `cost_per_correct_answer` summed `det_passed + judge_passed`, double-counting cases evaluated by both deterministic and LLM-judge evaluators. **Fixed:** Uses `det_passed` when `det_valid > 0` (falls back to `judge_passed` only if no deterministic eval exists). Verified by `test_cost_per_correct_does_not_double_count_judge_plus_det`.
4. **`DATASET-CSV-EDGE` (Medium):** Blank trailing CSV rows caused spurious 422 errors, malformed extra unquoted CSV columns silently fell into `row[None]`, and `dataset_summaries` contained a dead ternary (`if False`). **Fixed** and verified by `test_csv_blank_trailing_rows_and_malformed_extra_columns`.
5. **`PROVIDER-PATCH-WIPE` (Medium):** Sending `api_key: ""` or whitespace on `PATCH /api/v1/providers/{id}` silently wiped the stored encrypted key. **Fixed:** Added explicit `clear_api_key: bool = False`; blank `api_key` is safely ignored. Verified by `test_provider_patch_empty_key_does_not_wipe_stored_secret`.
6. **`CANCEL-MODEL-STATUS` (Low):** `POST /api/v1/benchmarks/{id}/cancel` did not immediately mark still-`pending`/`running` `BenchmarkModel` rows as `"cancelled"`. **Fixed.**
7. **`EVAL-LEADING-PLUS` (Low):** `_NUMBER_UNIT_RE` did not match leading `+` signs (e.g., `"+60"`). **Fixed** and verified by `test_numeric_unicode_and_independent_statistics_accuracy`.
8. **`FE-DATASET-EDIT` (Medium):** `DatasetsPage` lacked inline editing for dataset metadata and existing test cases (even though backend `PATCH` endpoints existed), deleted datasets without confirmation, and did not reset the `<input type="file">` value after upload. **Fixed.**
9. **`GITIGNORE-BAK` (Low):** Added `*.bak` to `.gitignore` so `backend/llm_benchmarks.legacy.bak` can never be committed.

---

## 4. Transparent Engineering Health Score: **84 / 100**

| Category | Max | Score | Rationale |
|---|---:|---:|---|
| Authentication & User Isolation | 15 | **13** | Strong `scrypt`, JWT, cookie, API tokens, isolation tests; stateless JWT logout & no password reset/MFA. |
| Security Hardening | 15 | **13** | Zero prod npm CVEs, Gemini header auth, sanitizer, SSRF (+ decimal/hex loopback), HKDF, rate limit, CSV safe; in-memory limiter & DNS TOCTOU note. |
| Database & Migrations | 10 | **9** | Explicit DDL round-trip verified on SQLite, WAL + FK pragma; Postgres live test pending. |
| Benchmark Engine & Workers | 10 | **9** | Cancellation interrupts retries, independent failures, `SessionLocal()` + lock, Celery task written; Redis/Celery live test pending. |
| Provider Integrations | 10 | **7** | All 5 adapters well-built & mocked-verified, post-TTFT fixed; live external API calls NOT TESTED. |
| Evaluations, Statistics & Pricing | 15 | **15** | Independent textbook math verified, double-counting fixed, sourced pricing catalog, safe AST custom eval, hardened LLM judge. |
| Frontend UX & Build | 15 | **13** | Clean 12-view SaaS dashboard, multi-model + controlled params, inline edits, zero build warnings; limited automated E2E coverage (3 Vitest tests). |
| Docker, CI/CD & Tooling | 10 | **5** | Production Dockerfiles/Nginx/Compose/CI ready; Docker runtime & `ruff`/`mypy`/`bandit`/`pip-audit` not verified locally. |
| **Total** | **100** | **84** | **Strong, verified pre-production codebase; live provider & Docker checks remain.** |

---

## 5. Readiness Verdicts

- **Ready for GitHub:** **YES** (clean `.gitignore`, zero tracked secrets/DBs/`.bak`/`.env`, CI workflow ready, accurate docs). Wait for explicit user approval before pushing.
- **Ready for Public Deployment:** **NOT YET** — run live Docker Compose + Postgres 16 + Redis/Celery verification, test a small live run with real API keys, switch rate limiting to Redis for multi-replica scaling, and scan Python deps with `pip-audit`/`bandit`.

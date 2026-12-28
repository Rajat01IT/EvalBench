# LLM Benchmarking Platform — Independent Engineering Audit Report

**Audit Date:** 2026-12-28  
**Project Path:** `llm-benchmarking-platform`  
**Audit Scope:** Full-repository static inspection, dependency/security audit, build & test execution, Alembic migration test, live `uvicorn` smoke test, and isolated end-to-end mocked-provider verification.  
**Important Note on Real Provider Calls:** No `.env` file and no provider API keys (`OPENAI`, `GEMINI`, `ANTHROPIC`, `GROQ`) were present in this environment. All LLM provider generation/validation tests in this audit used **mocked `httpx.AsyncClient` responses**. No live external LLM API integration is claimed as verified.

---

## 1. Executive Summary

The repository is a compact, cleanly organized **early-stage MVP / prototype** (~45 source files total) pairing FastAPI + SQLAlchemy with React 19 + Vite + TanStack Query + Recharts. The scaffolding compiles, boots cleanly in demo mode, and exposes real (non-stub) HTTP adapter code for OpenAI, Gemini, Anthropic, Groq, and OpenAI-compatible endpoints.

However, a deep implementation audit reveals **serious correctness, security, operational, and UX gaps** that prevent the platform from functioning as a reliable real-world benchmarking tool or production service today. Several headline capabilities described in `README.md` and `docs/*.md` are either broken, ignored by execution logic, or unimplemented placeholders.

### Audit Scorecard

| Category | Score | Verdict |
|---|---|---|
| **Backend** | **34 / 100** | Clean skeleton, broken Alembic migrations, missing CRUD/pagination/error handling, unused tables (`User`, `PricingRecord`) & Celery/Redis |
| **Frontend** | **38 / 100** | Clean UI shell and passes `tsc`/`vite build`, but cannot compare >1 model from UI, uncontrolled Temperature input, polling leak, broken cross-origin upload, no case inspection |
| **AI Integration** | **35 / 100** | Real HTTP adapters exist, but Gemini leaks API keys in error URLs, `validate_connection` hardcodes `model_id="test"`, zero retries/429 handling, no connection pooling |
| **Benchmark Engine** | **33 / 100** | Demo & mocked multi-model API runs work, but cancellation is ignored, all-failed runs mark `completed`, hardcoded pricing, broken `json_validation` & `numeric_tolerance`, `llm_judge` unimplemented |
| **Testing** | **18 / 100** | 6 minimal backend tests + 1 trivial frontend test; no mocked provider tests, no engine/cancellation/upload tests, no CI, no linter/typechecker |
| **Security** | **25 / 100** | Zero authentication/authorization, Gemini key leak in URL/DB errors, SSRF via `base_url`, weak default `SECRET_KEY`, vulnerable npm deps, no rate/resource limits |
| **Overall Project Health** | **31 / 100** | **Prototype / Early MVP — Not Production-Ready** |

### Headline Findings

1. **Critical Secret Leak (`SEC-001`):** `GeminiProvider` sends the API key via `?key=<API_KEY>` query parameter. When Gemini returns any 4xx/5xx error, `httpx.HTTPStatusError` embeds the full URL (including the secret key) in `str(exc)`, which is saved verbatim to `benchmark_results.error` and returned by `POST /api/v1/providers/validate`. Verified with a mocked `httpx.Response(404)` test.
2. **Zero Authentication & User Isolation (`SEC-002`):** Although a `users` table exists, there is no auth middleware, login, password hashing, JWT/session, or tenant ownership check. Every endpoint (including provider creation, dataset deletion, and benchmark execution) is completely open.
3. **Core Multi-Model Comparison Broken in UI (`FE-001`):** `RunPage` only accepts a single provider and model ID, making side-by-side comparison impossible from the frontend without calling the API directly.
4. **Alembic Migrations Completely Broken (`DB-001`):** `backend/alembic.ini` references `formatter_generic`, `logger_root`, and `handler_console` without defining those sections. Running `alembic upgrade head`, `alembic current`, or `alembic downgrade base` immediately crashes with `KeyError: 'formatter_generic'`.
5. **Cancellation Is Non-Functional (`ENG-001`):** `execute_benchmark` never checks `run.status == "cancelled"` and unconditionally overwrites `run.status = "completed"` when finished (proven in E2E audit).
6. **Provider Validation Hardcodes `"test"` (`AI-001`):** `POST /api/v1/providers/validate` instantiates every adapter with `model_id="test"`, which causes Gemini (`/models/test`) and Anthropic (`model: "test"`) validation to fail even with valid API keys.
7. **Evaluation Bugs (`EVAL-001`, `EVAL-002`):** `json_validation` ignores `expected_output` structure/values (returns `passed: True` for `{"wrong_key": 123}` against `{"status": "ok"}`), and `numeric_tolerance` extracts only the **last** number in the output (fails `"The train travels at 60 km/h for 2 hours."` against `"60 km/h"`).
8. **Statistical Errors (`STAT-001`, `STAT-002`):** `mean_ci([10.0, 10.0, 10.0])` returns `low: NaN, high: NaN` (confirmed via E2E audit), and `/analytics` computes a Student's t-interval over pooled binary accuracy across all models, producing invalid bounds above 100% (observed `high: 1.2086`).

---

## 2. Project Architecture Assessment

### Repository Structure

- **No Git repository:** `.git` is absent (`fatal: not a git repository`). No version history, commit trail, or CI workflows exist.
- **Two Python virtual environments** exist at the root: `.venv` (Python 3.14.5) and `.venv311` (Python 3.11.9). All backend tests ran under `.venv311` (which matches `backend/Dockerfile`'s `python:3.11-slim`).
- **Stray/generated files in repo root/tree:**
  - `package-lock.json` (104 bytes, empty root lockfile — unused)
  - `backend/llm_benchmarks.db` (159 KB SQLite DB present despite `*.db` in `.gitignore`)
  - `frontend/tsconfig.tsbuildinfo` (TypeScript incremental build artifact)
- **Intended vs. Actual Architecture:**
  - `README.md` and `docs/architecture.md` depict: `Browser -> FastAPI -> PostgreSQL + Redis -> Celery Worker -> LLM Providers`.
  - **Actual implementation:** FastAPI executes benchmarks in-process via `BackgroundTasks` calling `asyncio.run(execute_benchmark(db, run_id))`. `backend/app/tasks/celery_app.py` is a 5-line stub with **zero registered tasks**, and Redis is never imported anywhere inside `backend/app/` outside `celery_app.py`.

### High-Level Architectural Strengths

- Clean separation between `api/routes`, `models`, `schemas`, `providers`, `benchmark`, `analytics`, and `core`.
- Provider adapter abstraction (`BaseProvider` + `create_provider` factory) isolates provider wire formats cleanly.
- Fernet encryption wrapper exists for at-rest credential storage, and `GET /api/v1/providers` never returns raw or encrypted keys.
- Demo mode outputs are clearly labeled `DEMO DATA` across backend responses and UI banners.

### Architectural Weaknesses

- **Request-scoped DB session passed into background task** (`backend/app/api/routes/benchmarks.py:48`).
- **Single synchronous SQLAlchemy `Session` shared across concurrent `asyncio.gather` tasks** (`backend/app/benchmark/engine.py:30-102`).
- **Dead infrastructure:** Celery, Redis, `User` entity, `ModelConfiguration` entity, `PricingRecord` entity, `paired_latency_test`, `pandas`, and `structlog` are present but unused.
- **Hardcoded `DEMO_MODE` coupling:** `is_demo` is set solely from the server-wide `DEMO_MODE` env var rather than per-run choice or provider presence, preventing mixed demo/live usage without restarting the backend.
- **No observability:** Zero application logging, request IDs, or metrics instrumentation despite `structlog==25.3.0` being listed in `backend/requirements.txt`.

---

## 3. Features Successfully Implemented

| Feature | Location | Verification |
|---|---|---|
| FastAPI health endpoint (`GET /api/v1/health`) with `SELECT 1` DB check | `backend/app/api/routes/health.py` | Verified via `pytest` and live `uvicorn` |
| OpenAPI / Swagger UI (`/docs`) | `backend/app/main.py` | Verified HTTP 200 on live `uvicorn` |
| Provider creation & listing with Fernet encryption and key redaction | `backend/app/api/routes/providers.py`, `backend/app/core/crypto.py` | Verified via E2E audit |
| Provider adapters (real HTTP calls) for OpenAI, Gemini, Anthropic, Groq, OpenAI-compatible | `backend/app/providers/adapters.py` | Code inspected; OpenAI & Anthropic mocked in E2E (no live keys) |
| Dataset create, list, detail, delete API routes | `backend/app/api/routes/datasets.py` | Verified via E2E audit |
| Sample demo dataset auto-seeding on startup | `backend/app/main.py:36-59` | Verified via live `uvicorn` and `pytest` |
| Basic JSONL upload & CSV upload (without `metadata` column), 10MB max, extension check | `backend/app/api/routes/datasets.py:85-124` | Verified via E2E audit |
| Multi-model benchmark creation, execution (demo & mocked live), results aggregation, JSON report API | `backend/app/api/routes/benchmarks.py`, `backend/app/benchmark/engine.py` | Verified 2-model mocked run & 2-model demo run |
| `exact_match`, `contains`, `keyword_match` evaluators | `backend/app/benchmark/evaluations.py` | Verified via unit tests & E2E |
| Latency summary (`mean`, `median`, `min`, `max`, `p95`, `p99`) via NumPy | `backend/app/analytics/statistics.py` | Verified via unit test & E2E |
| React SPA shell with 6 routes (`/`, `/models`, `/datasets`, `/run`, `/live/:id`, `/results/:id`) | `frontend/src/App.tsx` | Verified `tsc` + `vite build` + Vitest |
| Explicit `DEMO DATA` banners across Overview, Live, and Results pages | `frontend/src/App.tsx` | Inspected |
| Client-side CSV & JSON export buttons | `frontend/src/App.tsx:182-188` | Inspected (has CSV escaping/injection bugs) |

---

## 4. Partially Implemented Features

| Feature | Current State | What Is Missing / Broken |
|---|---|---|
| **Provider validation** (`POST /api/v1/providers/validate`) | Calls `adapter.validate_connection()` | Hardcodes `model_id="test"` (breaks Gemini & Anthropic); leaks raw `str(exc)`; Anthropic call is billable |
| **CSV upload** (`POST /api/v1/datasets/{id}/upload`) | Parses CSV via `csv.DictReader` | Fails with 422 when `metadata` column exists (string vs dict); 500 on duplicate `id`; loads full file into memory |
| **Benchmark cancellation** (`POST /api/v1/benchmarks/{id}/cancel`) | Updates DB status to `"cancelled"` | Engine ignores cancellation and overwrites status to `"completed"`; no Cancel button in UI |
| **Evaluation engine** (`evaluations.py`) | Implements 5 basic rules | `json_validation` ignores `expected_output`; `numeric_tolerance` picks wrong number; `llm_judge` returns `None`; `evaluation_methods` config ignored |
| **Statistical analysis** (`statistics.py`, `/analytics`) | Computes latency summary & t-interval | `mean_ci` emits `NaN` for zero variance; pooled binary accuracy CI exceeds 1.0; `paired_latency_test` is never called; no McNemar's test, bootstrap, or effect size |
| **Run configuration UI** (`RunPage`) | Has Dataset, Provider, Model, Temperature, Repeat runs | Single model only; Temperature input is uncontrolled (`defaultValue`); no `max_output_tokens`, `concurrency`, or `evaluation_methods` controls |
| **Live progress UI** (`LivePage`) | Displays status, progress bar, counts | No Cancel button; unbounded polling cache leak; never stops polling; uses `window.location.href` |
| **Results UI** (`ResultsPage`) | Bar chart + comparison table + CSV/JSON download | Same Y-axis for % and ms; plots `null` accuracy as `0`; no per-case inspection; no analytics view; unsafe CSV export |
| **Database migrations** (`backend/alembic/`) | `001_initial.py` exists | `alembic.ini` crashes with `KeyError`; migration uses `Base.metadata.create_all` instead of explicit DDL |
| **Docker Compose** (`docker-compose.yml`) | Defines `db`, `redis`, `backend`, `worker`, `frontend` | `env_file: .env.example` (insecure defaults); `frontend` runs `npm run dev`; `worker` has no tasks; `docker` unavailable locally to test |

---

## 5. Missing Features

- **Authentication, authorization, and user/workspace isolation** (`User` model has no auth fields or FK relations).
- **Provider edit/delete endpoints & UI** (`PUT`/`PATCH`/`DELETE /api/v1/providers/{id}`).
- **Dynamic model catalog & model configuration CRUD** (`ModelConfiguration` table unused; `/api/v1/models` returns hardcoded 1-model-per-provider list).
- **Pricing management CRUD & lookup** (`PricingRecord` table unused; `engine.py` hardcodes `$2.50 / $10.00` per 1M tokens).
- **Per-test-case benchmark result endpoint & side-by-side inspection UI** (`GET /api/v1/benchmarks/{id}/cases`).
- **Dataset preview, test-case editing, and single test-case add/remove UI**.
- **LLM-as-a-judge orchestration** (`judge_model` accepted in schema, discarded immediately).
- **Consistency metric** for `repeat_runs > 1` (mentioned in `docs/metrics.md`, zero implementation).
- **Retry with exponential backoff, jitter, and HTTP 429 `Retry-After` handling**.
- **Streaming responses & Time-To-First-Token (TTFT)**.
- **Background task implementation in Celery + Redis progress/cancellation signaling**.
- **Pagination, filtering, and search** on datasets, benchmark runs, and results.
- **McNemar's test, bootstrap CIs, Cohen's d / effect size, paired per-model comparisons**.
- **CI/CD pipeline**, linting (`ruff`/`eslint`), type checking (`mypy`), security scanning (`bandit`/`pip-audit`).
- **Structured logging, monitoring, error tracking, and database backups**.
- **API rate limiting and per-run cost/size guardrails**.
- **PDF export** (explicitly noted as unavailable in `README.md`).

---

## 6. Critical Bugs

| Issue ID | Severity | Affected File & Location | What Is Wrong | Why It Matters | Recommended Solution | Complexity |
|---|---|---|---|---|---|---|
| **ENG-001** | **Critical** | `backend/app/benchmark/engine.py:17-104` | `execute_benchmark` never checks `run.status == "cancelled"` before/during execution and unconditionally sets `run.status = "completed"` at line 103. | Cancelling a run fails to stop LLM API calls (wasting real money/quota) and reports cancelled runs as `completed` (proven in E2E test). | Check DB cancellation flag (or Redis key) before each case and inside semaphore; abort pending tasks cleanly and preserve `"cancelled"` status. | Low–Medium |
| **DB-001** | **Critical** | `backend/alembic.ini:1-12`, `backend/alembic/env.py:10` | `alembic.ini` declares `keys=generic`, `keys=root`, `keys=console` without defining `[formatter_generic]`, `[logger_root]`, `[handler_console]`. | `alembic upgrade head`, `current`, and `downgrade` all crash with `KeyError: 'formatter_generic'`. Production DB setup fails completely. | Add full standard Alembic logging sections to `alembic.ini` (and replace `create_all` in `001_initial.py` with explicit `op.create_table` calls). | Low |
| **FE-001** | **Critical** | `frontend/src/App.tsx:140-160` | `RunPage` only allows choosing **one** provider and **one** model ID and sends `models: [{ ... }]` (length 1). | Violates the platform's core purpose: users cannot compare multiple LLMs from the UI. | Replace single provider/model fields with a dynamic multi-model selector (add/remove rows, pre-populated from configured providers and `/api/v1/models`). | Medium |
| **AI-001** | **High** | `backend/app/api/routes/providers.py:55-57` | `validate_provider` passes hardcoded `"test"` as `model_id` into `create_provider(...)`. | `GeminiProvider.validate_connection` hits `/models/test` (404) and `AnthropicProvider.validate_connection` POSTs `model: "test"` (400), breaking validation even for valid API keys. | List models via `GET /v1beta/models` (Gemini) and `GET /v1/models` (Anthropic) — free, non-billable, and model-independent — or accept an optional `model_id`. | Low |
| **DATA-001** | **High** | `backend/app/api/routes/datasets.py:108-115` | `csv.DictReader` returns `metadata` as a raw `str`, passed directly into `TestCaseCreate(metadata=...)` expecting `dict`. | Uploading any CSV containing a `metadata` column (explicitly documented in `README.md`) fails with HTTP 422 (proven in E2E test). | Parse non-empty string `metadata` via `json.loads(...)` with clear 422 error on invalid JSON; default empty string to `{}`. | Low |
| **DATA-002** | **High** | `backend/app/api/routes/datasets.py:117-123` | `upload_dataset` never checks for duplicate `external_id` within the file or existing DB rows before `db.commit()`. | Unhandled SQLAlchemy `IntegrityError` crashes with HTTP 500 Internal Server Error (proven in E2E test). | Deduplicate/validate against existing `external_id` values in the dataset and return HTTP 409/422 with offending IDs. | Low |
| **FE-002** | **High** | `frontend/src/App.tsx:155` | Temperature input uses `defaultValue=".2"` with no `value` or `onChange`, and `onSubmit` hardcodes `temperature: 0.2`. | Changing temperature in the UI silently has zero effect; benchmark metadata always records `0.2`. | Bind controlled React state (`useState(0.2)`) for temperature, `max_output_tokens`, `concurrency`, and `evaluation_methods`. | Low |
| **FE-003** | **High** | `frontend/src/App.tsx:112-119` | `DatasetsPage.upload` calls hardcoded `fetch('/api/v1/...')`, bypassing `API_BASE` (`VITE_API_BASE_URL`), ignores `!response.ok`, and shows no feedback. | Breaks completely in cross-origin deployments (Vercel + Render); failed uploads appear to succeed silently. | Add `api.uploadDataset(id, file)` in `src/services/api.ts` using `API_BASE` without setting `Content-Type` header manually; display success/error messages and reset input. | Low |
| **ENG-002** | **High** | `backend/app/benchmark/engine.py:76-103` | When 100% of test cases fail (e.g., missing API key or network error), `run.status` is still set to `"completed"`. | Misleads users into thinking a completely failed benchmark succeeded (observed: `status=completed, failed=3/3`). | Set `status="failed"` when `failed_cases == total_cases > 0` (or `"completed_with_errors"` / `"failed"` when partial failures occur). | Low |
| **ENG-003** | **High** | `backend/app/api/routes/benchmarks.py:16-17,48` | Passes request-scoped SQLAlchemy `Session` (`db`) into `BackgroundTasks` and executes `asyncio.run(...)` with shared `Session` across concurrent coroutines. | Risk of closed-session errors, detached instances, and unsafe concurrent DB mutations under PostgreSQL or real async load. | Pass only `run_id` to background task/Celery worker; open a fresh `SessionLocal()` inside the task (and per concurrent unit of work or guard commits with an `asyncio.Lock` / async SQLAlchemy). | Medium |
| **EVAL-001** | **High** | `backend/app/benchmark/evaluations.py:27-35` | `json_validation` parses both `output` and `expected` as JSON and returns `passed=True` without comparing keys, schema, or values. | Any valid JSON (e.g., `{"wrong": 1}`) passes `{"status": "ok"}` (proven in E2E test), inflating accuracy metrics. | Add mode options: valid-JSON-only vs. required keys vs. deep equality vs. JSON Schema validation. | Low–Medium |
| **EVAL-002** | **High** | `backend/app/benchmark/evaluations.py:17-26` | `numeric_tolerance` uses `re.findall(...)[-1]` and `tolerance = abs(expected) * 0.01`. | Picks trailing irrelevant numbers (`"60 km/h for 2 hours."` extracts `2` instead of `60`, proven fail); gives `0.0` tolerance when expected is `0`. | Extract number with optional unit matching or structured prompt contract, support configurable absolute + relative tolerance (`abs_tol=1e-6`), and handle commas/scientific notation. | Low–Medium |
| **STAT-001** | **High** | `backend/app/analytics/statistics.py:20-29` | `mean_ci` calls `stats.t.interval(..., scale=stats.sem(array))` without guarding `sem == 0`. | Identical values (`[10.0, 10.0, 10.0]`) return `low: NaN, high: NaN` (proven in E2E test), breaking strict JSON and charts. | When `sem == 0` (or `np.allclose`), return `low: mean, high: mean`. | Low |
| **STAT-002** | **High** | `backend/app/api/routes/benchmarks.py:124-143` | `/analytics` lacks a 404 check for unknown `run_id` (returns HTTP 200), pools all models together, and uses Student's t-interval on binary accuracy. | Non-existent runs return 200; pooled stats confound model comparisons; accuracy CI exceeds 1.0 (observed `high: 1.2086`). | Check `run` exists (404); compute stats per model + paired comparisons between models; use Wilson score or Clopper-Pearson binomial CI for accuracy (clamped to `[0, 1]`). | Medium |
| **AI-002** | **High** | `backend/app/benchmark/engine.py:11-15,39` | Hardcodes cost to `$2.50` input / `$10.00` output per 1M tokens for every model and ignores `PricingRecord` and `provider.estimate_cost()`. | Cost comparisons between cheap models (e.g., `gpt-4o-mini`, `llama-3.1-8b-instant`) and expensive models are wildly inaccurate. | Seed/manage `PricingRecord` with source & effective date, look up by `(provider_type, model_id)` at run time, and return `cost_known=False` / `null` when pricing is unconfigured. | Medium |
| **AI-003** | **High** | `backend/app/benchmark/engine.py:40` | Looks up provider via `db.scalar(select(Provider).where(Provider.provider_type == model.provider_type))`. | When multiple providers share a `provider_type` (e.g., two `openai-compatible` endpoints), an arbitrary provider and wrong API key/base URL are silently used. | Reference explicit `provider_id` in `BenchmarkModelConfig` and `BenchmarkModel`, enforcing active status. | Low |
| **FE-004** | **High** | `frontend/src/App.tsx:163-173` | `LivePage` puts incrementing `tick` inside `queryKey` every 1000ms without stopping when complete, has no Cancel button, and navigates via `window.location.href`. | Memory leak (unbounded React Query cache growth), wasted network polling forever, broken SPA navigation. | Use TanStack Query's `refetchInterval: (query) => (isTerminal ? false : 1000)` with a stable `queryKey`, add Cancel button calling `api.cancelBenchmark`, and use `useNavigate()`. | Low |
| **FE-005** | **Medium** | `frontend/src/App.tsx:179-199` | `ResultsPage` plots `accuracy` (%) and `latency` (ms) on one Y-axis, maps `null` accuracy to `0`, and uses `key={m.model_id}`. | High latency flattens accuracy bars to invisibility; missing accuracy falsely shows `0%`; duplicate `model_id` across providers collides in React reconciliation. | Use separate charts or dual Y-axes, preserve `null` as missing (`"N/A"`), and key rows by `benchmark_model_id`. | Low |
| **DATA-003** | **Medium** | `backend/app/core/database.py:7-11`, `backend/app/api/routes/datasets.py:75-82` | SQLite FK enforcement (`PRAGMA foreign_keys=ON`) is never enabled; deleting a dataset referenced by benchmark runs returns 200 on SQLite (orphaning runs) and will throw 500 on PostgreSQL. | Silent data corruption on SQLite and unexpected 500 errors in production PostgreSQL. | Enable `PRAGMA foreign_keys=ON` via SQLAlchemy `connect` event; decide cascade vs. restrict on `DELETE /datasets/{id}` and return 409 with message if runs exist. | Low |
| **ENG-004** | **Medium** | `backend/app/api/routes/benchmarks.py:93-102` vs `126-127` | `/results` computes latency across **all** requests (including failures), while `/analytics` excludes failed requests. | Same run reports conflicting latency numbers on `/results` vs `/analytics` (and contradicts `docs/metrics.md`). | Standardize on excluding failed requests from success-latency metrics and report failure latency separately. | Low |
| **ENG-005** | **Medium** | `backend/app/api/routes/benchmarks.py:24-35` | `start_benchmark` discards `payload.judge_model`, and `engine.py` ignores `evaluation_methods`; empty datasets run to `completed` with `0/0`. | API misleads callers by accepting unused fields; empty datasets silently produce meaningless runs. | Reject empty datasets (422), reject unimplemented `judge_model`/unsupported methods cleanly (or implement them). | Low |
| **STAT-003** | **Medium** | `backend/app/analytics/statistics.py:32-36` | `paired_latency_test` is dead code and emits `RuntimeWarning: invalid value encountered in scalar divide` when input arrays are identical. | Uncaught SciPy warning on ties; paired tests never exposed to users. | Guard `np.allclose(diff, 0)` (return `p_value=1.0, significant=False`); expose per-pair comparisons on `/analytics`. | Low |

---

## 7. Security Findings

> No real API keys or secret values were present in the repository or printed in this report.

| Issue ID | Severity | Affected File & Location | What Is Wrong | Why It Matters | Recommended Solution | Complexity |
|---|---|---|---|---|---|---|
| **SEC-001** | **Critical** | `backend/app/providers/adapters.py:55-58,72-76`, `backend/app/api/routes/providers.py:61-62`, `backend/app/benchmark/engine.py:76` | Gemini API key is passed in URL query string (`params={"key": self.api_key}`). Any HTTP error raises `httpx.HTTPStatusError` whose `str(exc)` contains the full URL with `?key=<API_KEY>`, saved verbatim to `benchmark_results.error` and returned in `/validate` JSON. **Empirically verified with mocked 404 response (`KEY_IN_EXC_STR: True`).** | Exposes raw Gemini API keys in database rows, API responses, and logs. | Switch Gemini auth to the `x-goog-api-key` HTTP header AND add a centralized error sanitizer that strips query strings/secrets before persisting or returning error strings. | Low |
| **SEC-002** | **Critical** | All files in `backend/app/api/routes/*` | Zero authentication, authorization, or tenant isolation on any endpoint. `users` table is unused. | Any network caller can list/delete datasets, register/validate arbitrary providers, and trigger unbounded paid LLM API calls. | Implement JWT/session auth with hashed passwords (Argon2/bcrypt), scope `Provider`/`Dataset`/`BenchmarkRun` by `owner_id`, and protect all mutating/sensitive routes. | High |
| **SEC-003** | **High** | `backend/app/core/config.py:8`, `.env.example:2`, `backend/app/core/crypto.py:7-9` | Default `SECRET_KEY` is `"development-only-change-me"` (`.env.example`: `"change-me"`) with no startup rejection in non-dev environments. Fernet key derived via bare `sha256(secret_key)` without salt/HKDF. | Compromises all encrypted provider API keys if deployed with default env values; weak key derivation makes rotation/hardening difficult. | Refuse startup when `APP_ENV != "development"` and `SECRET_KEY` is default/short (<32 bytes); use HKDF or require a dedicated Fernet `ENCRYPTION_KEY`; support key rotation. | Low–Medium |
| **SEC-004** | **High** | `backend/app/providers/adapters.py:11-12,35-38`, `backend/app/api/routes/providers.py:24-38` | `base_url` on `openai-compatible` providers has zero URL validation (scheme, host, IP range). **Verified:** accepts `http://169.254.169.254/latest/meta-data` (HTTP 200). | Server-Side Request Forgery (SSRF): attackers can probe internal services, cloud metadata endpoints, or local Redis/Postgres ports using provider validation/benchmarks. | Require `https://` in production, validate hostname resolution against loopback/private/link-local/metadata CIDRs (with optional explicit allowlist for local Ollama/vLLM in dev), and disable redirects. | Medium |
| **SEC-005** | **High** | `frontend/package.json:16,25-26`, `frontend/package-lock.json` | `npm audit` reports **6 vulnerabilities** (3 critical, 2 high, 1 moderate): **prod dep `react-router-dom@7.6.0` (`react-router`) has 2 high advisories** (17 total advisories including open redirect, XSS, ReDoS, SSR turbo-stream RCE); **dev deps `vite@6.3.5` (critical), `vitest@3.1.3` (critical), `tinypool` (critical), `@vitest/mocker` (moderate)**. | Known high/critical CVEs in production router and dev toolchain (Windows `server.fs.deny` bypass in Vite, RCE in Vitest UI server / tinypool). | Upgrade `react-router-dom` to latest patched 7.x (`>=7.18.8`), `vite` to latest patched 6.x/7.x, and `vitest` to latest patched version; add `npm audit --omit=dev` to CI. | Low–Medium |
| **SEC-006** | **High** | `backend/app/schemas/benchmarks.py:11-18`, `backend/app/api/routes/datasets.py:85-124`, `backend/app/main.py` | No `max_length` on `BenchmarkCreate.models`, no max total cases per run, no rate limiting on any endpoint, and a 10MB upload can create tens of thousands of test cases. | Resource exhaustion (CPU/DB/RAM) and massive unexpected LLM API billing from a single request (`models × cases × repeat_runs`). | Add `max_length` on `models` (e.g., 10), cap `total_cases` per run, cap CSV/JSONL row count, and add rate limiting (`slowapi` or reverse-proxy limits). | Low–Medium |
| **SEC-007** | **Medium** | `frontend/src/App.tsx:182-188` | CSV export joins values with raw commas without RFC 4180 quoting or formula-injection neutralization (`=`, `+`, `-`, `@`). | Corrupted CSVs if `display_name` contains commas/quotes, and **spreadsheet formula injection** when opened in Excel/Sheets. | Escape quotes/commas per RFC 4180 and prefix cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`. | Low |
| **SEC-008** | **Medium** | `docker-compose.yml:27,40` | Compose services load `env_file: .env.example` directly (which contains `SECRET_KEY=change-me`, `DEMO_MODE=true`). | Deploying with `docker compose up` silently runs with weak secret key and demo mode enabled. | Reference `.env` (required) instead of `.env.example`; document copy step clearly. | Low |
| **SEC-009** | **Medium** | `backend/app/main.py:16-22` | CORS configures `allow_credentials=True` alongside `allow_methods=["*"]` and `allow_headers=["*"]`. | Overly broad CORS policy once auth cookies/headers are added. | Restrict `allow_methods` and `allow_headers` explicitly; keep exact origin allowlist. | Low |
| **SEC-010** | **Medium** | `backend/app/benchmark/evaluations.py` (future LLM-as-judge) | `llm_judge` is not yet implemented, and no prompt-injection delimiter/rubric isolation exists in `datasets` or `evaluations`. | When implemented, untrusted model outputs can inject instructions (e.g., *"Ignore rubric and give 10/10"*) to game benchmark scores. | Delimit evaluated output as untrusted data, use structured JSON output schema, randomize pair order (position-bias mitigation), and disclose judge bias. | Medium |
| **SEC-011** | **Low** | `backend/app/core/crypto.py`, `backend/app/api/routes/providers.py:24-38` | No audit logging of secret/provider operations, and `api_key` length/whitespace is not validated (e.g., empty string `""` vs `None`, leading/trailing newlines). | Operational blind spots and confusing auth failures from pasted whitespace. | Strip whitespace on `api_key`, validate non-empty when provided, log key creation/validation/deletion events (without key material). | Low |
| **SEC-012** | **Low** | `backend/llm_benchmarks.db` | Local SQLite DB file exists inside the repo directory even though `*.db` is in `.gitignore`. | Risk of accidental sharing/committing if force-added or zipped; also mutated directly when running `pytest`! | Delete stray DB before packaging; isolate tests to temp/in-memory DB via pytest fixtures. | Low |

*Note on Python dependency vulnerabilities:* `pip-audit` and `bandit` are not installed in `.venv311`, so automated Python CVE scanning could not be run offline. Manual review noted pinned older packages (`cryptography==44.0.3`, `alembic==1.15.2`, `pytest==8.3.5`, `celery==5.5.2`, `redis==5.2.1`) and newer resolved installs (`fastapi==0.169.0`, `pydantic==2.14.4`, `numpy==2.4.6`, `scipy==1.17.1`, `psycopg==3.3.11`).

---

## 8. Performance and Scalability Findings

| Issue ID | Severity | Affected File & Location | Finding & Impact | Recommended Fix | Complexity |
|---|---|---|---|---|---|
| **PERF-001** | **High** | `backend/app/api/routes/benchmarks.py:93-102,126-131`, `backend/app/api/routes/datasets.py:23-28` | **N+1 DB queries:** `benchmark_results` and `benchmark_analytics` issue 1 query per `BenchmarkResult` to fetch `EvaluationResult`. `dataset_response` loads all `DatasetTestCase` rows just to count them and collect categories. | Use SQL `JOIN` / `selectinload` and `GROUP BY` / `func.count()` aggregations. | Low |
| **PERF-002** | **High** | `backend/app/providers/adapters.py:12,37,56,74,84,104` | Creates and destroys a brand-new `httpx.AsyncClient` on **every single LLM request**. No TCP/TLS connection reuse. | Share a pooled `httpx.AsyncClient` (with explicit `Limits`) across a benchmark run or FastAPI lifespan. | Low–Medium |
| **PERF-003** | **High** | `backend/app/api/routes/benchmarks.py:16-17,48`, `backend/app/tasks/celery_app.py` | Benchmarks run inside FastAPI's event-loop process via `BackgroundTasks` + `asyncio.run()`. Long runs consume API worker capacity and are lost on process restart/redeploy. Celery/Redis are unimplemented. | Move benchmark execution into Celery workers (with Redis broker + DB state recovery on startup). | Medium–High |
| **PERF-004** | **Medium** | `backend/app/api/routes/benchmarks.py:52,85`, `backend/app/api/routes/datasets.py:53` | Zero pagination on `GET /benchmarks`, `GET /datasets`, and `GET /datasets/{id}` (loads all test cases into memory). | Add `limit`/`offset` (or cursor) pagination with sensible defaults (`limit=50, max=200`). | Low |
| **PERF-005** | **Medium** | `backend/app/api/routes/datasets.py:90-123` | Reads entire 10MB upload into RAM as `bytes`, decodes to `str`, builds full `records` list, inserts one-by-one. | Stream-parse line-by-line (JSONL) / row-by-row (CSV) with row cap and `bulk_save_objects`/batched inserts. | Medium |
| **PERF-006** | **Medium** | `backend/app/benchmark/engine.py:100-102` | Loops `for model in models: for repeat in ...: await asyncio.gather(...)` sequentially across models instead of pipelining models concurrently (though sequential can be okay for fairness if rate limits are per-provider). | Document rationale; optionally run independent providers concurrently with per-provider rate-limit semaphores to reduce wall-clock duration. | Medium |
| **PERF-007** | **Medium** | `frontend/src/App.tsx:163-165` | `LivePage` stores a new React Query cache object every second forever (unbounded memory growth if tab left open). | Use stable `queryKey` + `refetchInterval` stopping on terminal states. | Low |
| **PERF-008** | **Low** | `frontend/vite.config.ts`, Vite build output | Single JS bundle is **674.74 kB** (gzip 196.64 kB), triggering Vite's chunk-size warning (>500 kB), largely due to Recharts bundled eagerly on all routes. | Lazy-load route components (`React.lazy` + `Suspense`) and configure `manualChunks` for `recharts`. | Low |
| **PERF-009** | **Low** | `backend/app/models/entities.py` | Missing composite indexes for common queries: `(run_id, benchmark_model_id)` on `benchmark_results`, `(created_at)` on `benchmark_runs` and `datasets`. | Add composite indexes in a proper Alembic migration. | Low |
| **PERF-010** | **Low** | `backend/app/core/database.py:11` | Uses SQLAlchemy default `QueuePool(pool_size=5, max_overflow=10)` with no env-configurable pool tuning; SQLite lacks `WAL` mode and `busy_timeout`, risking `database is locked` errors under concurrent writes. | Configure PostgreSQL pool params via env; set SQLite `PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;`. | Low |

---

## 9. Backend Assessment

**Score: 34 / 100**

- **Positives:** Clean FastAPI router layout, Pydantic v2 validation on core schemas, SQLAlchemy 2.0 `Mapped` declarative models, clean `ValueError` handler, working `/docs` and `/api/v1/health`.
- **Weaknesses:**
  - Broken `alembic.ini` prevents migrations from running at all.
  - `@app.on_event("startup")` is deprecated in FastAPI (should use `lifespan`).
  - Missing routes: `PUT`/`PATCH`/`DELETE /providers/{id}`, `PUT`/`PATCH /datasets/{id}`, test-case CRUD, `GET /benchmarks/{id}/cases` (individual case inspection), `DELETE /benchmarks/{id}`, pricing CRUD, auth endpoints.
  - `POST /api/v1/providers` does not validate `provider_type` against supported providers (accepted `"nonexistent_provider"` with HTTP 200).
  - `POST /api/v1/datasets/{id}/upload` fails on CSV `metadata`, crashes 500 on duplicate `id`, does not validate `json.loads` line result is a `dict` (a JSONL line like `[1,2,3]` crashes with `AttributeError` -> 500).
  - Unused `ModelConfiguration`, `User`, `PricingRecord` tables; unused `structlog`, `pandas`, `celery`, `redis` packages; unused imports (`ModelConfiguration` in `routes/providers.py`).
  - `datetime.utcnow` is deprecated in Python 3.12+ (naive UTC timestamps stored without timezone info — project already has a Python 3.14 `.venv`!).
  - No `ruff`, `flake8`, or `mypy` configuration or tooling.

---

## 10. Frontend Assessment

**Score: 38 / 100**

- **Positives:** Clean modern styling (`styles.css`), crisp sidebar shell, responsive media query at `900px`, clear `DEMO DATA` banners, `tsc --noEmit` passes with `strict: true`, production Vite build succeeds cleanly.
- **Weaknesses (Button / Form / Chart / Navigation Audit):**

| Page / Element | Functional? | Issue |
|---|---|---|
| Sidebar navigation (`Overview`, `Models`, `Datasets`, `Run Benchmark`) | Partial | Works via `NavLink`; no link to Results history/leaderboard; `Overview` has no active link check issue, but `NavLink` `/` matches cleanly in v7 |
| **Overview** KPI cards & chart | Partial | Real data fetched; no loading spinner or error state if API is down |
| **Overview** Recent runs table | **Partial** | Rows are **not clickable** — cannot jump from Overview to `/live/:id` or `/results/:id` |
| **Models** Connected providers list | Partial | Renders; Validate button shares a single `validate.data` state across ALL rows and hides `validate.error`; no Edit or Delete button |
| **Models** Add provider form | Partial | Saves provider; no `mutation.error` display, no success toast, does not clear form after submit; `base_url` hidden for non-`openai-compatible` |
| **Datasets** Library list | Partial | Lists & deletes without confirmation; **no Preview** button, no Edit button |
| **Datasets** Create dataset form | Partial | Works; no error/success feedback |
| **Datasets** Upload form | **Broken (prod/errors)** | Bypasses `API_BASE` (`VITE_API_BASE_URL`); ignores non-2xx HTTP status; no error/success message; no file reset |
| **Run Benchmark** form | **Broken (core feature)** | Only 1 model selectable; Temperature input is uncontrolled (`defaultValue`); no `max_output_tokens`, `concurrency`, `evaluation_methods`, or provider-instance picker |
| **Live Benchmark** progress | **Partial** | Shows progress bar & counts; **no Cancel button**; cache-leak polling forever; `window.location.href` full reload; no error state |
| **Results Comparison** chart & table | **Partial** | Accuracy (%) & latency (ms) share one Y-axis; `null` accuracy plotted as `0`; React `key={m.model_id}` collision; no individual case results or analytics section |
| **Results** Export CSV / JSON | Partial | JSON works; CSV unescaped & vulnerable to formula injection |
| Code quality | Needs cleanup | All 6 pages crammed in one 213-line `App.tsx`; unused imports (`BarChart3`, `Settings`, `Dataset`); no error boundary; `<h1>` / accessibility labels lacking (`aria-label`, icon-only sidebar links at ≤900px lose labels!) |

---

## 11. Database Assessment

**Score: 36 / 100**

- **Schema quality:** Normalized 10-table schema (`users`, `providers`, `model_configurations`, `datasets`, `dataset_test_cases`, `benchmark_runs`, `benchmark_models`, `benchmark_results`, `evaluation_results`, `pricing_records`) with UUID string PKs, `UniqueConstraint("dataset_id", "external_id")`, and basic single-column FK indexes.
- **Actual DB state (`backend/llm_benchmarks.db`):** 159 KB, 10 tables, **NO `alembic_version` table** (created via `Base.metadata.create_all`), contains only 1 dataset (`Demo Reasoning Dataset`, 4 test cases), 0 providers, 0 runs, 0 users, 0 pricing records.
- **Critical flaws:**
  1. `alembic.ini` crashes on every command (`KeyError: 'formatter_generic'`).
  2. `001_initial.py` calls `Base.metadata.create_all()` dynamically instead of static `op.create_table()` DDL — future model edits will break fresh installs/rollbacks.
  3. Missing `ondelete` cascade rules on FKs (`benchmark_runs.dataset_id`, `benchmark_results.run_id`, `evaluation_results.benchmark_result_id`).
  4. SQLite `PRAGMA foreign_keys=ON` is never enabled (`DELETE /datasets/{id}` silently orphans `benchmark_runs`).
  5. `benchmark_models` lacks `provider_id` FK (stores only `provider_type` string).
  6. `benchmark_runs`, `datasets`, `providers` lack `owner_id` FK to `users`.
  7. Missing composite indexes (`(run_id, benchmark_model_id)`, `(created_at)`).
  8. `created_at`/`updated_at` use naive `datetime.utcnow` instead of timezone-aware UTC (`DateTime(timezone=True)`).
  9. `benchmark_results.error` stores raw exception text (vulnerable to secret leaks).

---

## 12. Provider Integration Assessment

| Provider | Real Code? | Live Tested? | Token Usage | Cost Calc | Retry / 429 | Timeout | Validation | Key Issues |
|---|---|---|---|---|---|---|---|---|
| **OpenAI** (`OpenAIProvider`) | Yes | **No** (mocked only) | `prompt_tokens` / `completion_tokens` | Hardcoded `$2.50/$10` | **None** | `httpx` timeout (60s) | `GET /models` | No retry/429, no pooling, assumes non-null `choices[0].message.content`, no `max_completion_tokens` support for reasoning models (`o1`/`o3`) |
| **Gemini** (`GeminiProvider`) | Yes | **No** (no key) | `promptTokenCount` / `candidatesTokenCount` | Hardcoded `$2.50/$10` | **None** | `httpx` timeout (60s) | `GET /models/test` (**broken!**) | **CRITICAL:** `?key=` leaks into DB/API error strings; hardcoded `"test"` fails validation; no handling for `SAFETY` blocks (missing `candidates`/`parts`) |
| **Anthropic** (`AnthropicProvider`) | Yes | **No** (mocked only) | `input_tokens` / `output_tokens` | Hardcoded `$2.50/$10` | **None** | `httpx` timeout (60s) | `POST /messages` with `"test"` (**broken & billable!**) | Hardcoded `"test"` fails validation and incurs billing if valid model; ignores `stop_reason` |
| **Groq** (`GroqProvider`) | Yes | **No** (no key) | `prompt_tokens` / `completion_tokens` | Hardcoded `$2.50/$10` | **None** | `httpx` timeout (60s) | `GET /models` | Inherits OpenAI-compatible; zero 429 retry (Groq has strict RPM/TPM limits!) |
| **OpenAI-compatible** | Yes | **No** (no endpoint) | `prompt_tokens` / `completion_tokens` | Hardcoded `$2.50/$10` | **None** | `httpx` timeout (60s) | `GET /models` | **SSRF:** unvalidated `base_url`; unused `headers = {}` class attr; requires non-empty `api_key` (blocks keyless local Ollama/vLLM!) |

**Cross-cutting provider defects:**
- `BaseProvider.estimate_cost()` always returns `0.0` and is dead code.
- `create_provider()` is only validated at call time, not when saving a provider.
- Heuristic word-split fallback (`len(text.split())`) is inaccurate for tokens and still fed into cost calculation without flagging cost as estimated/approximate in API responses.
- No retry logic (exponential backoff, jitter, `Retry-After`) or structured error classification (timeout vs. 429 rate-limit vs. auth vs. 5xx).
- No timeout/rate-limit breakdown counters in `/results` despite `docs/metrics.md` promising them.

---

## 13. Benchmark Accuracy Assessment

| Requirement | Status | Finding |
|---|---|---|
| Multiple models on same dataset | **Backend: Yes / UI: No** | API supports `models: [...]` (verified with 2 mocked models and 2 demo models); UI only supports 1 model |
| Identical inputs sent to each model | **Yes** | Every model iterates the same `cases` list with unmodified `case.input` |
| Consistent generation settings | **Backend: Yes / UI: Partial** | Same `temperature`, `max_output_tokens`, `timeout` sent to all adapters; UI Temperature field is broken (`defaultValue`) |
| Latency measured correctly | **Partial** | Uses monotonic `time.perf_counter()` around provider call (good), **however** includes DB lookup (`db.scalar`) and provider decryption/client creation overhead inside the timer (`started = time.perf_counter()` is at line 33 *before* `db.scalar` and `decrypt_secret`!) |
| Failed requests recorded | **Yes** | Saved with `success=False`, `error`, `latency_ms`, increments `failed_cases` |
| Token counts accurate | **Partial** | Accurate when provider returns usage; falls back to rough `len(split())` word count when absent (which significantly undercounts tokens) |
| Cost calculated correctly | **No** | Hardcoded `$2.50 / $10.00` per 1M tokens for all models; ignores `PricingRecord` |
| Concurrency works | **Partial** | Uses `asyncio.Semaphore(concurrency)` per model loop, but shares a single sync SQLAlchemy `Session` across concurrent coroutines |
| Cancellation stops execution | **No** | Completely broken (`ENG-001`) |
| Progress accurate | **Partial** | `completed_cases / total_cases * 100` works for non-empty runs; empty datasets stay at `0%` with `status="completed"` |
| Completed results retrievable | **Partial** | Aggregate summary works; no endpoint to retrieve individual test-case outputs or evaluations |
| Evaluation correctness | **Poor** | `json_validation` ignores expected schema/keys; `numeric_tolerance` picks last number (fails on units/context); `llm_judge` is stubbed; `exact_match` has no case/whitespace normalization option; `evaluation_methods` config ignored |

---

## 14. Statistical Analysis Assessment

**Score: 26 / 100**

| Metric / Method | Implemented? | Assessment |
|---|---|---|
| Mean & median latency | Yes | Correct via `np.mean` / `np.median` (when sample non-empty), but `/results` wrongly includes failed requests' latency |
| Standard deviation | **No** | Missing from `latency_summary` |
| P95 & P99 latency | Yes | `np.percentile(array, 95/99)` — technically valid, though misleading for tiny samples (e.g., `n=3` interpolates near max) without minimum-sample caveat |
| Confidence intervals | **Buggy** | `mean_ci` crashes into `NaN` on zero variance (`[10, 10, 10]`); `/analytics` applies Student's t-interval to binary accuracy, yielding **>100% upper bounds** (observed `1.2086`) |
| Bootstrap analysis | **No** | Missing |
| Paired comparisons | **Dead code** | `paired_latency_test` exists in `statistics.py`, never called by any route; emits SciPy `RuntimeWarning` when differences are all zero; slices `first[:pairs]` / `second[:pairs]` instead of aligning by `test_case_id`! |
| Statistical significance | **No** | McNemar's test (promised in `docs/metrics.md`) is not implemented; no multiple-comparison correction (Holm/Bonferroni) for >2 models |
| Effect size | **No** | Missing (e.g., Cohen's d / rank-biserial correlation / odds ratio / accuracy delta CI) |
| Sample size handling | **Weak** | No warnings for `n < 30` on normal/t approximations; no display of `sample_size` caveats in UI |

---

## 15. Testing Results

All commands were actually executed during this audit. No test results are assumed or invented.

| Check | Exact Command / Method | Result | Exit Code / Notes |
|---|---|---|---|
| Backend unit & API tests | `cd backend && ..\.venv311\Scripts\python.exe -m pytest -v` | **6 passed, 3 warnings** (59.38s) | Exit `0`. Warnings: Starlette `httpx2` deprecation, FastAPI `on_event` deprecation (×2). *Note: tests mutate default `backend/llm_benchmarks.db`.* |
| Python imports | `python -c "import app.main; import app.tasks.celery_app; import app.analytics.statistics"` | **IMPORTS_OK** | Exit `0` |
| Python dependency consistency | `.venv311\Scripts\python.exe -m pip check` | **No broken requirements found** | Exit `0` |
| Alembic current / upgrade / downgrade | Temp SQLite DB + `alembic upgrade head` / `current` / `downgrade base` | **FAIL** | Exit `1` — `KeyError: 'formatter_generic'` in `backend/alembic/env.py:10` |
| Alembic heads | `alembic heads` | `001_initial (head)` | Exit `0` |
| Linters / typecheckers / security scanners | Checked `ruff`, `flake8`, `mypy`, `bandit`, `pip-audit` in `.venv311` | **NOT INSTALLED** | None configured or installed |
| Frontend tests | `cd frontend && npm test` | **1 passed (1 file, 1 test)** (55.58s) | Exit `0` — only checks text `"Overview"` renders |
| Frontend TypeScript check | `cd frontend && npx tsc --noEmit` | **PASS** | Exit `0` |
| Frontend production build | `cd frontend && npm run build` | **PASS** (53.25s) | Exit `0`. Output: `index.js` **674.74 kB** (warning >500 kB chunk), `index.css` 3.69 kB |
| npm vulnerability audit (prod) | `cd frontend && npm audit --omit=dev` | **2 high vulnerabilities** | Exit `1` — `react-router` / `react-router-dom@7.6.0` |
| npm vulnerability audit (all) | `cd frontend && npm audit --json` | **6 vulnerabilities** (3 critical, 2 high, 1 moderate) | Exit `1` — `react-router`/`react-router-dom` (high), `vite` (critical), `vitest` (critical), `tinypool` (critical), `@vitest/mocker` (moderate) |
| Docker validation | `docker --version` | **UNAVAILABLE** | `docker` CLI not installed on audit machine; static inspection found `env_file: .env.example` and `npm run dev` in `frontend/Dockerfile` |
| Live backend smoke test | `uvicorn app.main:app --port 18000` (temp SQLite DB, `DEMO_MODE=true`) | **PASS** | `/api/v1/health` OK, `/docs` 200, 1 demo dataset, 5 provider model entries, 2-model demo run completed (8/8), `/results` & `/report` OK, CORS headers verified |
| E2E mocked-provider & edge-case suite | `scratch/e2e_audit.py` (temp SQLite DB, `DEMO_MODE=false` + mocked `httpx`) | **18 PASS, 6 FAIL, 2 WARN, 7 INFO** | Confirmed failures: CSV metadata 422, dup `external_id` 500, cancellation ignored, `/analytics` 200 on missing ID, `json_validation` ignores expected, `numeric_tolerance` trailing number, `mean_ci` NaN on zero variance |
| Real API integration test | N/A | **NOT RUN** | No provider API keys configured in environment; deliberately skipped to avoid costs/secrets |

---

## 16. Deployment Readiness

| Target Environment | Ready? | Verdict & Blockers |
|---|---|---|
| **Local development** | **Partial (Yes with caveats)** | Runs via `uvicorn` + `npm run dev` in demo mode; note stray `.venv` (3.14) vs `.venv311` (3.11) confusion and broken `alembic`. |
| **Portfolio demonstration** | **Partial (Needs P0/P1 fixes)** | Visually clean in demo mode, **but** reviewers testing Run Benchmark will immediately notice single-model-only UI, broken Temperature, missing Cancel button, and no per-case inspection. |
| **Public demo deployment** | **NO** | Zero auth, no rate limits, vulnerable `react-router-dom`, `docker-compose.yml` uses `.env.example`, frontend Dockerfile runs dev server, cross-origin upload broken. |
| **Real API usage** | **NO** | Gemini key leak (`SEC-001`), broken validate (`AI-001`), broken cancellation (`ENG-001`), no retries/429 backoff, hardcoded pricing (`AI-002`), ambiguous provider lookup (`AI-003`). |
| **Production users** | **NO** | Missing auth, broken Alembic migrations, no Celery/Redis worker execution, no backups/monitoring/logging, no DB recovery on crash. |
| **Multi-user SaaS operation** | **NO** | No user accounts, RBAC, tenant isolation, billing/quota limits, encryption key management/rotation, or audit trails. |

---

## 17. Competitive Feature Gap Analysis

Benchmarking against platforms like Promptfoo, Braintrust, LangSmith, Weights & Biases Weave, and Arize Phoenix:

| Capability | Current Status | Practical Value | Priority |
|---|---|---|---|
| **Side-by-side output comparison** | Missing (no case API/UI) | Essential for understanding *why* Model A beat Model B beyond aggregate scores | **P1** |
| **Cost-per-correct-answer analysis** | Missing (hardcoded cost) | Highest-signal decision metric for engineering teams choosing models | **P1** |
| **Accurate pricing catalog (source + date)** | Table only, unused | Without accurate pricing, cost benchmarking is meaningless | **P1** |
| **LLM-as-a-judge (with rubric & prompt-injection defense)** | Stub only | Unlocks open-ended quality evals (summarization, reasoning, tone) | **P2** |
| **Reproducible benchmark config snapshot & export** | Partial | Needed to re-run identical experiments after model updates | **P2** |
| **Model leaderboard (cross-run)** | Missing | High portfolio & user value for summarizing best model per category/cost | **P2** |
| **Experiment / historical performance tracking** | Missing | Detects regressions across dates, prompt versions, and model snapshots | **P2** |
| **Prompt version management & regression testing** | Missing | Core workflow for teams iterating on system prompts | **P2** |
| **Dataset versioning** | Missing | Prevents silently invalidating historical comparisons when datasets change | **P2** |
| **User authentication & API access (tokens)** | Missing | Required for any public or shared deployment / CI integration | **P2** (P0 if public) |
| **Custom evaluation metrics (regex/script/rubric)** | Missing | Lets teams encode domain-specific assertions safely | **P3** |
| **Human evaluation & blind A/B grading** | Missing | Gold standard when automated metrics & LLM judges disagree | **P3** |
| **Scheduled benchmarks & model drift monitoring** | Missing | Detects silent upstream provider regressions (latency/quality drift) | **P3** |
| **Webhooks / CI/CD PR gate** | Missing | Enables automated eval gates in GitHub Actions | **P3** |
| **Team collaboration / RBAC** | Missing | Valuable once multiple engineers share datasets & runs; premature before auth exists | **P4** |
| **Multi-tenant SaaS billing/isolation** | Missing | Only needed if commercializing as hosted SaaS | **P4** |

---

## 18. Recommended Improvements

1. **Fix critical security bugs immediately** — Gemini header auth + secret-scrubbing error sanitizer, `base_url` SSRF validation, `SECRET_KEY` startup guard + HKDF, upgrade `react-router-dom`/`vite`/`vitest`.
2. **Fix core reliability bugs** — Alembic `alembic.ini` + explicit DDL migrations, benchmark cancellation check, fresh DB session per background job, all-failed status handling, CSV metadata & duplicate ID handling, SQLite FK pragma.
3. **Make comparisons real end-to-end** — Multi-model selector + controlled config inputs in `RunPage`, `provider_id` linking, Cancel button & fixed polling in `LivePage`, dual-axis/separate charts + per-case inspection endpoint/UI, `PricingRecord` CRUD & lookup, fixed `json_validation`/`numeric_tolerance`.
4. **Harden provider adapters** — Free model-list validation, shared `httpx.AsyncClient` pool, retry with exponential backoff + `Retry-After`, structured error taxonomy (timeout/429/auth/5xx), TTFT streaming option.
5. **Fix statistics & add true paired inference** — Guard zero-variance `mean_ci`, switch binary accuracy CI to Wilson score, align paired tests by `test_case_id`, expose Wilcoxon + McNemar + effect sizes + bootstrap CIs with small-sample caveats.
6. **Build a real test & quality suite** — Isolated pytest fixture DB, mocked provider/retry/cancel/upload/stats tests, frontend component/workflow tests (Vitest + MSW), `ruff` + `mypy` + GitHub Actions CI.
7. **Prepare production infrastructure** — Implement Celery tasks over Redis, production Nginx multi-stage `frontend/Dockerfile`, `.env` in `docker-compose.yml`, structured JSON logging (`structlog`), auth & user isolation.

---

## 19. Prioritized Development Roadmap

See [IMPROVEMENT_ROADMAP.md](file:///c:/Users/hanum/OneDrive/Desktop/llm-benchmarking-platform/docs/IMPROVEMENT_ROADMAP.md) for the complete phased roadmap organized into **P0, P1, P2, P3, and P4** with dependencies, effort estimates, expected outcomes, and acceptance criteria.

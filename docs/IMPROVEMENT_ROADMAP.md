# LLM Benchmarking Platform — Prioritized Improvement Roadmap

This roadmap accompanies [PROJECT_AUDIT_REPORT.md](file:///c:/Users/hanum/OneDrive/Desktop/llm-benchmarking-platform/docs/PROJECT_AUDIT_REPORT.md) and orders work strictly by engineering risk, functional correctness, and user value.

---

## P0 — Critical Bugs & Security Issues (Fix Immediately)

### P0.1 — Move Gemini API key to header & sanitize all persisted/returned errors
- **Type:** Security fix (`SEC-001`)
- **Reason:** `?key=<API_KEY>` in `GeminiProvider` URLs leaks verbatim into `benchmark_results.error` and `POST /api/v1/providers/validate` on any 4xx/5xx error (proven via mocked 404).
- **Dependencies:** None.
- **Expected outcome:** No secret key material ever appears in URLs, DB rows, API responses, or logs.
- **Estimated effort:** 0.5 day
- **Acceptance criteria:**
  - `GeminiProvider` uses `x-goog-api-key` header on all requests.
  - Shared `sanitize_error(exc)` strips query parameters and known secret patterns before saving `result.error` or returning validation errors.
  - Unit test simulates HTTP 404/401/429 and asserts the fake API key string does not appear in response JSON or DB.

### P0.2 — Fix Alembic logging config & replace `create_all` migration with explicit DDL
- **Type:** Critical bug fix (`DB-001`)
- **Reason:** `alembic upgrade head`, `current`, and `downgrade` all crash with `KeyError: 'formatter_generic'`.
- **Dependencies:** None.
- **Expected outcome:** Clean reproducible schema creation, inspection, and rollback on both SQLite and PostgreSQL.
- **Estimated effort:** 0.5 day
- **Acceptance criteria:**
  - `alembic upgrade head`, `alembic current`, and `alembic downgrade base` exit `0` on a fresh temp SQLite DB and on PostgreSQL.
  - `001_initial.py` uses explicit `op.create_table` / `op.drop_table` matching all models.
  - Enable `PRAGMA foreign_keys=ON` and `WAL` mode for SQLite (`DATA-003`).

### P0.3 — Fix benchmark cancellation & all-failed terminal status
- **Type:** Critical bug fix (`ENG-001`, `ENG-002`)
- **Reason:** Cancelled runs keep executing and get overwritten to `"completed"`; 100%-failed runs also report `"completed"`.
- **Dependencies:** None.
- **Expected outcome:** Cancellation halts pending provider calls promptly and preserves `"cancelled"` status; total failure reports `"failed"`.
- **Estimated effort:** 1 day
- **Acceptance criteria:**
  - `execute_benchmark` checks cancellation before dispatching each case and before setting final status.
  - Cancelling mid-run stops remaining queued cases and ends with `status="cancelled"`.
  - Runs where `failed_cases == total_cases > 0` end with `status="failed"`; partial failures end with `"completed_with_errors"` (or documented partial flag).
  - Automated test verifies both behaviors.

### P0.4 — Add SSRF protection on `base_url` & enforce non-default `SECRET_KEY`
- **Type:** Security fix (`SEC-003`, `SEC-004`)
- **Reason:** `openai-compatible` accepts `http://169.254.169.254/...`; default `SECRET_KEY` has no non-dev guard; bare SHA-256 key derivation.
- **Dependencies:** None.
- **Expected outcome:** Arbitrary internal/metadata network probing is blocked; weak secrets cannot boot in production.
- **Estimated effort:** 1 day
- **Acceptance criteria:**
  - `validate_base_url()` rejects non-HTTP(S) schemes and loopback/private/link-local/metadata IP ranges unless explicitly allowed in dev (`ALLOW_PRIVATE_PROVIDER_URLS=true`).
  - `httpx` calls disable redirects (`follow_redirects=False`).
  - App refuses startup if `APP_ENV != "development"` and `SECRET_KEY` is missing, default, or `<32` chars; derives Fernet key via HKDF.

### P0.5 — Upgrade vulnerable npm dependencies
- **Type:** Security fix (`SEC-005`)
- **Reason:** `npm audit` flags 2 high advisories in prod `react-router-dom@7.6.0` and 3 critical + 1 moderate in dev dependencies (`vite`, `vitest`, `tinypool`, `@vitest/mocker`).
- **Dependencies:** None.
- **Expected outcome:** Zero known high/critical production advisories and clean dev toolchain.
- **Estimated effort:** 0.5 day
- **Acceptance criteria:**
  - `npm audit --omit=dev` exits `0` with 0 high/critical vulnerabilities.
  - `npm test` and `npm run build` pass.

### P0.6 — Fix provider validation (`model_id="test"`) & add resource/upload limits
- **Type:** Critical bug & security fix (`AI-001`, `SEC-006`)
- **Reason:** Validation fails on valid Gemini/Anthropic keys and triggers billable Anthropic calls; unbounded `models` list/rows allow resource & cost exhaustion.
- **Dependencies:** P0.1.
- **Expected outcome:** Free, accurate connection validation for all 5 provider types; bounded benchmark runs.
- **Estimated effort:** 0.5–1 day
- **Acceptance criteria:**
  - Gemini validates via `GET /v1beta/models`; Anthropic validates via `GET /v1/models` (or minimal documented check if endpoint unsupported).
  - `BenchmarkCreate.models` has `max_length=10`; `MAX_CASES_PER_RUN` and `MAX_UPLOAD_ROWS` enforced with HTTP 422/413.
  - `POST /api/v1/providers` validates `provider_type` against supported list and trims `api_key`.

### P0.7 — Fix dataset upload bugs (CSV `metadata`, duplicate IDs, non-dict JSONL)
- **Type:** Bug fix (`DATA-001`, `DATA-002`)
- **Reason:** CSV upload with `metadata` fails with 422; duplicate `external_id` crashes with 500.
- **Dependencies:** None.
- **Expected outcome:** All documented CSV/JSONL formats import cleanly with actionable 422/409 errors.
- **Estimated effort:** 0.5 day
- **Acceptance criteria:**
  - CSV JSON string `metadata` parses into a dict (empty string → `{}`; invalid JSON → 422).
  - Duplicate IDs (in-file or existing in DB) return 409/422 listing conflicting IDs.
  - Non-object JSONL rows (e.g. `[1,2]`) return 422 instead of 500.

### P0.8 — Initialize Git repository & clean stray artifacts
- **Type:** Operational hygiene (`SEC-012`)
- **Reason:** No `.git` history exists; stray `backend/llm_benchmarks.db`, empty root `package-lock.json`, and dual `.venv`/`.venv311` create confusion.
- **Dependencies:** None.
- **Expected outcome:** Reproducible single source of truth with version control.
- **Estimated effort:** 0.25 day
- **Acceptance criteria:**
  - `git init` with updated `.gitignore` (add `.venv311/`, `*.tsbuildinfo`).
  - Remove stray root `package-lock.json` and commit only clean source files (never `*.db` or `.env`).

---

## P1 — Core Functionality Required for a Reliable Benchmark Platform

### P1.1 — Multi-model Run Benchmark UI & controlled config parameters
- **Type:** Core feature fix (`FE-001`, `FE-002`)
- **Reason:** Users currently cannot select >1 model or change temperature in the UI.
- **Dependencies:** P1.4 (`provider_id` linking recommended).
- **Expected outcome:** True side-by-side multi-model benchmarking from the UI with accurate recorded settings.
- **Estimated effort:** 1.5 days
- **Acceptance criteria:**
  - Users can add/remove 1–10 model rows picking configured provider instance + model ID.
  - Controlled inputs for `temperature`, `max_output_tokens`, `concurrency`, `repeat_runs`, and `timeout`.
  - Submitted payload matches UI state 1:1 (verified in Vitest).

### P1.2 — Explicit `provider_id` linking & Provider edit/delete CRUD
- **Type:** Core feature fix (`AI-003`)
- **Reason:** Multiple providers with same `provider_type` silently collide; providers cannot be updated or removed.
- **Dependencies:** P0.2 (new migration).
- **Expected outcome:** Unambiguous provider selection and full lifecycle management.
- **Estimated effort:** 1 day
- **Acceptance criteria:**
  - `BenchmarkModel` references `provider_id` FK (with nullable fallback for old runs).
  - `PATCH /api/v1/providers/{id}` and `DELETE /api/v1/providers/{id}` endpoints and UI controls work with per-row validation status and errors.
  - Keyless `openai-compatible` endpoints (e.g., local Ollama/vLLM) supported when explicitly allowed.

### P1.3 — Fix Live Benchmark polling, Cancel button & SPA navigation
- **Type:** Core bug fix (`FE-004`)
- **Reason:** Polling leaks cache entries forever, cannot cancel from UI, uses `window.location.href`.
- **Dependencies:** P0.3.
- **Expected outcome:** Clean live monitoring that stops on terminal state and supports one-click cancellation.
- **Estimated effort:** 0.5 day
- **Acceptance criteria:**
  - Stable `queryKey: ["run", id]` with `refetchInterval` returning `false` on `completed`/`cancelled`/`failed`/`completed_with_errors`.
  - Cancel button triggers `POST /api/v1/benchmarks/{id}/cancel` and refreshes state.
  - Uses React Router `navigate()` for Results link.

### P1.4 — Fix Results charts, Dataset upload client, and Overview navigation
- **Type:** Core UX/bug fixes (`FE-003`, `FE-005`, `SEC-007`)
- **Reason:** Accuracy (%) and latency (ms) share one axis; `null` accuracy plots as `0`; dataset upload bypasses `API_BASE`; CSV export vulnerable to formula injection.
- **Dependencies:** None.
- **Expected outcome:** Honest, readable charts, cross-origin-safe uploads, safe RFC 4180 CSV exports, clickable run rows.
- **Estimated effort:** 1.5 days
- **Acceptance criteria:**
  - Separate charts (or dual properly labeled axes) for Accuracy % and Latency ms; `null` shown as `"N/A"`.
  - Rows keyed by `benchmark_model_id`; Overview rows link to `/live/:id` or `/results/:id`.
  - `api.uploadDataset()` uses `API_BASE`, checks `response.ok`, and displays errors/success.
  - CSV exporter quotes values and neutralizes leading `=`, `+`, `-`, `@`, `\t`, `\r`.

### P1.5 — Background session safety, Celery/Redis execution, and N+1 query fixes
- **Type:** Reliability & performance (`ENG-003`, `PERF-001`, `PERF-003`)
- **Reason:** Passing request DB session into `BackgroundTasks` and sharing one sync session across coroutines is unsafe; Celery/Redis sit unused.
- **Dependencies:** P0.2, P0.3.
- **Expected outcome:** Isolated, crash-resilient background execution and fast result queries.
- **Estimated effort:** 2–3 days
- **Acceptance criteria:**
  - Background task opens its own `SessionLocal()` (or runs inside Celery task with Redis broker, with in-process threadpool fallback for SQLite dev mode).
  - Startup marks stale `running` runs as `failed` after unexpected crash.
  - `benchmark_results`, `benchmark_analytics`, and `dataset_response` avoid N+1 queries via JOIN/GROUP BY.

### P1.6 — Pricing catalog CRUD & accurate cost calculation (incl. cost-per-correct-answer)
- **Type:** Core accuracy fix (`AI-002`)
- **Reason:** Hardcoded `$2.50 / $10.00` per 1M tokens misreports every model's cost.
- **Dependencies:** P0.2.
- **Expected outcome:** Traceable cost estimates with source & effective date, plus cost-per-correct-answer metric.
- **Estimated effort:** 1.5 days
- **Acceptance criteria:**
  - `GET/POST/PATCH /api/v1/pricing` routes + UI tab or section; seeded defaults with explicit `source` and `effective_date`.
  - `engine.py` uses `PricingRecord` lookup (or marks `cost_known=false`, `estimated_cost=null` when unpriced — never fakes `$2.50/$10`).
  - `/results` distinguishes reported vs. estimated token usage and reports `cost_per_correct_answer`.

### P1.7 — Fix evaluators (`json_validation`, `numeric_tolerance`, `exact_match`)
- **Type:** Core accuracy fix (`EVAL-001`, `EVAL-002`)
- **Reason:** `json_validation` ignores expected keys/values; `numeric_tolerance` picks wrong number and breaks at `0`.
- **Dependencies:** None.
- **Expected outcome:** Trustworthy automated evaluation results with transparent explanations.
- **Estimated effort:** 1 day
- **Acceptance criteria:**
  - `json_validation` supports valid-JSON check, required-keys check, deep equality, and JSON Schema (via `metadata`).
  - `numeric_tolerance` extracts target number cleanly, supports absolute + relative tolerance, handles commas/units/zero.
  - `exact_match` supports optional case-insensitive/whitespace-normalized mode.
  - `engine.py` records `started` timer *after* DB/crypto setup for pure API latency measurement.

### P1.8 — Fix statistical engine & expose per-model + paired comparisons
- **Type:** Correctness fix (`STAT-001`, `STAT-002`, `STAT-003`, `ENG-004`)
- **Reason:** `NaN` on zero variance, binary accuracy CI >100%, missing 404 on `/analytics`, inconsistent latency filtering, dead paired test.
- **Dependencies:** None.
- **Expected outcome:** Mathematically sound analytics with clear small-sample warnings.
- **Estimated effort:** 1.5 days
- **Acceptance criteria:**
  - `GET /api/v1/benchmarks/{id}/analytics` returns 404 for missing run.
  - Zero-variance `mean_ci` returns `[mean, mean]`.
  - Accuracy CI uses Wilson score interval bounded to `[0, 1]`.
  - Latency excludes failed requests consistently across `/results` and `/analytics` (failure latency reported separately).
  - Returns per-model summaries, standard deviation, and aligned-by-`test_case_id` paired comparisons (Wilcoxon for latency, McNemar for binary accuracy) with `n < 30` caveats.

### P1.9 — Per-test-case results API & side-by-side inspection UI
- **Type:** Core feature gap
- **Reason:** Users cannot inspect model outputs or debug why a test case passed or failed.
- **Dependencies:** P1.1.
- **Expected outcome:** Full drill-down into prompt, expected output, each model's raw output, evaluation explanation, latency, tokens, and error.
- **Estimated effort:** 1.5 days
- **Acceptance criteria:**
  - Paginated `GET /api/v1/benchmarks/{id}/cases` returning aligned rows per test case across models.
  - Results page renders a filterable side-by-side comparison table (all / failed / disagreements / category).

### P1.10 — Provider reliability: connection pooling, retry/backoff, 429 handling
- **Type:** AI integration hardening (`PERF-002`)
- **Reason:** New `AsyncClient` per request wastes TLS handshakes; zero retries cause transient 429/503 errors to fail benchmarks unfairly.
- **Dependencies:** P0.1.
- **Expected outcome:** Reliable high-throughput benchmarks with separate retry/timeout/rate-limit counts.
- **Estimated effort:** 1 day
- **Acceptance criteria:**
  - Shared `httpx.AsyncClient` with `Limits` reused per run (or lifespan).
  - Bounded exponential backoff + jitter honoring `Retry-After` on 429/502/503/504 (configurable `max_retries`).
  - `/results` reports counts for `timeout_errors`, `rate_limit_errors`, and `other_errors`.

### P1.11 — Real automated test suite & CI pipeline
- **Type:** Quality foundation
- **Reason:** Current 6 backend + 1 frontend tests miss almost all critical logic and mutate `llm_benchmarks.db`.
- **Dependencies:** P0.* fixes.
- **Expected outcome:** Regression protection across backend, frontend, and migrations.
- **Estimated effort:** 2 days
- **Acceptance criteria:**
  - Pytest uses isolated temp SQLite fixture (never touches repo DB).
  - Tests cover: all 5 mocked provider adapters (incl. 429 retry & error sanitization), benchmark engine (2 models, partial/total failure, cancellation), dataset CSV/JSONL upload edge cases, all evaluators, all statistics edge cases, Alembic upgrade/downgrade.
  - Frontend Vitest covers Run multi-model form, Live polling/cancel, Results chart/CSV escape, Dataset upload error handling.
  - GitHub Actions runs `pytest`, `ruff`, `mypy`, `npm test`, `npm run build`, and `npm audit --omit=dev`.

---

## P2 — Important Improvements for a Strong Portfolio / Public Demo

### P2.1 — Authentication, authorization & workspace isolation
- **Type:** Security & deployment gate (`SEC-002`)
- **Reason:** Mandatory before exposing any public demo or real shared deployment.
- **Dependencies:** P0.2, P0.4.
- **Expected outcome:** Safe multi-user operation with isolated provider keys, datasets, and runs.
- **Estimated effort:** 3–4 days
- **Acceptance criteria:**
  - Email/password auth (Argon2) + JWT/HttpOnly cookie sessions, `owner_id` FKs on providers/datasets/runs, 401/403 enforcement, scoped CORS (`SEC-009`), and rate limiting.

### P2.2 — Production Docker setup & observability
- **Type:** Deployment hardening (`SEC-008`)
- **Reason:** Compose currently reads `.env.example`; frontend Dockerfile runs Vite dev server; zero structured logging.
- **Dependencies:** P1.5, P2.1 (for public deploy).
- **Expected outcome:** Production-grade container deployment with traceable logs.
- **Estimated effort:** 1.5 days
- **Acceptance criteria:**
  - Multi-stage `frontend/Dockerfile` serving static assets via Nginx (with `/api` reverse proxy).
  - `docker-compose.yml` uses `.env` and runs `alembic upgrade head` on startup/init.
  - `structlog` JSON logging with request IDs and secret redaction.
  - Code-split Vite bundle (`manualChunks` for `recharts`, `React.lazy`) so main chunk <500 kB (`PERF-008`).

### P2.3 — LLM-as-a-judge evaluation pipeline (with prompt-injection defenses)
- **Type:** Differentiating core feature (`SEC-010`)
- **Reason:** Open-ended tasks cannot rely solely on exact/keyword matching.
- **Dependencies:** P1.2, P1.10.
- **Expected outcome:** Rubric-based advisory scoring with explicit bias/injection disclaimers.
- **Estimated effort:** 2–3 days
- **Acceptance criteria:**
  - Orchestrates `judge_model` with structured JSON output schema, XML/delimiter isolation of untrusted output, configurable rubric, and judge cost tracking.
  - Clearly labels scores as judge-assisted/advisory in UI and exports.

### P2.4 — Dataset preview, editing, pagination & versioning
- **Type:** UX & reproducibility (`PERF-004`, `PERF-005`)
- **Reason:** Subtitle promises preview/editing; comparisons break when datasets are silently mutated.
- **Dependencies:** P0.7.
- **Expected outcome:** Complete dataset workbench with streaming uploads and immutable snapshots per run.
- **Estimated effort:** 2 days
- **Acceptance criteria:**
  - Paginated dataset list + preview/edit/add/delete test cases in UI.
  - Streaming CSV/JSONL upload parsing with batched DB inserts.
  - Run stores dataset version/hash so historical runs stay reproducible.

### P2.5 — Cross-run Leaderboard & historical trend tracking
- **Type:** Analytics & portfolio polish
- **Reason:** High-impact view showing accuracy vs. cost vs. latency Pareto frontier across runs.
- **Dependencies:** P1.6, P1.8.
- **Expected outcome:** Executive-ready comparison dashboard for portfolio demos.
- **Estimated effort:** 2 days
- **Acceptance criteria:**
  - Leaderboard page aggregating runs by model, category, accuracy, p95 latency, and cost-per-correct-answer.
  - Historical trend chart + reproducible JSON config re-run button.

### P2.6 — Prompt version management & regression testing
- **Type:** Practical engineering workflow
- **Reason:** Engineers compare prompt templates just as often as models.
- **Dependencies:** P2.4.
- **Expected outcome:** Versioned system/user prompt templates linked to runs with diff vs. baseline.
- **Estimated effort:** 2–3 days
- **Acceptance criteria:**
  - Prompt template CRUD with immutable versions and baseline regression comparison view.

### P2.7 — Consistency metrics & bootstrap/effect-size analytics
- **Type:** Statistical depth
- **Reason:** `repeat_runs > 1` currently collects repeated samples without measuring output stability/agreement.
- **Dependencies:** P1.8.
- **Expected outcome:** Real stability analysis (pass@k, pass^k, exact agreement, bootstrap CIs, effect sizes).
- **Estimated effort:** 1.5 days
- **Acceptance criteria:**
  - Reports consistency metrics across repeated runs and bootstrap CIs + effect sizes in `/analytics` and UI.

---

## P3 — Advanced Features That Differentiate the Project

| Item | Reason | Dependencies | Expected Outcome | Effort | Acceptance Criteria |
|---|---|---|---|---|---|
| **P3.1 — Streaming & TTFT (Time-To-First-Token)** | UX-perceived latency differs drastically from total completion latency | P1.10 | Measure TTFT & tokens/sec across all providers | 2 days | Optional streaming mode records `ttft_ms` and `tokens_per_sec` in results/charts |
| **P3.2 — Custom evaluation metrics & rubric builder** | Domain teams need bespoke regex/JSONPath/custom scoring rules | P2.3 | Sandboxed custom evaluators selectable per case/run | 2–3 days | Declarative JSONPath/regex/rubric rules (no unsafe `eval()`) with preview tester |
| **P3.3 — Human evaluation & blind A/B grading** | Essential tie-breaker when automated metrics & LLM judges conflict | P2.1, P1.9 | Anonymized side-by-side voting UI with inter-rater agreement | 3 days | Blind Mode hides model names, records votes, computes win-rate / Elo |
| **P3.4 — Scheduled benchmarks & model drift monitoring** | Detects silent provider quality/latency regressions over time | P1.5, P2.5 | Cron-scheduled runs with drift alerts | 2–3 days | Celery Beat schedule triggers baseline dataset runs and flags metric drops |
| **P3.5 — Webhooks & CI/CD PR eval gates** | Integrates benchmarking directly into release pipelines | P2.1 | Automated pass/fail thresholds on PRs | 2 days | API keys, webhook signing (HMAC), and threshold assertions returning exit status |
| **P3.6 — PDF / shareable HTML executive reports** | Mentioned as disabled in `README.md` | P1.8, P2.5 | One-click shareable evaluation report | 1–2 days | Generates clean printable HTML/PDF report including methodology & caveats |

---

## P4 — Optional Future Enhancements (Only If Commercializing)

| Item | Reason | Dependencies | Expected Outcome | Effort | Acceptance Criteria |
|---|---|---|---|---|---|
| **P4.1 — Team collaboration & RBAC** | Useful once multiple teams share workspaces | P2.1 | Org/team roles (admin, editor, viewer) with audit log | 3–5 days | Role-enforced access control and activity audit feed |
| **P4.2 — Multi-tenant SaaS billing & usage quotas** | Required only for hosted paid SaaS | P4.1 | Stripe metering, per-tenant concurrency & spend caps | 5+ days | Hard spend caps and subscription enforcement |
| **P4.3 — Automated backups, OpenTelemetry & Prometheus metrics** | Production SLA operations | P2.2 | Full SRE observability and point-in-time recovery | 2–3 days | `/metrics`, tracing export, documented backup/restore runbook tested end-to-end |
| **P4.4 — Provider SDK / Batch API integration** | Cuts cost by ~50% for huge offline evals (OpenAI/Anthropic Batch APIs) | P1.5 | Async batch job submission & polling adapter mode | 3–4 days | Opt-in batch mode for supported providers |

---

## Recommended Execution Order (First 2 Weeks)

1. **Days 1–2 (P0):** `P0.8` (Git init + cleanup) → `P0.1` (Gemini key leak + sanitizer) → `P0.2` (Alembic + SQLite FK) → `P0.3` (Cancellation + failed status) → `P0.4` (SSRF + `SECRET_KEY`).
2. **Days 3–4 (P0 finish):** `P0.5` (npm upgrades) → `P0.6` (Provider validate + limits) → `P0.7` (CSV/JSONL upload fixes).
3. **Days 5–8 (P1 core):** `P1.2` (`provider_id` + CRUD) → `P1.1` (Multi-model Run UI) → `P1.3` (Live polling + Cancel) → `P1.4` (Results charts + Upload client + safe CSV) → `P1.7` (Evaluators) → `P1.8` (Statistics).
4. **Days 9–14 (P1 completion):** `P1.6` (Pricing CRUD) → `P1.9` (Per-case inspection) → `P1.10` (Pooling + retry/429) → `P1.5` (Celery/session safety + N+1 fixes) → `P1.11` (Isolated test suite + CI).

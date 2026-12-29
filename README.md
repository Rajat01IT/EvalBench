<div align="center">

# EvalBench — LLM Benchmarking Platform

**A secure, full-stack platform for reproducible multi-provider LLM evaluation across accuracy, latency, token usage, cost, reliability, and statistical significance.**

[![CI](https://github.com/Rajat01IT/EvalBench/actions/workflows/ci.yml/badge.svg)](https://github.com/Rajat01IT/EvalBench/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

[Features](#key-features) · [Screenshots](#screenshots) · [Architecture](#architecture) · [Quick Start](#local-development) · [API Docs](#api-documentation) · [Security](#security-features) · [Limitations](#current-limitations)

</div>

---

## Project Overview

Teams choosing between **OpenAI**, **Google Gemini**, **Anthropic Claude**, **Groq**, and self-hosted **OpenAI-compatible** models often rely on ad-hoc scripts, inconsistent prompts, or unverified cost estimates.

**EvalBench** replaces that workflow with a structured, auditable SaaS-style platform:

- Run identical versioned datasets and generation parameters across **1–10 models** in a single benchmark.
- Measure **deterministic accuracy**, **latency percentiles (P50/P95/P99)**, **streaming TTFT & post-TTFT throughput**, **reported vs. estimated tokens**, **sourced costs**, **retry/timeout/429 reliability**, and **repeated-run consistency**.
- Apply real statistical inference (**Wilson score CIs**, **bootstrap CIs**, **aligned paired Wilcoxon signed-rank + Cohen's d**, and **exact McNemar's test**) with explicit small-sample warnings.
- Inspect every model's raw output side-by-side per test case and export **formula-injection-safe CSV/JSON** reports.

---

## Demo Data vs. Real Data

EvalBench strictly separates synthetic demonstrations from real provider evaluations:

| Mode | Trigger | Network Calls | Labeling | Cost & Metrics |
|---|---|---|---|---|
| **Demo Mode** | `is_demo: true` (default toggle in UI) | **None** (zero external API spend) | Persistent `DEMO DATA` banners in API responses, dashboard, charts, leaderboard, and exports | Synthetic outputs, clearly marked estimated tokens, and synthetic `ttft_ms` (`12.0 ms`) when streaming is enabled |
| **Real Mode** | `is_demo: false` with configured provider key | Live HTTPS calls to selected providers | Labeled `REAL` | Actual provider responses, reported token usage (when provided), sourced pricing (or `"Pricing unavailable"` if unpriced) |

> **All screenshots below were captured from a live local instance running in `DEMO DATA` mode.** They demonstrate real UI rendering, backend persistence, database aggregation, Recharts visualizations, and statistical computations—not live third-party model quality scores.

---

## Screenshots

### Main Dashboard
Portfolio KPIs, benchmark activity chart, explicit `DEMO DATA` banner, and clickable recent run history.

![EvalBench Main Dashboard](docs/screenshots/dashboard.png)

### Benchmark Configuration
Multi-model selector (1–10 models), controlled generation parameters (`temperature`, `max_output_tokens`, `concurrency`, `repeat_runs`, `max_retries`), prompt templates, regression baselines, streaming toggle, and additional evaluators.

![EvalBench Benchmark Configuration](docs/screenshots/new-benchmark.png)

### Model Comparison Results & Side-by-Side Inspection
Separate Accuracy (%) and Latency (ms) charts, Wilson 95% CIs, cost-per-correct-answer, paired Wilcoxon & McNemar tests, and filterable per-test-case raw output inspection with CSV/JSON exports.

![EvalBench Model Comparison Results](docs/screenshots/results.png)

### Analytics & Historical Leaderboard
Cross-run accuracy-vs-latency Pareto scatter plot, cost-per-request comparison chart, demo-run filter toggle, and historical model leaderboard.

![EvalBench Analytics and Leaderboard](docs/screenshots/analytics.png)

### Dataset Management & Preview
CSV (including JSON `metadata`), JSON, and JSONL uploads with validation, auto-versioning, SHA-256 content hashes, inline editing, delete confirmation, and interactive test-case preview.

![EvalBench Dataset Management](docs/screenshots/datasets.png)

---

## Key Features

- **Multi-Provider Adapters:** OpenAI, Google Gemini, Anthropic Claude, Groq, and custom OpenAI-compatible endpoints behind a unified `BaseProvider` interface with connection pooling, free non-billable `/models` validation, reasoning-model `max_completion_tokens` handling, and optional SSE streaming (`ttft_ms`, post-TTFT `tokens_per_sec`).
- **Resilient Benchmark Engine:** Cooperative cancellation (interrupts HTTP 429/5xx retry backoff cleanly), accurate terminal states (`completed`, `completed_with_errors`, `failed`, `cancelled`), independent per-model failure isolation, isolated `SessionLocal()` DB sessions with `asyncio.Lock` write serialization, exponential backoff retries honoring `Retry-After`, startup crash recovery, and Celery + Redis worker task support.
- **Reliable Dataset Workbench:** Upload `.csv`, `.json`, or `.jsonl` datasets with UTF-8 validation, duplicate `external_id` detection (`409`), malformed CSV row rejection (`422`), blank trailing row handling, row/size caps, versioning, SHA-256 content hashes, inline metadata/case editing, and delete protection (`409` if referenced by runs unless `?force=true`).
- **Evaluation Engine:** `exact_match` (whitespace normalized, Unicode-aware, configurable case sensitivity), `contains`, `keyword_match`, `numeric_tolerance` (answer phrases, unit matching, leading `+`, commas, zero tolerance), `json_validation` (keys/subset/exact/schema + code-fence stripping), opt-in safe AST `custom_python` (disabled by default), and prompt-injection-hardened `llm_judge` (kept separate from deterministic scores).
- **Statistical Rigor:** Mean, median, sample std (`ddof=1`), min, max, P50/P95/P99 latency (successful requests only), zero-variance-safe Student's t CIs, bounded Wilson score CIs (`[0, 1]`), percentile bootstrap CIs, aligned paired Wilcoxon signed-rank + Cohen's `d_z`, exact McNemar's test, repeated-run consistency (`exact_agreement_rate`, `pass_all_rate`, `pass_any_rate`), and small-sample warnings.
- **Sourced Pricing Catalog:** Configurable pricing per 1M tokens with source URL and effective date, custom per-user overrides, `cost_per_correct_answer` (prevents deterministic + judge double-counting), and `"Pricing unavailable"` fallback when unpriced.
- **Prompt Versioning, Regression & Webhooks:** Save versioned prompt templates, detect accuracy drops (>5pp) or latency jumps (>25%) against baseline runs, and send HMAC-SHA256 signed webhooks on run completion, failure, or cancellation.
- **Beginner-Friendly SaaS Dashboard (Light & Dark Themes):** Simple navigation (Dashboard, AI Connections, Question Sets, Compare Models, Test History, Insights, Documentation, Settings), first-run Welcome onboarding + Getting Started checklist, 4-step Benchmark Wizard with explicit paid-API confirmation, plain-English tooltips & searchable glossary, winner highlight cards (quality, speed, cost, reliability), strengths/weaknesses takeaways, toast notifications, and responsive mobile drawer—code-split with zero Vite chunk warnings.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Backend** | Python 3.11, FastAPI, SQLAlchemy 2.0, Alembic (explicit DDL), Pydantic v2, `httpx`, `cryptography`, `structlog`, Celery, Redis |
| **Analytics & Stats** | NumPy, SciPy, Pandas |
| **Database** | SQLite (local dev with `WAL` + `PRAGMA foreign_keys=ON`), PostgreSQL 16 (Docker / production) |
| **Frontend** | React 19, TypeScript (strict), Vite 6, React Router DOM `7.18.8`, TanStack Query v5, Recharts, Lucide React |
| **Testing & CI** | Pytest, Vitest, React Testing Library, jsdom, GitHub Actions (`@v7` actions on Node 22 & Python 3.11) |
| **Containers** | Docker, Docker Compose, Nginx 1.27 Alpine (multi-stage build with `/api/` reverse proxy) |

---

## Architecture

```mermaid
flowchart LR
  Browser["React 19 + Vite UI"] --> API["FastAPI (/api/v1)"]
  API --> Auth["Auth (JWT / llmb_ Token) + Rate Limit"]
  API --> DB[("PostgreSQL 16 / SQLite")]
  API --> Redis[("Redis 7 Broker/Backend")]
  Redis --> Worker["Celery Worker"]
  API --> Engine["Benchmark Engine"]
  Worker --> Engine
  Engine --> Providers["OpenAI / Gemini / Anthropic / Groq / Compatible"]
  Engine --> Hooks["HMAC-SHA256 Webhooks"]
```

- **Database schema (13 tables):** `users`, `api_tokens`, `providers`, `model_configurations`, `datasets`, `dataset_test_cases`, `prompt_templates`, `benchmark_runs`, `benchmark_models`, `benchmark_results`, `evaluation_results`, `pricing_records`, and `webhooks`.
- **Clean migrations:** Explicit `op.create_table` / `op.drop_table` Alembic DDL (`001_initial.py`), verified via full `upgrade head` → `current` → `downgrade base` → `upgrade head` round-trip.

See [docs/architecture.md](docs/architecture.md) for more details.

---

## Installation

### Prerequisites

- **Python 3.11+**
- **Node.js 22+ LTS** *(note: `jsdom@31.3.0` / `undici@8.14.1` require Node `>=22.19.0` or `>=24.15.0`)*
- *(Optional)* **Docker** & **Docker Compose**

### Clone & Configure

```bash
git clone https://github.com/Rajat01IT/EvalBench.git
cd EvalBench
```

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

**Linux / macOS:**
```bash
cp .env.example .env
```

---

## Local Development

### 1. Backend (FastAPI + SQLite)

**Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv311
.\.venv311\Scripts\Activate.ps1
pip install -r requirements.txt
$env:APP_ENV = "development"
$env:DEMO_MODE = "true"
$env:DATABASE_URL = "sqlite:///./llm_benchmarks.db"
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**Linux / macOS:**
```bash
cd backend
python3.11 -m venv .venv311
source .venv311/bin/activate
pip install -r requirements.txt
export APP_ENV=development
export DEMO_MODE=true
export DATABASE_URL=sqlite:///./llm_benchmarks.db
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend (Vite Dev Server)

In a second terminal:
```bash
cd frontend
npm ci
npm run dev
```

Open **`http://localhost:5173`**, click **"Need an account? Register"** to create your local user, and launch a multi-model demo benchmark against the pre-seeded **Demo Reasoning Dataset** (`datasets/sample/demo_reasoning.jsonl` and `datasets/sample/demo_reasoning.csv`).

### 3. Docker Compose

```bash
cp .env.example .env
# Set a strong 32+ char SECRET_KEY, strong POSTGRES_PASSWORD, exact CORS_ORIGINS,
# and DEMO_MODE=false for real production usage.
docker compose up --build -d
```

- **Frontend (Nginx):** `http://localhost:5173`
- **Backend & Swagger Docs:** `http://localhost:8000/docs`

See [docs/deployment.md](docs/deployment.md) for split cloud deployment (Vercel + Render/Railway).

---

## API Documentation

Interactive OpenAPI / Swagger UI is served at `http://localhost:8000/docs` when the backend is running.

Core `/api/v1` endpoints:

| Domain | Endpoints |
|---|---|
| Health & Catalog | `GET /health`, `GET /models` |
| Authentication | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET/POST/DELETE /auth/tokens` |
| Providers | `GET/POST /providers`, `PATCH/DELETE /providers/{id}`, `POST /providers/validate` |
| Datasets | `GET/POST /datasets`, `GET/PATCH/DELETE /datasets/{id}`, `POST /datasets/{id}/upload`, `POST/PATCH/DELETE /datasets/{id}/cases` |
| Pricing | `GET/POST /pricing`, `PATCH/DELETE /pricing/{id}` |
| Prompts & Webhooks | `GET/POST /prompts`, `DELETE /prompts/{id}`, `GET/POST /webhooks`, `PATCH/DELETE /webhooks/{id}` |
| Benchmarks & Analytics | `GET/POST /benchmarks`, `GET/DELETE /benchmarks/{id}`, `POST /benchmarks/{id}/cancel`, `GET /benchmarks/{id}/results`, `GET /benchmarks/{id}/cases`, `GET /benchmarks/{id}/analytics`, `GET /benchmarks/{id}/report`, `GET /benchmarks/{id}/export?format=csv\|json`, `GET /benchmarks/leaderboard`, `GET /benchmarks/compare` |

See [docs/api.md](docs/api.md) and [docs/metrics.md](docs/metrics.md) for full details.

---

## Testing & CI

[![CI](https://github.com/Rajat01IT/EvalBench/actions/workflows/ci.yml/badge.svg)](https://github.com/Rajat01IT/EvalBench/actions/workflows/ci.yml)

GitHub Actions (`.github/workflows/ci.yml`) runs two independent jobs on every push and pull request to `main` or `master`:

- **`backend` (Python 3.11):** installs `backend/requirements.txt`, executes a full Alembic migration round-trip (`upgrade head` → `current` → `downgrade base` → `upgrade head`), and runs `pytest -v` (33 tests on an isolated temp SQLite database).
- **`frontend` (Node 22 LTS):** runs `npm ci`, `npx tsc --noEmit`, `npm test` (Vitest, 3 tests), `npm run build`, and `npm audit --omit=dev`.

Run locally:

```bash
# Backend
cd backend
alembic upgrade head
pytest -v

# Frontend
cd frontend
npm ci
npx tsc --noEmit
npm test
npm run build
npm audit --omit=dev
```

---

## Security Features

- **Authentication & Isolation:** `scrypt` password hashing, HS256 JWT validation (`alg`, `iss`, `sub`, `exp`), HttpOnly `SameSite=Lax` cookies (`Secure` in production), revocable SHA-256-hashed personal API tokens (`llmb_...`), and strict `owner_id` scoping across all private resources.
- **Credential Protection:** HKDF-SHA256 derived Fernet encryption at rest; blank `PATCH` fields never wipe stored API keys unless `clear_api_key: true`; Gemini keys transmitted exclusively via `x-goog-api-key` header (never `?key=` URL params).
- **Secret Redaction:** Centralized `sanitize_error()` strips URL query strings, auth headers, and token/key patterns before DB persistence, API responses, or `structlog` output.
- **SSRF & Redirect Protection:** `validate_outbound_url()` blocks non-HTTP(S) schemes, embedded credentials, cloud metadata endpoints (always blocked even in dev), loopback/private/link-local/reserved IPs, and decimal/hex-encoded loopback IPv4 addresses; all `httpx` clients enforce `follow_redirects=False`.
- **Production Hardening:** Startup rejects weak/default `SECRET_KEY` (`<32` chars) and wildcard `*` CORS outside `development`/`test`; security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `X-Request-ID`); sliding-window rate limiting (`429` + `Retry-After`); HMAC-SHA256 webhook signatures; RFC 4180 + formula-injection-safe CSV export; zero production npm vulnerabilities (`npm audit --omit=dev`).
- **Safe Evaluators:** Custom Python evaluation is disabled by default (`ALLOW_CUSTOM_PYTHON_EVAL=false`) and restricted to an AST whitelist (no `exec`/`eval`/`__import__`). LLM-as-a-judge isolates untrusted text inside delimiters with ignore-instructions directives.

Full details: [docs/SECURITY_AUDIT_REPORT.md](docs/SECURITY_AUDIT_REPORT.md).

---

## Current Limitations

Be aware of the following honest boundaries before deploying publicly:

- **Live external provider calls not yet executed:** All 5 provider adapters are thoroughly verified with mocked HTTP responses; real paid API tests require user-supplied credentials ([docs/PROVIDER_VERIFICATION_REPORT.md](docs/PROVIDER_VERIFICATION_REPORT.md)).
- **Docker / PostgreSQL 16 / Redis / Celery live runtime:** Container configs are complete and statically reviewed, but live container startup was not verified on the local Windows host without Docker installed.
- **Dev-only npm advisories (4):** `npm audit --omit=dev` reports **0 vulnerabilities**. Four dev-toolchain advisories (`vite`, `vitest`, `tinypool`, `@vitest/mocker`) require major version bumps and are excluded from the production Nginx bundle.
- **Single-process rate limiting & stateless JWT:** Move `RateLimitMiddleware` to Redis before running multiple API replicas, and add a token denylist / refresh rotation for strict server-side logout revocation.
- **DNS rebinding TOCTOU:** `validate_outbound_url()` resolves DNS before `httpx` connects; high-security multi-tenant deployments should enforce egress IP filtering at the proxy/network layer.
- **Python static/security tools:** `ruff`, `mypy`, `bandit`, and `pip-audit` are not yet wired into CI.
- **Automated browser E2E breadth:** Frontend unit/integration coverage currently has 3 Vitest tests; expanding with Playwright E2E flows is recommended.

---

## Documentation

| Document | Purpose |
|---|---|
| [docs/architecture.md](docs/architecture.md) | System architecture & design decisions |
| [docs/api.md](docs/api.md) | REST API endpoint reference |
| [docs/metrics.md](docs/metrics.md) | Evaluation & statistical methodology |
| [docs/deployment.md](docs/deployment.md) | Docker & cloud deployment guide |
| [docs/FINAL_QA_REPORT.md](docs/FINAL_QA_REPORT.md) | End-to-end QA matrix & engineering score (`84/100`) |
| [docs/FINAL_TEST_REPORT.md](docs/FINAL_TEST_REPORT.md) | Detailed backend/frontend test & build results |
| [docs/SECURITY_AUDIT_REPORT.md](docs/SECURITY_AUDIT_REPORT.md) | Security controls & residual risk assessment |
| [docs/PROVIDER_VERIFICATION_REPORT.md](docs/PROVIDER_VERIFICATION_REPORT.md) | Provider adapter audit & live test plan |
| [docs/DEPLOYMENT_READINESS_REPORT.md](docs/DEPLOYMENT_READINESS_REPORT.md) | Production go-live checklist |
| [docs/REMAINING_ISSUES.md](docs/REMAINING_ISSUES.md) | Open limitations & environment-blocked checks |

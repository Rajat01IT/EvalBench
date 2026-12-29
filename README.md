# EvalBench — LLM Benchmarking Platform

[![CI](https://github.com/Rajat01IT/EvalBench/actions/workflows/ci.yml/badge.svg)](https://github.com/Rajat01IT/EvalBench/actions/workflows/ci.yml)

**EvalBench** is a secure, full-stack platform for running reproducible multi-provider LLM benchmarks across **OpenAI**, **Google Gemini**, **Anthropic Claude**, **Groq**, and custom **OpenAI-compatible** APIs—measuring accuracy, latency, token usage, cost, reliability, consistency, and paired statistical significance.

> **Demo vs. Real Mode:** Synthetic demo runs are explicitly labeled `DEMO DATA` across API responses and the dashboard. Real runs require user-supplied provider credentials and never fabricate results.

---

## Table of Contents

- [Features](#features)
- [Technology Stack](#technology-stack)
- [Architecture Overview](#architecture-overview)
- [Screenshots](#screenshots)
- [Installation](#installation)
- [Local Development](#local-development)
- [Docker Deployment](#docker-deployment)
- [API Documentation](#api-documentation)
- [Testing](#testing)
- [Current Limitations](#current-limitations)
- [Documentation](#documentation)

---

## Features

- **Multi-Provider Benchmarking:** Run identical datasets and generation parameters across OpenAI, Gemini, Anthropic, Groq, and OpenAI-compatible endpoints in a single benchmark run (1–10 models).
- **Security & User Isolation:** Account registration/login (`scrypt` hashing + HS256 JWT + HttpOnly cookie), revocable SHA-256-hashed personal API tokens (`llmb_...`), strict `owner_id` isolation, HKDF-SHA256 Fernet credential encryption, Gemini `x-goog-api-key` header auth, secret-redacting error sanitization, SSRF URL validation, production secret/CORS guards, and rate limiting.
- **Resilient Execution Engine:** Cooperative cancellation (interrupts retry sleeps cleanly), accurate terminal statuses (`completed`, `completed_with_errors`, `failed`, `cancelled`), per-model failure isolation, shared `httpx.AsyncClient` connection pooling, exponential backoff retries honoring HTTP 429 `Retry-After`, optional SSE streaming (`ttft_ms`, post-TTFT `tokens_per_sec`), Celery + Redis worker support, startup crash recovery, and HMAC-SHA256 signed webhooks.
- **Dataset Management:** CSV (including JSON `metadata`), JSON, and JSONL uploads with duplicate detection (`409`), UTF-8/schema validation, preview, inline editing of dataset details and test cases, delete confirmation, auto-versioning, and SHA-256 content hashes.
- **Evaluation Engine:** `exact_match`, `contains`, `keyword_match`, `numeric_tolerance` (units, answer phrases, leading `+`, commas, zero tolerance), `json_validation` (keys/subset/exact/schema + code-fence stripping), opt-in safe AST `custom_python`, and prompt-injection-hardened `llm_judge`.
- **Statistical Analysis:** Mean, median, standard deviation, min/max, P50/P95/P99 latency (successful requests only), zero-variance-safe Student's t CI, bounded **Wilson score CI** for binary accuracy, percentile bootstrap CI, aligned paired **Wilcoxon signed-rank** + **Cohen's d**, exact **McNemar's test**, and repeated-run consistency metrics.
- **Sourced Pricing Catalog:** Configurable pricing per 1M tokens with source reference and effective date, custom per-user overrides, `cost_per_correct_answer` (no judge/deterministic double-counting), and `"Pricing unavailable"` fallback when unpriced.
- **12-View SaaS Dashboard:** Dashboard, Providers, Datasets, New Benchmark, Live Benchmark, History, Benchmark Results (side-by-side case inspection + formula-injection-safe CSV/JSON export), Model Comparison (regression detection), Analytics (Pareto scatter + leaderboard), Pricing, Settings (API tokens, webhooks, prompt versioning), and Authentication.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Backend** | Python 3.11, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, `httpx`, `cryptography`, `structlog`, Celery, Redis |
| **Analytics** | NumPy, SciPy, Pandas |
| **Database** | SQLite (local dev with `WAL` + `PRAGMA foreign_keys=ON`), PostgreSQL 16 (production / Docker) |
| **Frontend** | React 19, TypeScript (strict), Vite 6, React Router DOM `7.18.8`, TanStack Query v5, Recharts, Lucide React |
| **Testing** | Pytest, Vitest, React Testing Library, jsdom |
| **Infrastructure** | Docker, Docker Compose, Nginx 1.27 Alpine, GitHub Actions |

---

## Architecture Overview

```mermaid
flowchart LR
  Browser["React 19 + Vite Dashboard"] --> API["FastAPI (/api/v1)"]
  API --> DB["PostgreSQL 16 / SQLite"]
  API --> Redis["Redis 7 (Broker / Backend)"]
  Redis --> Worker["Celery Worker"]
  API --> Engine["Benchmark Engine"]
  Worker --> Engine
  Engine --> Providers["OpenAI / Gemini / Anthropic / Groq / Compatible"]
  Engine --> Webhooks["HMAC-SHA256 Webhooks"]
```

- **Auth & isolation:** Every private route validates a JWT or `llmb_` API token and scopes queries by `owner_id`.
- **Safe background execution:** Background jobs and Celery tasks always open an isolated `SessionLocal()` session and serialize concurrent writes with `asyncio.Lock`.
- **Clean demo separation:** Demo benchmarks never contact external APIs and display persistent `DEMO DATA` banners.

See [docs/architecture.md](docs/architecture.md) for more detail.

---

## Screenshots

Screenshots are not yet committed to this repository. After running the app locally, you can capture and add images under `docs/screenshots/` for:

- `dashboard.png` — Portfolio overview & activity chart
- `new-benchmark.png` — Multi-model benchmark configuration
- `results.png` — Rankings, separate accuracy/latency charts & side-by-side case diff
- `analytics.png` — Historical leaderboard & accuracy-vs-latency Pareto frontier

---

## Installation

### Prerequisites

- **Python 3.11+**
- **Node.js 20+** and **npm**
- *(Optional)* **Docker** & **Docker Compose** for containerized PostgreSQL + Redis + Celery deployment

### Clone the Repository

```bash
git clone https://github.com/Rajat01IT/EvalBench.git
cd EvalBench
```

### Copy Environment Configuration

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

### 1. Backend (SQLite + FastAPI)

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
npm install
npm run dev
```

Open **`http://localhost:5173`**, click **"Need an account? Register"** to create your local user, and run a multi-model demo benchmark against the pre-seeded **Demo Reasoning Dataset**.

### Sample Datasets

- `datasets/sample/demo_reasoning.jsonl`
- `datasets/sample/demo_reasoning.csv`

---

## Docker Deployment

```bash
cp .env.example .env
# Edit .env: set a random 32+ char SECRET_KEY, strong POSTGRES_PASSWORD,
# exact CORS_ORIGINS, and DEMO_MODE=false for live production usage.
docker compose up --build -d
```

- **Frontend (Nginx):** `http://localhost:5173`
- **Backend API & OpenAPI Docs:** `http://localhost:8000/docs`
- **Services:** `db` (PostgreSQL 16), `redis` (Redis 7), `backend` (auto-runs `alembic upgrade head`), `worker` (Celery), `frontend` (multi-stage Nginx build)

See [docs/deployment.md](docs/deployment.md) for split cloud deployment (Vercel + Render/Railway) and backup recommendations.

---

## API Documentation

Interactive Swagger documentation is available at `http://localhost:8000/docs` when the backend is running.

Main route groups under `/api/v1`:

- `GET /health`
- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET/POST/DELETE /auth/tokens`
- `GET/POST /providers`, `PATCH/DELETE /providers/{id}`, `POST /providers/validate`
- `GET /models`
- `GET/POST /datasets`, `GET/PATCH/DELETE /datasets/{id}`, `POST /datasets/{id}/upload`, `POST/PATCH/DELETE /datasets/{id}/cases`
- `GET/POST /pricing`, `PATCH/DELETE /pricing/{id}`
- `GET/POST /prompts`, `DELETE /prompts/{id}`
- `GET/POST /webhooks`, `PATCH/DELETE /webhooks/{id}`
- `GET/POST /benchmarks`, `GET/DELETE /benchmarks/{id}`, `POST /benchmarks/{id}/cancel`, `GET /benchmarks/{id}/results`, `GET /benchmarks/{id}/cases`, `GET /benchmarks/{id}/analytics`, `GET /benchmarks/{id}/report`, `GET /benchmarks/{id}/export?format=csv|json`, `GET /benchmarks/leaderboard`, `GET /benchmarks/compare`

Full API summary: [docs/api.md](docs/api.md).

---

## Testing

### Backend (isolated temp SQLite database)

```bash
cd backend
pytest -v
```

### Alembic Migration Round-Trip

```bash
cd backend
DATABASE_URL=sqlite:///./migration_check.db alembic upgrade head
DATABASE_URL=sqlite:///./migration_check.db alembic current
DATABASE_URL=sqlite:///./migration_check.db alembic downgrade base
DATABASE_URL=sqlite:///./migration_check.db alembic upgrade head
rm -f migration_check.db migration_check.db-shm migration_check.db-wal
```

### Frontend

```bash
cd frontend
npx tsc --noEmit
npm test
npm run build
npm audit --omit=dev
```

---

## Current Limitations

- **Real external LLM API calls not yet live-verified:** OpenAI, Gemini, Anthropic, Groq, and OpenAI-compatible adapters are thoroughly verified with mocked HTTP tests; live runs require user-supplied API keys.
- **Docker / PostgreSQL 16 / Redis / Celery runtime:** Configurations are complete and statically reviewed, but live container execution was not run on the local development host where Docker was unavailable.
- **Dev-only npm advisories:** `npm audit --omit=dev` reports **0 vulnerabilities**. Four dev-toolchain advisories (`vite`, `vitest`, `tinypool`, `@vitest/mocker`) remain and require major version bumps; they are not included in the production Nginx bundle.
- **Python static/security tools:** `ruff`, `mypy`, `bandit`, and `pip-audit` are not yet enforced in CI.
- **Single-process rate limiting:** Move `RateLimitMiddleware` to Redis before running multiple backend replicas.
- **Stateless JWT logout:** Client clears cookies/`localStorage`, while copied JWTs stay valid until `exp`. Add a denylist or refresh-token rotation for strict server-side revocation.
- **Custom Python evaluator:** Disabled by default (`ALLOW_CUSTOM_PYTHON_EVAL=false`) and limited to safe declarative AST expressions only.

---

## Documentation

- [docs/architecture.md](docs/architecture.md) — System design & architecture
- [docs/api.md](docs/api.md) — API routes reference
- [docs/metrics.md](docs/metrics.md) — Evaluation & statistical methodology
- [docs/deployment.md](docs/deployment.md) — Production deployment guide
- [docs/FINAL_QA_REPORT.md](docs/FINAL_QA_REPORT.md) — Final QA matrix & score (`84/100`)
- [docs/SECURITY_AUDIT_REPORT.md](docs/SECURITY_AUDIT_REPORT.md) — Security controls & residual risks
- [docs/PROVIDER_VERIFICATION_REPORT.md](docs/PROVIDER_VERIFICATION_REPORT.md) — Provider verification status
- [docs/DEPLOYMENT_READINESS_REPORT.md](docs/DEPLOYMENT_READINESS_REPORT.md) — Go-live checklist
- [docs/REMAINING_ISSUES.md](docs/REMAINING_ISSUES.md) — Open limitations & unverified items

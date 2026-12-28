# LLM Benchmarking Platform

A full-stack, open-source platform for running reproducible LLM benchmarks across OpenAI, Gemini, Anthropic, Groq, and OpenAI-compatible endpoints.

> Demo mode uses explicitly labeled synthetic results. It never claims that synthetic output is a real provider benchmark.

## Features

- Provider abstraction and encrypted server-side API key storage
- CSV/JSONL datasets and built-in sample data
- Real benchmark execution with latency, usage, cost, and evaluation metrics
- Progress, cancellation, results, and CSV/JSON export
- React dashboard, provider setup, datasets, live runs, and comparisons
- FastAPI Swagger documentation
- PostgreSQL, Redis, Celery, Docker Compose

## Architecture

```mermaid
flowchart LR
  Browser[React UI] --> API[FastAPI]
  API --> DB[(PostgreSQL)]
  API --> Redis[(Redis)]
  Redis --> Worker[Celery Worker]
  API --> Providers[LLM Provider Adapters]
  Worker --> Providers
```

## Local setup

Backend:

```powershell
cd backend
python -m venv .venv
.\\.venv\\Scripts\\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Frontend:

```powershell
cd frontend
npm install
npm run dev
```

The demo dataset is created on backend startup. Open `http://localhost:5173`.

## Docker

Copy `.env.example` to `.env`, then:

```powers
docker compose up --build
```

Backend: `http://localhost:8000/docs`  
Frontend: `http://localhost:5173`

## Environment

See `.env.example`. Required production values include `SECRET_KEY`, `DATABASE_URL`, `REDIS_URL`, and `CORS_ORIGINS`. API keys are supplied through the provider API/UI and encrypted at rest. The default SQLite database is for local development.

## Provider setup

Add a provider in **Models & Providers**. Keys are never returned by list endpoints or rendered in the UI. Provider validation is available after configuration.

## Dataset format

CSV and JSONL records require `input` and may include `id`, `category`, `expected_output`, `evaluation_type`, and `metadata`.

Supported evaluation types: `exact_match`, `contains`, `numeric_tolerance`, `json_validation`, `keyword_match`, and `llm_judge`.

## Benchmarks

Choose a dataset and model, start the run, and open live progress. Real runs require a configured provider key. Missing keys are recorded as failed requests, not fabricated successes.

## Testing

```powershell
cd backend
pytest

cd ../frontend
npm test
npm run build
```

## Deployment

The frontend is Vite-compatible with Vercel. The backend Docker image is compatible with Render/Railway. Use managed PostgreSQL and Redis in production, set `DEMO_MODE=false` for live mode, and run Alembic migrations:

```powershell
cd backend
alembic upgrade head
```

## Limitations

- Provider-specific model discovery and dynamic capabilities can be added through provider APIs.
- LLM-as-a-judge is represented as an evaluation type but requires a judge orchestration provider.
- Small samples do not establish statistically significant model superiority.
- PDF export is not enabled; CSV and JSON report exports are available.

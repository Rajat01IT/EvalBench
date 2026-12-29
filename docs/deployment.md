# Deployment Guide

## 1. Prerequisites

- Managed **PostgreSQL 16+** database
- Managed **Redis 7+** (required when `ENABLE_CELERY=true`)
- Strong random `SECRET_KEY` (minimum 32 characters; app refuses to boot in production with weak/default values)
- Explicit `CORS_ORIGINS` (wildcard `*` is blocked in production)

## 2. Environment Configuration

Copy `.env.example` to `.env` and set production values:

```env
APP_ENV=production
SECRET_KEY=<generate with: python -c "import secrets; print(secrets.token_urlsafe(48))">
DATABASE_URL=postgresql+psycopg://user:password@host:5432/llm_benchmarks
REDIS_URL=redis://host:6379/0
CORS_ORIGINS=https://your-frontend.example.com
DEMO_MODE=false
ENABLE_CELERY=true
ALLOW_PRIVATE_PROVIDER_URLS=false
ALLOW_CUSTOM_PYTHON_EVAL=false
```

## 3. Docker Compose Deployment

```bash
cp .env.example .env
# Edit .env with strong SECRET_KEY, POSTGRES_PASSWORD, and CORS_ORIGINS
docker compose up --build -d
```

The `backend` container automatically runs `alembic upgrade head` before starting `uvicorn`, while `worker` starts the Celery worker consuming Redis tasks. The `frontend` container builds static Vite assets and serves them through Nginx with `/api/` reverse-proxied to `backend:8000`.

## 4. Split Cloud Deployment (Vercel + Render / Railway)

- **Frontend (Vercel):** Set root directory to `frontend`, build command `npm run build`, output `dist`, and `VITE_API_BASE_URL=https://your-api.example.com/api/v1`.
- **Backend (Render/Railway):** Deploy `backend/Dockerfile`, attach PostgreSQL and Redis, set all required env vars.
- **Worker:** Same image with command `celery -A app.tasks.celery_app worker --loglevel=info --concurrency=2`.

## 5. Backups & Operations

- Enable automated daily PostgreSQL backups (`pg_dump` or managed PITR snapshots).
- Monitor `/api/v1/health`, structured JSON logs from `structlog`, and Celery worker queues.
- Rotate `SECRET_KEY` carefully: rotating invalidates existing JWT tokens and requires re-encrypting stored provider API keys.

# EvalBench — Deployment Readiness Report

**Audit Date:** 2026-12-28

---

## 1. Environment Readiness Matrix

| Target | Ready? | Notes |
|---|---|---|
| **Local development (Windows/Linux)** | **YES** | Verified cleanly on Windows Python 3.11 + Node 24 (`uvicorn` + Vite proxy). Documented in `README.md`. |
| **GitHub repository push** | **YES** *(awaiting user approval)* | Local Git initialized (`23ec824` baseline), clean `.gitignore` (ignores `.env`, `*.db`, `*.bak`, `.venv*`, `node_modules`, `dist`, `*.tsbuildinfo`), zero tracked secrets, CI workflow ready at `.github/workflows/ci.yml`. |
| **Portfolio / private demo** | **YES** | All 12 dashboard views polished, demo runs clearly labeled `DEMO DATA`, auth & isolation enforced, production Vite build clean (`195.34 kB` main chunk). |
| **Staging / pilot (real keys)** | **CONDITIONAL** | Ready after verifying Docker Compose + Postgres 16 + live API smoke test with real keys. |
| **Public multi-user production** | **NOT YET** | Complete the gate items in Section 3 before opening to untrusted public users. |

---

## 2. Infrastructure Static Inspection

| File | Finding | Status |
|---|---|---|
| `.env.example` | Contains safe placeholder values only, documents all 18 env vars. | **PASS** |
| `.gitignore` | Blocks `.env`, `.venv/`, `.venv311/`, `*.db`, `*.sqlite3`, `*.bak`, `*.tsbuildinfo`, `node_modules/`, `dist/`. | **PASS** |
| `backend/Dockerfile` | Python 3.11-slim, non-root `app` user, healthcheck, runs `alembic upgrade head && uvicorn`. | **PASS (static)** |
| `frontend/Dockerfile` | Multi-stage Node 20 build (`npm ci && npm run build`) → Nginx 1.27 Alpine runtime + healthcheck. | **PASS (static)** |
| `frontend/nginx.conf` | Security headers, SPA fallback, `/api/` reverse proxy to `backend:8000`, `client_max_body_size 12m`. | **PASS (static)** |
| `docker-compose.yml` | Postgres 16 + Redis 7 persistent volumes, healthchecks, backend + Celery worker (`ENABLE_CELERY=true`), loads `.env` (not `.env.example`). Note: replace default `${POSTGRES_PASSWORD:-postgres}` with a strong secret in `.env` for production! | **PASS (static) / NOT TESTED (runtime)** |
| `.github/workflows/ci.yml` | Runs Alembic round-trip, `pytest -v`, `tsc --noEmit`, `npm test`, `npm run build`, and `npm audit --omit=dev`. | **PASS (static) / NOT TESTED (GitHub)** |
| **Docker runtime** | `docker` CLI not installed on this machine. | **NOT TESTED** |

---

## 3. Production Go-Live Checklist

1. **Docker & PostgreSQL 16 verification:** Run `cp .env.example .env`, set strong `SECRET_KEY` (≥32 random chars), strong `POSTGRES_PASSWORD`, `APP_ENV=production`, `DEMO_MODE=false`, and exact `CORS_ORIGINS`; verify `docker compose up --build` brings all 5 services healthy and executes a Celery-backed benchmark.
2. **Real provider verification:** Run a tiny budget-capped smoke test per enabled provider (`docs/PROVIDER_VERIFICATION_REPORT.md`).
3. **Python security & lint checks:** Install & run `ruff`, `mypy`, `bandit`, and `pip-audit` in CI.
4. **Distributed rate limiting:** Move `RateLimitMiddleware` from in-memory to Redis before scaling >1 API replica.
5. **Backups & monitoring:** Enable daily PostgreSQL backups / PITR, log aggregation for `structlog` JSON output, and uptime alerts on `/api/v1/health`.
6. **Password reset & token revocation:** Add refresh/denylist flow and email verification if offering public self-registration.
7. **Major dev-dep upgrades:** Plan `vite` 7+ / `vitest` 4+ upgrade to clear the 4 dev-only npm advisories.

# Remaining Issues & Limitations

Updated after the final end-to-end QA pass (2026-12-28). See [FINAL_QA_REPORT.md](FINAL_QA_REPORT.md) for verified fixes and evidence.

## 1. Environment-Blocked Verifications

| Item | Status | Reason & Next Step |
|---|---|---|
| **Live OpenAI / Gemini / Anthropic / Groq API calls** | **NOT TESTED** | No API keys configured in `.env` or environment variables; requires user approval before paid requests. Follow [PROVIDER_VERIFICATION_REPORT.md](PROVIDER_VERIFICATION_REPORT.md). |
| **Docker build & `docker compose up`** | **NOT TESTED** | `docker` CLI is not installed on this Windows host. Verify on a Docker-enabled host. |
| **PostgreSQL 16 migrations & Celery/Redis live worker** | **NOT TESTED** | Alembic round-trip verified on SQLite; Celery task is import-verified. Test against live Postgres + Redis via Docker Compose. |
| **GitHub Actions CI execution** | **NOT TESTED** | Workflow configured at `.github/workflows/ci.yml`; not pushed to GitHub yet. |
| **Python static/security tools (`ruff`, `mypy`, `bandit`, `pip-audit`)** | **NOT INSTALLED** | Not installed in `.venv311`. Add to dev/CI tooling. |
| **Automated browser visual QA (Playwright / `chrome_devtools`)** | **NOT TESTED** | Neither Playwright nor `chrome_devtools` MCP is available in this session. |

## 2. Known Technical Limitations

1. **Dev-only npm vulnerabilities (4 remaining):** Production `npm audit --omit=dev` reports **0 vulnerabilities**. Full `npm audit` flags 4 dev-toolchain advisories (`vite@6.3.5`, `vitest@3.1.3`, `tinypool`, `@vitest/mocker`) requiring major bumps (`vite` 7+ / `vitest` 4+); not shipped in the production Nginx bundle.
2. **In-memory rate limiting:** `RateLimitMiddleware` is single-process only; back with Redis for multi-replica deployments.
3. **DNS rebinding TOCTOU:** `validate_outbound_url()` validates DNS before `httpx` connects. Add pinned-IP transport or egress proxy for maximum multi-tenant isolation.
4. **Stateless JWT logout:** Client clears cookie/`localStorage`, but copied JWTs remain valid until `exp`. Add server-side denylist or refresh-token rotation for strict revocation.
5. **Frontend E2E test breadth:** 3 Vitest tests cover auth screen, CSV formula safety, and multi-model + controlled temperature submission. Expand with Playwright / MSW tests for Providers, Datasets inline editing, Live Cancel, Results charts, Pricing, Settings, and Analytics.
6. **Live provider model discovery:** `/api/v1/models` serves a curated list; querying each provider's live `/models` API dynamically is a future enhancement.
7. **Synthetic demo streaming metrics:** In `is_demo=true`, `ttft_ms` is a synthetic placeholder (`12.0 ms`) clearly labeled `DEMO DATA`.
8. **Legacy ignored backup file:** `backend/llm_benchmarks.legacy.bak` sits locally (ignored by `.gitignore`) and can be deleted safely once you no longer need it.
9. **Deferred enterprise features:** Team RBAC/orgs, billing/quotas, scheduled drift monitoring (Celery Beat), blind human A/B grading UI, PDF export, OpenTelemetry/Prometheus, password reset/MFA, and Batch APIs.

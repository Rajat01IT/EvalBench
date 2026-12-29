# API Reference (`/api/v1`)

Interactive OpenAPI/Swagger documentation is served at `/docs`.

All routes except `/api/v1/health`, `/api/v1/models`, `/api/v1/auth/register`, `/api/v1/auth/login`, and `/api/v1/auth/logout` require authentication via `Authorization: Bearer <jwt-or-llmb-token>` or the HttpOnly `llmb_access_token` cookie.

## Route Groups

- **Health:** `GET /health`
- **Auth:** `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET/POST/DELETE /auth/tokens`
- **Providers:** `GET/POST /providers`, `PATCH/DELETE /providers/{id}`, `POST /providers/validate`
- **Models:** `GET /models`
- **Datasets:** `GET/POST /datasets`, `GET/PATCH/DELETE /datasets/{id}`, `POST /datasets/{id}/upload` (CSV/JSON/JSONL), `POST/PATCH/DELETE /datasets/{id}/cases`
- **Pricing:** `GET/POST /pricing`, `PATCH/DELETE /pricing/{id}`
- **Prompts:** `GET/POST /prompts`, `DELETE /prompts/{id}`
- **Webhooks:** `GET/POST /webhooks`, `PATCH/DELETE /webhooks/{id}`
- **Benchmarks:**
  - `GET/POST /benchmarks`, `GET/DELETE /benchmarks/{id}`
  - `POST /benchmarks/{id}/cancel`
  - `GET /benchmarks/{id}/results`
  - `GET /benchmarks/{id}/cases` (paginated, filterable side-by-side inspection)
  - `GET /benchmarks/{id}/analytics` (Wilson CIs, bootstrap CIs, paired Wilcoxon & McNemar)
  - `GET /benchmarks/{id}/report` (JSON)
  - `GET /benchmarks/{id}/export?format=csv|json` (RFC 4180 + formula-injection safe)
  - `GET /benchmarks/leaderboard`
  - `GET /benchmarks/compare?run_id=...&baseline_run_id=...`

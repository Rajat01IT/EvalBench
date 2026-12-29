# EvalBench — Project Status & Handoff Summary

**Repository:** `https://github.com/Rajat01IT/EvalBench.git`  
**Last Updated:** 2026-12-29  
**Baseline Commit:** `23ec824` (`chore: baseline checkpoint before platform transformation`)  
**Engineering Health Score:** **84 / 100** *(improved from **31 / 100** at initial independent audit)*

## Current State

- **Backend:** FastAPI + SQLAlchemy 2.0 + Alembic explicit DDL migrations (13 tables) + `structlog` + rate limiting + Celery/Redis task support.
- **Security:** `scrypt` password hashing, HS256 JWT + HttpOnly cookies, hashed revocable `llmb_` API tokens, strict `owner_id` isolation, HKDF-SHA256 Fernet encryption, Gemini `x-goog-api-key` header auth, `sanitize_error()` secret redaction, SSRF URL validation (incl. metadata, private, loopback, decimal/hex IPv4, `follow_redirects=False`), production secret/CORS guards, HMAC-SHA256 webhooks, formula-injection-safe CSV export.
- **Providers:** OpenAI, Gemini, Anthropic, Groq, OpenAI-compatible adapters with connection pooling, free `/models` validation, cancellable exponential backoff retries honoring `Retry-After`, and SSE streaming with fixed post-TTFT `tokens_per_sec`.
- **Engine, Evaluations & Stats:** Cooperative cancellation (including retry sleeps & immediate model status), isolated `SessionLocal()` + `asyncio.Lock`, fixed `json_validation`, `numeric_tolerance` (units/answer phrases/leading `+`/commas/zero), safe opt-in AST `custom_python`, prompt-injection-hardened `llm_judge`, textbook-verified Wilson CI / std / P95 / P99 / exact McNemar / Wilcoxon / Cohen's `d_z` / bootstrap CI / consistency, and sourced pricing catalog with fixed `cost_per_correct_answer`.
- **Frontend:** 12-view React 19 + TypeScript + Vite 6 + Recharts SaaS dashboard with multi-model benchmark config, controlled parameters, live polling + Cancel, dataset inline editing & delete confirmation, side-by-side case inspection, regression comparison, Pareto leaderboard, pricing, settings (tokens, webhooks, prompt versioning), and auth.
- **Verification:** `pytest` **33 / 33 passed**, Alembic round-trip Exit `0`, `tsc --noEmit` Exit `0`, Vitest **3 / 3 passed**, Vite build Exit `0` (zero warnings, `index.js` `195.34 kB`), `npm audit --omit=dev` **0 vulnerabilities**.
- **Unverified / Remaining:** Live external LLM API calls (no keys configured), Docker/Postgres/Redis/Celery live runtime (`docker` CLI unavailable locally), GitHub Actions execution (not yet pushed), Python static/security tools (`ruff`, `mypy`, `bandit`, `pip-audit`), and 4 dev-only npm major-bump advisories.

See [FINAL_QA_REPORT.md](FINAL_QA_REPORT.md), [FINAL_TEST_REPORT.md](FINAL_TEST_REPORT.md), [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md), [PROVIDER_VERIFICATION_REPORT.md](PROVIDER_VERIFICATION_REPORT.md), [DEPLOYMENT_READINESS_REPORT.md](DEPLOYMENT_READINESS_REPORT.md), and [REMAINING_ISSUES.md](REMAINING_ISSUES.md) for full evidence.

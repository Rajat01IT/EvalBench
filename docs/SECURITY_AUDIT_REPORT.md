# EvalBench — Security Audit Report

**Audit Date:** 2026-12-28  
**Method:** Source code review, tracked-file scan, hardcoded secret regex scan, `npm audit --omit=dev`, and automated local security regression tests (`backend/tests/test_security_and_auth.py`).

---

## 1. Verified Security Controls

| Control | Status | Verification Evidence |
|---|---|---|
| **Password hashing** | **PASS** | Stdlib `hashlib.scrypt` (`n=16384, r=8, p=1`, random 16-byte salt, constant-time `hmac.compare_digest`). Tested in `test_crypto_hkdf_roundtrip_and_password_hash`. |
| **JWT & session expiry** | **PASS** | RFC 7519 HS256 JWT checking `alg`, signature (`compare_digest`), `iss`, `sub`, and `exp`. Expired tokens rejected (`test_jwt_and_webhook_signature`). |
| **HttpOnly cookie & Bearer auth** | **PASS** | Cookie set with `httponly=True`, `samesite="lax"`, and `secure=settings.is_production`. Anonymous requests receive `401` on all private routes (`test_unauthenticated_routes_blocked`). |
| **Personal API tokens** | **PASS** | Raw token (`llmb_...`) shown once at creation; only SHA-256 hash stored in DB; revocation immediately returns `401` (`test_personal_api_token_auth_and_revoke`). |
| **User-level data isolation** | **PASS** | `owner_id` enforced on providers, datasets, benchmarks, results, analytics, cancel, prompts, webhooks, custom pricing, and tokens (`test_user_isolation_across_resources`). Public demo datasets are read-only (`403` on delete). |
| **Provider key encryption** | **PASS** | HKDF-SHA256 derived Fernet encryption with legacy SHA-256 decrypt fallback. `GET /api/v1/providers` never returns raw or encrypted keys. |
| **Provider key wipe protection** | **PASS** | Fixed in QA pass: blank `api_key` on `PATCH` no longer wipes stored secret unless `clear_api_key=true` (`test_provider_patch_empty_key_does_not_wipe_stored_secret`). |
| **Gemini API key header auth** | **PASS** | Uses `x-goog-api-key` HTTP header everywhere; zero `?key=` query params (`test_gemini_uses_header_not_query_param_and_free_validation`). |
| **Error-message sanitization** | **PASS** | `sanitize_error()` redacts query strings, `sk-`/`AIza`/`gsk_`/`Bearer` patterns, auth headers, and runtime secrets (`test_sanitize_error_strips_gemini_key_and_bearer`). |
| **SSRF protection** | **PASS** | Blocks non-HTTP(S), embedded creds, metadata hosts/IPs (always blocked even in dev), loopback, private, link-local, reserved IPs, decimal (`2130706433`) & hex (`0x7f000001`) IPv4 loopback, and disables HTTP redirects (`follow_redirects=False`). |
| **Rate limiting** | **PASS** *(single-instance)* | Sliding-window middleware returning `429` + `Retry-After` (`test_rate_limiter_triggers_429`). Stricter cap (≤30/min) on `/auth/`. |
| **CORS & security headers** | **PASS** | Wildcard `*` blocked in production (`test_production_rejects_wildcard_cors`); explicit methods/headers; sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `X-Request-ID`. |
| **Production secret validation** | **PASS** | Startup fails outside `development`/`test` if `SECRET_KEY` is missing, default, or `<32` chars (`test_production_rejects_weak_secret`). |
| **Webhook HMAC signatures** | **PASS** | Outbound payloads signed with `HMAC-SHA256` in `X-Webhook-Signature`; webhook URLs validated with SSRF guard (`test_jwt_and_webhook_signature`). |
| **CSV formula injection defense** | **PASS** | Both backend `/export?format=csv` and frontend `escapeCsvCell()` neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r` and quote RFC 4180 delimiters. Verified in both `pytest` and Vitest. |
| **Custom evaluator sandboxing** | **PASS** | `ALLOW_CUSTOM_PYTHON_EVAL` defaults to `false`; when enabled, parses AST whitelist only (no `exec`/`eval`/`__import__`). Verified in `test_keyword_match_and_custom_expression`. |
| **LLM-as-a-judge injection defense** | **PASS** | Evaluates untrusted text inside `<TEST_INPUT>` / `<EXPECTED_OUTPUT>` / `<MODEL_OUTPUT>` delimiters with explicit ignore-instructions system directive and structured JSON parsing (`test_llm_judge_prompt_injection_delimiters_and_parser`). |
| **Tracked secrets / hardcoded keys** | **PASS** | `git ls-files` found **0** `.db`/`.sqlite`/`.bak`/`.env`/`.key`/`.pem` files. Regex scan across `backend/app` and `frontend/src` found **0** hardcoded keys. |
| **Production npm dependencies** | **PASS** | `npm audit --omit=dev` exited `0`: **0 vulnerabilities**. |

---

## 2. Residual Risks & Recommendations

| Risk | Severity | Notes / Mitigation |
|---|---|---|
| **DNS rebinding TOCTOU** | Low–Medium | `validate_outbound_url()` resolves DNS before `httpx` makes the request (which resolves DNS again). For ultra-strict multi-tenant SaaS, pin resolved IP at socket/transport layer or route outbound calls through an egress proxy blocking RFC 1918 / link-local CIDRs. |
| **Stateless JWT revocation** | Low–Medium | Logging out clears client cookie & `localStorage`, but an already-copied JWT remains valid until `exp` (default 24h). Add a Redis token-denylist or short-lived access + refresh token rotation for high-sensitivity deployments. |
| **In-memory rate limiter** | Low–Medium | Single-process only; move to Redis or reverse-proxy rate limiting before running >1 backend replica. |
| **Dev-only npm advisories (4)** | Low (prod unaffected) | `vite@6.3.5`, `vitest@3.1.3`, `tinypool`, `@vitest/mocker` require major version bumps (`vite` 7+ / `vitest` 4+). Not included in the production Nginx image. |
| **Python CVE scan (`pip-audit` / `bandit`)** | Unverified | Not installed in `.venv311`; add to CI/dev environment before GA launch. |
| **No password reset / MFA / email verification** | Low–Medium | Standard SaaS hardening needed prior to open public self-signup. |

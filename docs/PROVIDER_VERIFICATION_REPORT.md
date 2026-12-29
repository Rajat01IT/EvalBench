# EvalBench — Provider Integration Verification Report

**Audit Date:** 2026-12-28  
**API Keys Configured in Environment:** **None** (checked env var names only; zero LLM keys or `.env` files present).  
**Real Paid API Requests Executed:** **NONE** (strictly skipped per policy — requires configured keys and explicit user approval).

---

## 1. Verification Matrix

| Provider | Code Audit | Validation Endpoint (Free/Non-Billable) | Mocked Automated Test | Live Real API Test |
|---|---|---|---|---|
| **OpenAI** (`OpenAIProvider`) | **PASS** | `GET /v1/models` (`Authorization: Bearer`) | **PASS** (benchmark run + 429 retry + `Retry-After`) | **NOT TESTED** |
| **Google Gemini** (`GeminiProvider`) | **PASS** | `GET /v1beta/models` (`x-goog-api-key` header — **no `?key=` leak**) | **PASS** (header check, token parsing, validation) | **NOT TESTED** |
| **Anthropic Claude** (`AnthropicProvider`) | **PASS** | `GET /v1/models` (`x-api-key` + `anthropic-version: 2023-06-01`) | **PASS** (free validation check + multi-model run) | **NOT TESTED** |
| **Groq** (`GroqProvider`) | **PASS** | `GET /openai/v1/models` (`Authorization: Bearer`) | **PASS** (inherits OpenAI-compatible adapter & retries) | **NOT TESTED** |
| **Custom OpenAI-compatible** (`OpenAICompatibleProvider`) | **PASS** | `GET <validated_base_url>/models` (SSRF-checked; optional keyless for dev) | **PASS** (429 retry, `Retry-After`, SSRF rejection) | **NOT TESTED** |

---

## 2. Capability Audit

| Capability | Status | Details |
|---|---|---|
| Auth header correctness | **PASS** | OpenAI/Groq: `Bearer`; Gemini: `x-goog-api-key`; Anthropic: `x-api-key` + `anthropic-version`. |
| Reasoning model params | **PASS** | `o1`/`o3`/`o4`/`gpt-5` models send `max_completion_tokens` (omit `temperature`). |
| Response content extraction | **PASS** | Handles null content, non-string content, Gemini `promptFeedback` blocks, Anthropic multi-block text arrays. |
| Token usage extraction | **PASS** | OpenAI/Groq `prompt_tokens`/`completion_tokens`; Gemini `promptTokenCount`/`candidatesTokenCount`; Anthropic `input_tokens`/`output_tokens`. `usage_reported` accurately tracks missing usage. |
| Timeout & 429 retry | **PASS** | `httpx.Timeout`, exponential backoff + jitter, honors numeric `Retry-After` (≤60s), classifies `auth`/`rate_limit`/`timeout`/`provider_error`/`cancelled`. |
| Retry cancellation | **PASS (Fixed in QA)** | `_sleep_cancellable()` interrupts backoff immediately when run is cancelled. |
| Connection pooling | **PASS** | Shared `httpx.AsyncClient` with `Limits` and `follow_redirects=False` per benchmark run. |
| Streaming SSE & TTFT | **PASS (Fixed in QA)** | Fixed `_compute_stream_tps()` bug so `tokens_per_sec` uses post-TTFT generation duration instead of total elapsed latency. |
| Provider model discovery | **PARTIAL** | `/api/v1/models` returns curated catalog per provider; live fetching of account-specific models from each provider's `/models` endpoint is a future enhancement. |

---

## 3. Recommended Live Smoke Test Plan (Once User Supplies Keys & Approves)

Run **1 tiny dataset (2–3 short cases, `max_output_tokens=64`, `repeat_runs=1`)** per configured provider (~<\$0.01 total):
1. Save key in **Providers** UI and click **Validate** (free `/models` call).
2. Run 2-case benchmark with `is_demo=false` and `stream=false` — verify reported token counts, latency, and pricing match provider dashboard.
3. Re-run with `stream=true` — verify `ttft_ms` and post-TTFT `tokens_per_sec`.
4. Test invalid key — verify `401` error is cleanly sanitized with zero key material in UI or DB.

import asyncio
import json
import random
import time
from typing import Any, Awaitable, Callable

import httpx

from app.core.security import sanitize_error, validate_outbound_url
from app.providers.base import BaseProvider, ProviderError, ProviderResponse

_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


def _parse_retry_after(header_value: str | None) -> float | None:
    if not header_value:
        return None
    try:
        seconds = float(header_value.strip())
        if 0 <= seconds <= 60:
            return seconds
    except ValueError:
        return None
    return None


def _classify_http_error(response: httpx.Response, secrets: list[str]) -> ProviderError:
    status = response.status_code
    retry_after = _parse_retry_after(response.headers.get("Retry-After"))
    snippet = ""
    try:
        body = response.json()
        if isinstance(body, dict):
            err = body.get("error")
            if isinstance(err, dict):
                snippet = str(err.get("message") or err.get("type") or "")
            elif isinstance(err, str):
                snippet = err
            else:
                snippet = str(body.get("message") or "")
    except Exception:
        snippet = response.text[:200] if response.text else ""
    snippet = sanitize_error(snippet, extra_secrets=secrets, max_length=250)
    message = f"Provider HTTP {status}: {snippet}" if snippet else f"Provider HTTP {status}"

    if status in (401, 403):
        return ProviderError(message, error_type="auth", status_code=status, retryable=False)
    if status == 404:
        return ProviderError(message, error_type="model_not_found", status_code=status, retryable=False)
    if status == 429:
        if "insufficient_quota" in message.lower() or "quota" in snippet.lower() and "billing" in snippet.lower():
            return ProviderError(message, error_type="insufficient_quota", status_code=status, retryable=False)
        return ProviderError(message, error_type="rate_limit", status_code=status, retryable=True, retry_after=retry_after)
    if status in _RETRYABLE_STATUS_CODES:
        return ProviderError(message, error_type="provider_error", status_code=status, retryable=True, retry_after=retry_after)
    return ProviderError(message, error_type="provider_error", status_code=status, retryable=False)


def _compute_stream_tps(out_tokens: int, elapsed_ms: float, ttft_ms: float | None) -> float | None:
    if out_tokens <= 0:
        return None
    if ttft_ms is not None and elapsed_ms - ttft_ms >= 1.0:
        gen_time_s = (elapsed_ms - ttft_ms) / 1000.0
    else:
        gen_time_s = max(elapsed_ms / 1000.0, 1e-6)
    return out_tokens / gen_time_s


async def _sleep_cancellable(delay: float, cancel_check: Callable[[], bool] | None) -> None:
    remaining = max(0.0, delay)
    while remaining > 0:
        if cancel_check and cancel_check():
            raise ProviderError("Benchmark cancelled.", error_type="cancelled", retryable=False)
        step = min(0.25, remaining)
        await asyncio.sleep(step)
        remaining -= step


async def _with_retries(
    operation: Callable[[], Awaitable[ProviderResponse]],
    *,
    max_retries: int,
    secrets: list[str],
    cancel_check: Callable[[], bool] | None = None,
) -> ProviderResponse:
    attempt = 0
    while True:
        if cancel_check and cancel_check():
            raise ProviderError("Benchmark cancelled.", error_type="cancelled", retryable=False)
        try:
            response = await operation()
            response.retry_count = attempt
            return response
        except ProviderError as exc:
            if not exc.retryable or attempt >= max_retries:
                raise
            delay = exc.retry_after if exc.retry_after is not None else min(30.0, (2 ** attempt) * 0.5 + random.uniform(0.05, 0.3))
        except httpx.TimeoutException as exc:
            if attempt >= max_retries:
                raise ProviderError(
                    sanitize_error(f"Request timed out: {exc}", extra_secrets=secrets),
                    error_type="timeout",
                    retryable=True,
                ) from exc
            delay = min(30.0, (2 ** attempt) * 0.5 + random.uniform(0.05, 0.3))
        except httpx.HTTPError as exc:
            if attempt >= max_retries:
                raise ProviderError(
                    sanitize_error(f"Network error: {exc}", extra_secrets=secrets),
                    error_type="provider_error",
                    retryable=True,
                ) from exc
            delay = min(30.0, (2 ** attempt) * 0.5 + random.uniform(0.05, 0.3))

        attempt += 1
        await _sleep_cancellable(delay, cancel_check)


def _new_client(timeout: float) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        timeout=httpx.Timeout(timeout, connect=min(15.0, timeout)),
        follow_redirects=False,
        limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
    )


def _is_reasoning_model(model_id: str) -> bool:
    low = model_id.lower()
    return low.startswith(("o1", "o3", "o4", "gpt-5"))


class OpenAICompatibleProvider(BaseProvider):
    supports_streaming = True
    default_base_url = "https://api.openai.com/v1"
    provider_label = "openai-compatible"
    require_api_key = False

    def _resolved_base_url(self) -> str:
        raw = self.base_url or self.default_base_url
        return validate_outbound_url(raw)

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _messages(self, prompt: str, system_prompt: str | None) -> list[dict[str, str]]:
        messages: list[dict[str, str]] = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})
        return messages

    async def generate(
        self,
        prompt: str,
        temperature: float = 0.2,
        max_tokens: int = 1024,
        *,
        system_prompt: str | None = None,
        stream: bool = False,
        client: httpx.AsyncClient | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> ProviderResponse:
        if self.require_api_key and not self.api_key:
            raise ProviderError("API key is missing.", error_type="auth", retryable=False)
        base = self._resolved_base_url()
        url = f"{base}/chat/completions"
        secrets = [self.api_key] if self.api_key else []
        payload: dict[str, Any] = {
            "model": self.model_id,
            "messages": self._messages(prompt, system_prompt),
        }
        if _is_reasoning_model(self.model_id):
            payload["max_completion_tokens"] = max_tokens
        else:
            payload["temperature"] = temperature
            payload["max_tokens"] = max_tokens

        async def _execute_with(http_client: httpx.AsyncClient) -> ProviderResponse:
            if stream:
                return await self._generate_stream(http_client, url, payload, secrets)
            started = time.perf_counter()
            response = await http_client.post(url, headers=self._headers(), json=payload)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            if response.status_code >= 400:
                raise _classify_http_error(response, secrets)
            data = response.json()
            choices = data.get("choices") or []
            if not choices:
                raise ProviderError("Provider returned empty choices.", error_type="provider_error")
            message = choices[0].get("message") or {}
            text = message.get("content")
            if text is None:
                text = ""
            if not isinstance(text, str):
                text = json.dumps(text)
            usage = data.get("usage") or {}
            in_tok = usage.get("prompt_tokens")
            out_tok = usage.get("completion_tokens")
            tps = (out_tok / (elapsed_ms / 1000.0)) if (out_tok and elapsed_ms > 0) else None
            return ProviderResponse(
                text=text,
                input_tokens=in_tok,
                output_tokens=out_tok,
                usage_reported=bool(in_tok is not None or out_tok is not None),
                latency_ms=elapsed_ms,
                ttft_ms=None,
                tokens_per_sec=tps,
                raw=data,
            )

        async def _run() -> ProviderResponse:
            if client is not None:
                return await _execute_with(client)
            async with _new_client(self.timeout) as own_client:
                return await _execute_with(own_client)

        return await _with_retries(_run, max_retries=self.max_retries, secrets=secrets, cancel_check=cancel_check)

    async def _generate_stream(
        self,
        http_client: httpx.AsyncClient,
        url: str,
        base_payload: dict[str, Any],
        secrets: list[str],
    ) -> ProviderResponse:
        payload = {**base_payload, "stream": True}
        started = time.perf_counter()
        ttft_ms: float | None = None
        chunks: list[str] = []
        in_tok: int | None = None
        out_tok: int | None = None

        async with http_client.stream("POST", url, headers=self._headers(), json=payload) as response:
            if response.status_code >= 400:
                await response.aread()
                raise _classify_http_error(response, secrets)
            async for line in response.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                data_str = line[5:].strip()
                if data_str == "[DONE]":
                    break
                try:
                    event = json.loads(data_str)
                except json.JSONDecodeError:
                    continue
                choices = event.get("choices") or []
                if choices:
                    delta = (choices[0].get("delta") or {}).get("content")
                    if delta:
                        if ttft_ms is None:
                            ttft_ms = (time.perf_counter() - started) * 1000.0
                        chunks.append(str(delta))
                usage = event.get("usage")
                if isinstance(usage, dict):
                    in_tok = usage.get("prompt_tokens", in_tok)
                    out_tok = usage.get("completion_tokens", out_tok)

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        text = "".join(chunks)
        effective_out = out_tok if out_tok is not None else (len(text.split()) if text else 0)
        tps = _compute_stream_tps(effective_out, elapsed_ms, ttft_ms)
        return ProviderResponse(
            text=text,
            input_tokens=in_tok,
            output_tokens=out_tok,
            usage_reported=bool(in_tok is not None or out_tok is not None),
            latency_ms=elapsed_ms,
            ttft_ms=ttft_ms,
            tokens_per_sec=tps,
            raw=None,
        )

    async def get_model_info(self) -> dict[str, Any]:
        return {"model_id": self.model_id, "provider": self.provider_label, "api_format": "openai-compatible"}

    async def validate_connection(self, *, client: httpx.AsyncClient | None = None) -> tuple[bool, str | None]:
        if self.require_api_key and not self.api_key:
            return False, "API key is missing."
        try:
            base = self._resolved_base_url()
        except ValueError as exc:
            return False, str(exc)
        url = f"{base}/models"
        secrets = [self.api_key] if self.api_key else []
        try:
            if client is not None:
                response = await client.get(url, headers=self._headers())
            else:
                async with _new_client(min(self.timeout, 15.0)) as own_client:
                    response = await own_client.get(url, headers=self._headers())
            if response.status_code < 400:
                return True, None
            err = _classify_http_error(response, secrets)
            return False, str(err)
        except Exception as exc:
            return False, sanitize_error(exc, extra_secrets=secrets)

    async def list_models(self, *, client: httpx.AsyncClient | None = None) -> list[str]:
        if self.require_api_key and not self.api_key:
            raise ProviderError("API key is missing.", error_type="auth", retryable=False)
        base = self._resolved_base_url()
        url = f"{base}/models"
        secrets = [self.api_key] if self.api_key else []
        if client is not None:
            response = await client.get(url, headers=self._headers())
        else:
            async with _new_client(min(self.timeout, 15.0)) as own_client:
                response = await own_client.get(url, headers=self._headers())
        if response.status_code >= 400:
            raise _classify_http_error(response, secrets)
        data = response.json()
        return sorted({str(item["id"]) for item in (data.get("data") or []) if isinstance(item, dict) and item.get("id")})


class OpenAIProvider(OpenAICompatibleProvider):
    default_base_url = "https://api.openai.com/v1"
    provider_label = "openai"
    require_api_key = True


class GroqProvider(OpenAICompatibleProvider):
    default_base_url = "https://api.groq.com/openai/v1"
    provider_label = "groq"
    require_api_key = True


class GeminiProvider(BaseProvider):
    supports_streaming = True
    _base = "https://generativelanguage.googleapis.com/v1beta"

    def _headers(self) -> dict[str, str]:
        return {"Content-Type": "application/json", "x-goog-api-key": self.api_key}

    async def generate(
        self,
        prompt: str,
        temperature: float = 0.2,
        max_tokens: int = 1024,
        *,
        system_prompt: str | None = None,
        stream: bool = False,
        client: httpx.AsyncClient | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> ProviderResponse:
        if not self.api_key:
            raise ProviderError("API key is missing.", error_type="auth", retryable=False)
        secrets = [self.api_key]
        body: dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
        }
        if system_prompt:
            body["systemInstruction"] = {"parts": [{"text": system_prompt}]}

        endpoint = "streamGenerateContent" if stream else "generateContent"
        url = f"{self._base}/models/{self.model_id}:{endpoint}"
        if stream:
            url += "?alt=sse"

        async def _execute_with(http_client: httpx.AsyncClient) -> ProviderResponse:
            if stream:
                return await self._generate_stream(http_client, url, body, secrets)
            started = time.perf_counter()
            response = await http_client.post(url, headers=self._headers(), json=body)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            if response.status_code >= 400:
                raise _classify_http_error(response, secrets)
            data = response.json()
            candidates = data.get("candidates") or []
            if not candidates:
                block_reason = (data.get("promptFeedback") or {}).get("blockReason", "no candidates")
                raise ProviderError(f"Gemini returned no candidates ({block_reason}).", error_type="provider_error")
            parts = (candidates[0].get("content") or {}).get("parts") or []
            text = "".join(part.get("text", "") for part in parts if isinstance(part, dict))
            usage = data.get("usageMetadata") or {}
            in_tok = usage.get("promptTokenCount")
            out_tok = usage.get("candidatesTokenCount")
            tps = (out_tok / (elapsed_ms / 1000.0)) if (out_tok and elapsed_ms > 0) else None
            return ProviderResponse(
                text=text,
                input_tokens=in_tok,
                output_tokens=out_tok,
                usage_reported=bool(in_tok is not None or out_tok is not None),
                latency_ms=elapsed_ms,
                ttft_ms=None,
                tokens_per_sec=tps,
                raw=data,
            )

        async def _run() -> ProviderResponse:
            if client is not None:
                return await _execute_with(client)
            async with _new_client(self.timeout) as own_client:
                return await _execute_with(own_client)

        return await _with_retries(_run, max_retries=self.max_retries, secrets=secrets, cancel_check=cancel_check)

    async def _generate_stream(
        self,
        http_client: httpx.AsyncClient,
        url: str,
        body: dict[str, Any],
        secrets: list[str],
    ) -> ProviderResponse:
        started = time.perf_counter()
        ttft_ms: float | None = None
        chunks: list[str] = []
        in_tok: int | None = None
        out_tok: int | None = None
        async with http_client.stream("POST", url, headers=self._headers(), json=body) as response:
            if response.status_code >= 400:
                await response.aread()
                raise _classify_http_error(response, secrets)
            async for line in response.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                try:
                    event = json.loads(line[5:].strip())
                except json.JSONDecodeError:
                    continue
                candidates = event.get("candidates") or []
                if candidates:
                    parts = (candidates[0].get("content") or {}).get("parts") or []
                    for part in parts:
                        txt = part.get("text") if isinstance(part, dict) else None
                        if txt:
                            if ttft_ms is None:
                                ttft_ms = (time.perf_counter() - started) * 1000.0
                            chunks.append(txt)
                usage = event.get("usageMetadata")
                if isinstance(usage, dict):
                    in_tok = usage.get("promptTokenCount", in_tok)
                    out_tok = usage.get("candidatesTokenCount", out_tok)

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        text = "".join(chunks)
        effective_out = out_tok if out_tok is not None else (len(text.split()) if text else 0)
        tps = _compute_stream_tps(effective_out, elapsed_ms, ttft_ms)
        return ProviderResponse(
            text=text,
            input_tokens=in_tok,
            output_tokens=out_tok,
            usage_reported=bool(in_tok is not None or out_tok is not None),
            latency_ms=elapsed_ms,
            ttft_ms=ttft_ms,
            tokens_per_sec=tps,
            raw=None,
        )

    async def get_model_info(self) -> dict[str, Any]:
        return {"model_id": self.model_id, "provider": "gemini"}

    async def validate_connection(self, *, client: httpx.AsyncClient | None = None) -> tuple[bool, str | None]:
        if not self.api_key:
            return False, "API key is missing."
        # Free, non-billable models-list call using header auth (NEVER query param!)
        url = f"{self._base}/models"
        secrets = [self.api_key]
        try:
            if client is not None:
                response = await client.get(url, headers=self._headers())
            else:
                async with _new_client(min(self.timeout, 15.0)) as own_client:
                    response = await own_client.get(url, headers=self._headers())
            if response.status_code < 400:
                return True, None
            return False, str(_classify_http_error(response, secrets))
        except Exception as exc:
            return False, sanitize_error(exc, extra_secrets=secrets)

    async def list_models(self, *, client: httpx.AsyncClient | None = None) -> list[str]:
        if not self.api_key:
            raise ProviderError("API key is missing.", error_type="auth", retryable=False)
        url = f"{self._base}/models"
        secrets = [self.api_key]
        if client is not None:
            response = await client.get(url, headers=self._headers())
        else:
            async with _new_client(min(self.timeout, 15.0)) as own_client:
                response = await own_client.get(url, headers=self._headers())
        if response.status_code >= 400:
            raise _classify_http_error(response, secrets)
        data = response.json()
        models = []
        for item in data.get("models") or []:
            if not isinstance(item, dict):
                continue
            methods = item.get("supportedGenerationMethods") or []
            if methods and "generateContent" not in methods:
                continue
            name = str(item.get("name") or "")
            if name:
                models.append(name.removeprefix("models/"))
        return sorted(set(models))


class AnthropicProvider(BaseProvider):
    supports_streaming = True
    _base = "https://api.anthropic.com/v1"

    def _headers(self) -> dict[str, str]:
        return {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }

    async def generate(
        self,
        prompt: str,
        temperature: float = 0.2,
        max_tokens: int = 1024,
        *,
        system_prompt: str | None = None,
        stream: bool = False,
        client: httpx.AsyncClient | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> ProviderResponse:
        if not self.api_key:
            raise ProviderError("API key is missing.", error_type="auth", retryable=False)
        secrets = [self.api_key]
        url = f"{self._base}/messages"
        body: dict[str, Any] = {
            "model": self.model_id,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if system_prompt:
            body["system"] = system_prompt

        async def _execute_with(http_client: httpx.AsyncClient) -> ProviderResponse:
            if stream:
                return await self._generate_stream(http_client, url, body, secrets)
            started = time.perf_counter()
            response = await http_client.post(url, headers=self._headers(), json=body)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            if response.status_code >= 400:
                raise _classify_http_error(response, secrets)
            data = response.json()
            text = "".join(
                part.get("text", "")
                for part in (data.get("content") or [])
                if isinstance(part, dict) and part.get("type") == "text"
            )
            usage = data.get("usage") or {}
            in_tok = usage.get("input_tokens")
            out_tok = usage.get("output_tokens")
            tps = (out_tok / (elapsed_ms / 1000.0)) if (out_tok and elapsed_ms > 0) else None
            return ProviderResponse(
                text=text,
                input_tokens=in_tok,
                output_tokens=out_tok,
                usage_reported=bool(in_tok is not None or out_tok is not None),
                latency_ms=elapsed_ms,
                ttft_ms=None,
                tokens_per_sec=tps,
                raw=data,
            )

        async def _run() -> ProviderResponse:
            if client is not None:
                return await _execute_with(client)
            async with _new_client(self.timeout) as own_client:
                return await _execute_with(own_client)

        return await _with_retries(_run, max_retries=self.max_retries, secrets=secrets, cancel_check=cancel_check)

    async def _generate_stream(
        self,
        http_client: httpx.AsyncClient,
        url: str,
        base_body: dict[str, Any],
        secrets: list[str],
    ) -> ProviderResponse:
        body = {**base_body, "stream": True}
        started = time.perf_counter()
        ttft_ms: float | None = None
        chunks: list[str] = []
        in_tok: int | None = None
        out_tok: int | None = None
        async with http_client.stream("POST", url, headers=self._headers(), json=body) as response:
            if response.status_code >= 400:
                await response.aread()
                raise _classify_http_error(response, secrets)
            async for line in response.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                try:
                    event = json.loads(line[5:].strip())
                except json.JSONDecodeError:
                    continue
                ev_type = event.get("type")
                if ev_type == "content_block_delta":
                    txt = (event.get("delta") or {}).get("text")
                    if txt:
                        if ttft_ms is None:
                            ttft_ms = (time.perf_counter() - started) * 1000.0
                        chunks.append(txt)
                elif ev_type == "message_start":
                    usage = (event.get("message") or {}).get("usage") or {}
                    in_tok = usage.get("input_tokens", in_tok)
                elif ev_type == "message_delta":
                    usage = event.get("usage") or {}
                    out_tok = usage.get("output_tokens", out_tok)

        elapsed_ms = (time.perf_counter() - started) * 1000.0
        text = "".join(chunks)
        effective_out = out_tok if out_tok is not None else (len(text.split()) if text else 0)
        tps = _compute_stream_tps(effective_out, elapsed_ms, ttft_ms)
        return ProviderResponse(
            text=text,
            input_tokens=in_tok,
            output_tokens=out_tok,
            usage_reported=bool(in_tok is not None or out_tok is not None),
            latency_ms=elapsed_ms,
            ttft_ms=ttft_ms,
            tokens_per_sec=tps,
            raw=None,
        )

    async def get_model_info(self) -> dict[str, Any]:
        return {"model_id": self.model_id, "provider": "anthropic"}

    async def validate_connection(self, *, client: httpx.AsyncClient | None = None) -> tuple[bool, str | None]:
        if not self.api_key:
            return False, "API key is missing."
        # Free, non-billable models-list call (avoids paid POST /messages)
        url = f"{self._base}/models"
        secrets = [self.api_key]
        try:
            if client is not None:
                response = await client.get(url, headers=self._headers())
            else:
                async with _new_client(min(self.timeout, 15.0)) as own_client:
                    response = await own_client.get(url, headers=self._headers())
            if response.status_code < 400:
                return True, None
            return False, str(_classify_http_error(response, secrets))
        except Exception as exc:
            return False, sanitize_error(exc, extra_secrets=secrets)

    async def list_models(self, *, client: httpx.AsyncClient | None = None) -> list[str]:
        if not self.api_key:
            raise ProviderError("API key is missing.", error_type="auth", retryable=False)
        url = f"{self._base}/models"
        secrets = [self.api_key]
        if client is not None:
            response = await client.get(url, headers=self._headers())
        else:
            async with _new_client(min(self.timeout, 15.0)) as own_client:
                response = await own_client.get(url, headers=self._headers())
        if response.status_code >= 400:
            raise _classify_http_error(response, secrets)
        data = response.json()
        return sorted({str(item["id"]) for item in (data.get("data") or []) if isinstance(item, dict) and item.get("id")})

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Callable

import httpx


class ProviderError(RuntimeError):
    def __init__(
        self,
        message: str,
        *,
        error_type: str = "provider_error",
        status_code: int | None = None,
        retryable: bool = False,
        retry_after: float | None = None,
    ):
        super().__init__(message)
        self.error_type = error_type
        self.status_code = status_code
        self.retryable = retryable
        self.retry_after = retry_after


@dataclass
class ProviderResponse:
    text: str
    input_tokens: int | None = None
    output_tokens: int | None = None
    usage_reported: bool = False
    latency_ms: float | None = None
    ttft_ms: float | None = None
    tokens_per_sec: float | None = None
    retry_count: int = 0
    raw: dict[str, Any] | None = None


class BaseProvider(ABC):
    supports_streaming: bool = False

    def __init__(
        self,
        api_key: str,
        model_id: str,
        base_url: str | None = None,
        timeout: float = 60.0,
        max_retries: int = 2,
    ):
        self.api_key = (api_key or "").strip()
        self.model_id = (model_id or "").strip()
        self.base_url = base_url.strip() if base_url else None
        self.timeout = timeout
        self.max_retries = max(0, min(int(max_retries), 5))

    @abstractmethod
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
        raise NotImplementedError

    @abstractmethod
    async def get_model_info(self) -> dict[str, Any]:
        raise NotImplementedError

    def estimate_cost(
        self,
        input_tokens: int | None,
        output_tokens: int | None,
        input_price_per_million: float | None = None,
        output_price_per_million: float | None = None,
    ) -> float | None:
        if input_price_per_million is None or output_price_per_million is None:
            return None
        in_tok = input_tokens or 0
        out_tok = output_tokens or 0
        return (in_tok / 1_000_000.0 * input_price_per_million) + (out_tok / 1_000_000.0 * output_price_per_million)

    @abstractmethod
    async def validate_connection(self, *, client: httpx.AsyncClient | None = None) -> tuple[bool, str | None]:
        raise NotImplementedError

    @abstractmethod
    async def list_models(self, *, client: httpx.AsyncClient | None = None) -> list[str]:
        raise NotImplementedError

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


@dataclass
class ProviderResponse:
    text: str
    input_tokens: int | None = None
    output_tokens: int | None = None
    usage_reported: bool = False
    raw: dict[str, Any] | None = None


class BaseProvider(ABC):
    def __init__(self, api_key: str, model_id: str, base_url: str | None = None, timeout: float = 60.0):
        self.api_key = api_key
        self.model_id = model_id
        self.base_url = base_url
        self.timeout = timeout

    @abstractmethod
    async def generate(self, prompt: str, temperature: float = 0.2, max_tokens: int = 1024) -> ProviderResponse:
        raise NotImplementedError

    @abstractmethod
    async def get_model_info(self) -> dict[str, Any]:
        raise NotImplementedError

    def estimate_cost(self, input_tokens: int | None, output_tokens: int | None) -> float:
        return 0.0

    @abstractmethod
    async def validate_connection(self) -> bool:
        raise NotImplementedError

import httpx
from app.providers.base import BaseProvider, ProviderResponse


class OpenAICompatibleProvider(BaseProvider):
    headers: dict[str, str] = {}

    async def generate(self, prompt: str, temperature: float = 0.2, max_tokens: int = 1024) -> ProviderResponse:
        if not self.api_key:
            raise RuntimeError("API key is missing")
        url = (self.base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(url, headers={"Authorization": f"Bearer {self.api_key}"}, json={
                "model": self.model_id,
                "messages": [{"role": "user", "content": prompt}],
                "temperature": temperature,
                "max_tokens": max_tokens,
            })
            response.raise_for_status()
            data = response.json()
        text = data["choices"][0]["message"]["content"]
        usage = data.get("usage") or {}
        return ProviderResponse(
            text=text,
            input_tokens=usage.get("prompt_tokens"),
            output_tokens=usage.get("completion_tokens"),
            usage_reported=bool(usage),
            raw=data,
        )

    async def get_model_info(self) -> dict:
        return {"model_id": self.model_id, "api_format": "openai-compatible"}

    async def validate_connection(self) -> bool:
        if not self.api_key:
            return False
        url = (self.base_url or "https://api.openai.com/v1").rstrip("/") + "/models"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.get(url, headers={"Authorization": f"Bearer {self.api_key}"})
            return response.status_code < 400


class OpenAIProvider(OpenAICompatibleProvider):
    pass


class GroqProvider(OpenAICompatibleProvider):
    def __init__(self, api_key: str, model_id: str, base_url: str | None = None, timeout: float = 60.0):
        super().__init__(api_key, model_id, base_url or "https://api.groq.com/openai/v1", timeout)


class GeminiProvider(BaseProvider):
    async def generate(self, prompt: str, temperature: float = 0.2, max_tokens: int = 1024) -> ProviderResponse:
        if not self.api_key:
            raise RuntimeError("API key is missing")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model_id}:generateContent"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(url, params={"key": self.api_key}, json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
            })
            response.raise_for_status()
            data = response.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        usage = data.get("usageMetadata") or {}
        input_tokens = usage.get("promptTokenCount")
        output_tokens = usage.get("candidatesTokenCount")
        return ProviderResponse(text, input_tokens, output_tokens, bool(usage), data)

    async def get_model_info(self) -> dict:
        return {"model_id": self.model_id, "provider": "gemini"}

    async def validate_connection(self) -> bool:
        if not self.api_key:
            return False
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model_id}"
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.get(url, params={"key": self.api_key})
            return response.status_code < 400


class AnthropicProvider(BaseProvider):
    async def generate(self, prompt: str, temperature: float = 0.2, max_tokens: int = 1024) -> ProviderResponse:
        if not self.api_key:
            raise RuntimeError("API key is missing")
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post("https://api.anthropic.com/v1/messages",
                headers={"x-api-key": self.api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                json={"model": self.model_id, "messages": [{"role": "user", "content": prompt}],
                      "temperature": temperature, "max_tokens": max_tokens})
            response.raise_for_status()
            data = response.json()
        text = "".join(part.get("text", "") for part in data.get("content", []) if part.get("type") == "text")
        usage = data.get("usage") or {}
        input_tokens = usage.get("input_tokens")
        output_tokens = usage.get("output_tokens")
        return ProviderResponse(text, input_tokens, output_tokens, bool(usage), data)

    async def get_model_info(self) -> dict:
        return {"model_id": self.model_id, "provider": "anthropic"}

    async def validate_connection(self) -> bool:
        if not self.api_key:
            return False
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post("https://api.anthropic.com/v1/messages",
                headers={"x-api-key": self.api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                json={"model": self.model_id, "messages": [{"role": "user", "content": "Reply with OK"}],
                      "max_tokens": 1})
            return response.status_code < 400

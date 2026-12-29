from app.providers.adapters import (
    AnthropicProvider,
    GeminiProvider,
    GroqProvider,
    OpenAICompatibleProvider,
    OpenAIProvider,
)
from app.providers.base import BaseProvider, ProviderError, ProviderResponse

SUPPORTED_PROVIDER_TYPES = ("openai", "gemini", "anthropic", "groq", "openai-compatible")

PROVIDER_MODEL_CATALOG = [
    {
        "provider_type": "openai",
        "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o3-mini"],
        "supports_streaming": True,
        "pricing_configurable": True,
    },
    {
        "provider_type": "gemini",
        "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash", "gemini-1.5-flash"],
        "supports_streaming": True,
        "pricing_configurable": True,
    },
    {
        "provider_type": "anthropic",
        "models": ["claude-sonnet-4-20250514", "claude-3-7-sonnet-latest", "claude-3-5-haiku-latest"],
        "supports_streaming": True,
        "pricing_configurable": True,
    },
    {
        "provider_type": "groq",
        "models": ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768"],
        "supports_streaming": True,
        "pricing_configurable": True,
    },
    {
        "provider_type": "openai-compatible",
        "models": ["custom-model"],
        "supports_streaming": True,
        "pricing_configurable": True,
    },
]


def create_provider(
    provider_type: str,
    api_key: str,
    model_id: str,
    base_url: str | None = None,
    timeout: float = 60.0,
    max_retries: int = 2,
) -> BaseProvider:
    classes = {
        "openai": OpenAIProvider,
        "gemini": GeminiProvider,
        "anthropic": AnthropicProvider,
        "groq": GroqProvider,
        "openai-compatible": OpenAICompatibleProvider,
    }
    provider_class = classes.get(provider_type.lower().strip())
    if provider_class is None:
        raise ValueError(f"Unsupported provider type: {provider_type}")
    return provider_class(
        api_key=api_key,
        model_id=model_id,
        base_url=base_url,
        timeout=timeout,
        max_retries=max_retries,
    )


__all__ = [
    "BaseProvider",
    "ProviderError",
    "ProviderResponse",
    "SUPPORTED_PROVIDER_TYPES",
    "PROVIDER_MODEL_CATALOG",
    "create_provider",
]

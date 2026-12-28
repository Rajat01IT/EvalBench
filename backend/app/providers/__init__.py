from app.providers.adapters import OpenAIProvider, GeminiProvider, AnthropicProvider, GroqProvider, OpenAICompatibleProvider


def create_provider(provider_type: str, api_key: str, model_id: str, base_url: str | None = None, timeout: float = 60.0):
    classes = {
        "openai": OpenAIProvider,
        "gemini": GeminiProvider,
        "anthropic": AnthropicProvider,
        "groq": GroqProvider,
        "openai-compatible": OpenAICompatibleProvider,
    }
    provider_class = classes.get(provider_type.lower())
    if provider_class is None:
        raise ValueError(f"Unsupported provider type: {provider_type}")
    return provider_class(api_key=api_key, model_id=model_id, base_url=base_url, timeout=timeout)

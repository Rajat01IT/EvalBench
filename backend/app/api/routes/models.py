from fastapi import APIRouter

router = APIRouter(prefix="/models", tags=["models"])


@router.get("")
def list_models():
    return [
        {"provider_type": "openai", "models": ["gpt-4o-mini"], "pricing_configurable": True},
        {"provider_type": "gemini", "models": ["gemini-1.5-flash"], "pricing_configurable": True},
        {"provider_type": "anthropic", "models": ["claude-3-5-haiku-latest"], "pricing_configurable": True},
        {"provider_type": "groq", "models": ["llama-3.1-8b-instant"], "pricing_configurable": True},
        {"provider_type": "openai-compatible", "models": ["custom-model"], "pricing_configurable": True},
    ]

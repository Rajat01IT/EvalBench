from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.benchmark.engine import lookup_pricing
from app.core.auth import get_current_user
from app.core.crypto import decrypt_secret, encrypt_secret
from app.core.database import get_db
from app.core.logging import get_logger
from app.core.security import sanitize_error, validate_outbound_url
from app.models.entities import Provider, User
from app.providers import SUPPORTED_PROVIDER_TYPES, ProviderError, create_provider

router = APIRouter(prefix="/providers", tags=["providers"])
logger = get_logger("providers")


class ProviderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    provider_type: str
    api_key: str | None = None
    base_url: str | None = None


class ProviderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    api_key: str | None = None
    clear_api_key: bool = False
    base_url: str | None = None
    is_active: bool | None = None


class ValidateRequest(BaseModel):
    provider_id: str


class ProviderTestRequest(BaseModel):
    model_id: str = Field(min_length=1, max_length=255)
    prompt: str = Field(default="Reply with OK and nothing else.", min_length=1, max_length=2000)
    temperature: float = Field(default=0.0, ge=0.0, le=2.0)
    max_tokens: int = Field(default=64, ge=1, le=512)


def _serialize(p: Provider) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "provider_type": p.provider_type,
        "configured": bool(p.api_key_encrypted) or p.provider_type == "openai-compatible",
        "has_api_key": bool(p.api_key_encrypted),
        "active": p.is_active,
        "base_url": p.base_url,
        "created_at": p.created_at.isoformat(),
    }


def _validate_provider_type(provider_type: str) -> str:
    ptype = provider_type.lower().strip()
    if ptype not in SUPPORTED_PROVIDER_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported provider_type '{provider_type}'. Allowed: {', '.join(SUPPORTED_PROVIDER_TYPES)}",
        )
    return ptype


def _validate_optional_base_url(base_url: str | None) -> str | None:
    if not base_url or not base_url.strip():
        return None
    try:
        return validate_outbound_url(base_url.strip())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("")
def create_provider_config(
    payload: ProviderCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ptype = _validate_provider_type(payload.provider_type)
    clean_url = _validate_optional_base_url(payload.base_url)
    existing = db.scalar(
        select(Provider).where(Provider.owner_id == current_user.id, Provider.name == payload.name.strip())
    )
    if existing:
        raise HTTPException(409, "A provider with this name already exists.")
    cleaned_key = payload.api_key.strip() if payload.api_key and payload.api_key.strip() else None
    provider = Provider(
        owner_id=current_user.id,
        name=payload.name.strip(),
        provider_type=ptype,
        api_key_encrypted=encrypt_secret(cleaned_key) if cleaned_key else None,
        base_url=clean_url,
        is_active=True,
    )
    db.add(provider)
    db.commit()
    db.refresh(provider)
    logger.info("provider_created", provider_id=provider.id, provider_type=provider.provider_type, user_id=current_user.id)
    return _serialize(provider)


@router.get("")
def list_providers(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    providers = db.scalars(
        select(Provider)
        .where(Provider.owner_id == current_user.id)
        .order_by(Provider.created_at.desc())
    ).all()
    return [_serialize(p) for p in providers]


@router.patch("/{provider_id}")
def update_provider_config(
    provider_id: str,
    payload: ProviderUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    provider = db.get(Provider, provider_id)
    if not provider or provider.owner_id != current_user.id:
        raise HTTPException(404, "Provider not found.")
    if payload.name is not None:
        dup = db.scalar(
            select(Provider).where(
                Provider.owner_id == current_user.id,
                Provider.name == payload.name.strip(),
                Provider.id != provider.id,
            )
        )
        if dup:
            raise HTTPException(409, "A provider with this name already exists.")
        provider.name = payload.name.strip()
    if payload.clear_api_key:
        provider.api_key_encrypted = None
    elif payload.api_key is not None and payload.api_key.strip():
        provider.api_key_encrypted = encrypt_secret(payload.api_key.strip())
    if payload.base_url is not None:
        provider.base_url = _validate_optional_base_url(payload.base_url)
    if payload.is_active is not None:
        provider.is_active = payload.is_active
    db.commit()
    db.refresh(provider)
    logger.info("provider_updated", provider_id=provider.id, user_id=current_user.id)
    return _serialize(provider)


@router.delete("/{provider_id}")
def delete_provider_config(
    provider_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    provider = db.get(Provider, provider_id)
    if not provider or provider.owner_id != current_user.id:
        raise HTTPException(404, "Provider not found.")
    db.delete(provider)
    db.commit()
    logger.info("provider_deleted", provider_id=provider_id, user_id=current_user.id)
    return {"deleted": True}


@router.post("/validate")
async def validate_provider(
    payload: ValidateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    provider = db.get(Provider, payload.provider_id)
    if not provider or provider.owner_id != current_user.id:
        raise HTTPException(404, "Provider not found.")
    raw_key = decrypt_secret(provider.api_key_encrypted) if provider.api_key_encrypted else ""
    if provider.provider_type != "openai-compatible" and not raw_key:
        return {"valid": False, "error": "API key is missing."}
    adapter = create_provider(
        provider.provider_type,
        raw_key,
        model_id="",  # Model-list validation never uses hardcoded 'test' model IDs
        base_url=provider.base_url,
    )
    try:
        valid, error = await adapter.validate_connection()
        return {
            "valid": valid,
            "error": sanitize_error(error, extra_secrets=[raw_key] if raw_key else None) if error else None,
        }
    except Exception as exc:
        return {
            "valid": False,
            "error": sanitize_error(exc, extra_secrets=[raw_key] if raw_key else None),
        }


@router.get("/{provider_id}/models")
async def discover_provider_models(
    provider_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Free, read-only model discovery directly from the provider's /models endpoint."""
    provider = db.get(Provider, provider_id)
    if not provider or provider.owner_id != current_user.id:
        raise HTTPException(404, "Provider not found.")
    raw_key = decrypt_secret(provider.api_key_encrypted) if provider.api_key_encrypted else ""
    if provider.provider_type != "openai-compatible" and not raw_key:
        raise HTTPException(422, "API key is missing.")
    adapter = create_provider(
        provider.provider_type,
        raw_key,
        model_id="",
        base_url=provider.base_url,
    )
    try:
        models = await adapter.list_models()
        return {"provider_id": provider.id, "provider_type": provider.provider_type, "models": models, "count": len(models)}
    except ProviderError as exc:
        raise HTTPException(502, sanitize_error(exc, extra_secrets=[raw_key] if raw_key else None)) from exc
    except Exception as exc:
        raise HTTPException(502, sanitize_error(exc, extra_secrets=[raw_key] if raw_key else None)) from exc


@router.post("/{provider_id}/test")
async def test_provider_request(
    provider_id: str,
    payload: ProviderTestRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Explicit user-triggered single test request. Never auto-invoked by validation or startup."""
    provider = db.get(Provider, provider_id)
    if not provider or provider.owner_id != current_user.id:
        raise HTTPException(404, "Provider not found.")
    raw_key = decrypt_secret(provider.api_key_encrypted) if provider.api_key_encrypted else ""
    if provider.provider_type != "openai-compatible" and not raw_key:
        return {"success": False, "error_type": "auth", "error": "API key is missing."}

    adapter = create_provider(
        provider.provider_type,
        raw_key,
        model_id=payload.model_id.strip(),
        base_url=provider.base_url,
        timeout=30.0,
        max_retries=1,
    )
    pricing = lookup_pricing(db, current_user.id, provider.provider_type, payload.model_id.strip())
    secrets = [raw_key] if raw_key else []
    try:
        resp = await adapter.generate(
            payload.prompt,
            temperature=payload.temperature,
            max_tokens=payload.max_tokens,
        )
        cost = None
        cost_known = False
        currency = pricing.currency if pricing else "USD"
        if pricing and resp.input_tokens is not None and resp.output_tokens is not None:
            cost = adapter.estimate_cost(
                resp.input_tokens,
                resp.output_tokens,
                pricing.input_price_per_million,
                pricing.output_price_per_million,
            )
            cost_known = cost is not None
        return {
            "success": True,
            "provider_type": provider.provider_type,
            "model_id": payload.model_id.strip(),
            "response_text": resp.text,
            "latency_ms": resp.latency_ms,
            "input_tokens": resp.input_tokens,
            "output_tokens": resp.output_tokens,
            "total_tokens": (resp.input_tokens + resp.output_tokens) if (resp.input_tokens is not None and resp.output_tokens is not None) else None,
            "usage_reported": resp.usage_reported,
            "estimated_cost": cost,
            "cost_known": cost_known,
            "currency": currency,
            "cost_label": f"{cost:.6f} {currency}" if cost is not None else "Pricing unavailable",
            "retry_count": resp.retry_count,
            "error": None,
            "error_type": None,
        }
    except ProviderError as exc:
        return {
            "success": False,
            "provider_type": provider.provider_type,
            "model_id": payload.model_id.strip(),
            "error_type": exc.error_type,
            "error": sanitize_error(exc, extra_secrets=secrets),
        }
    except Exception as exc:
        return {
            "success": False,
            "provider_type": provider.provider_type,
            "model_id": payload.model_id.strip(),
            "error_type": "provider_error",
            "error": sanitize_error(exc, extra_secrets=secrets),
        }

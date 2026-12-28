from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from pydantic import BaseModel
from app.core.database import get_db
from app.core.crypto import encrypt_secret, decrypt_secret
from app.models.entities import Provider, ModelConfiguration
from app.providers import create_provider

router = APIRouter(prefix="/providers", tags=["providers"])


class ProviderCreate(BaseModel):
    name: str
    provider_type: str
    api_key: str | None = None
    base_url: str | None = None


class ValidateRequest(BaseModel):
    provider_id: str


@router.post("")
def create_provider_config(payload: ProviderCreate, db: Session = Depends(get_db)):
    existing = db.scalar(select(Provider).where(Provider.name == payload.name))
    if existing:
        raise HTTPException(409, "A provider with this name already exists")
    provider = Provider(
        name=payload.name,
        provider_type=payload.provider_type.lower(),
        api_key_encrypted=encrypt_secret(payload.api_key) if payload.api_key else None,
        base_url=payload.base_url,
    )
    db.add(provider)
    db.commit()
    db.refresh(provider)
    return {"id": provider.id, "name": provider.name, "provider_type": provider.provider_type, "configured": bool(provider.api_key_encrypted)}


@router.get("")
def list_providers(db: Session = Depends(get_db)):
    providers = db.scalars(select(Provider)).all()
    return [{"id": p.id, "name": p.name, "provider_type": p.provider_type,
             "configured": bool(p.api_key_encrypted), "active": p.is_active,
             "base_url": p.base_url} for p in providers]


@router.post("/validate")
async def validate_provider(payload: ValidateRequest, db: Session = Depends(get_db)):
    provider = db.get(Provider, payload.provider_id)
    if not provider:
        raise HTTPException(404, "Provider not found")
    if not provider.api_key_encrypted:
        return {"valid": False, "error": "API key is missing"}
    adapter = create_provider(provider.provider_type, decrypt_secret(provider.api_key_encrypted),
                              "test", provider.base_url)
    try:
        valid = await adapter.validate_connection()
        return {"valid": valid, "error": None if valid else "Connection validation failed"}
    except Exception as exc:
        return {"valid": False, "error": str(exc)}

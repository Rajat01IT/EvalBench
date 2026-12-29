from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.database import get_db
from app.models.entities import PricingRecord, User
from app.providers import SUPPORTED_PROVIDER_TYPES

router = APIRouter(prefix="/pricing", tags=["pricing"])


class PricingCreate(BaseModel):
    provider_type: str
    model_id: str = Field(min_length=1, max_length=255)
    input_price_per_million: float = Field(ge=0.0)
    output_price_per_million: float = Field(ge=0.0)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    effective_date: str = Field(min_length=4, max_length=30)
    source: str = Field(min_length=1, max_length=500)
    version: str = Field(default="1.0", max_length=50)


class PricingUpdate(BaseModel):
    input_price_per_million: float | None = Field(default=None, ge=0.0)
    output_price_per_million: float | None = Field(default=None, ge=0.0)
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    effective_date: str | None = Field(default=None, min_length=4, max_length=30)
    source: str | None = Field(default=None, min_length=1, max_length=500)


def _serialize(r: PricingRecord, user_id: str) -> dict:
    return {
        "id": r.id,
        "provider_type": r.provider_type,
        "model_id": r.model_id,
        "input_price_per_million": r.input_price_per_million,
        "output_price_per_million": r.output_price_per_million,
        "currency": r.currency,
        "effective_date": r.effective_date,
        "source": r.source,
        "version": r.version,
        "scope": "global" if r.owner_id is None else "custom",
        "editable": r.owner_id == user_id,
    }


@router.get("")
def list_pricing(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(PricingRecord)
        .where(or_(PricingRecord.owner_id.is_(None), PricingRecord.owner_id == current_user.id))
        .order_by(PricingRecord.provider_type.asc(), PricingRecord.model_id.asc(), PricingRecord.effective_date.desc())
    ).all()
    return [_serialize(r, current_user.id) for r in rows]


@router.post("")
def create_pricing(
    payload: PricingCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ptype = payload.provider_type.lower().strip()
    if ptype not in SUPPORTED_PROVIDER_TYPES:
        raise HTTPException(422, f"Unsupported provider_type: {payload.provider_type}")
    record = PricingRecord(
        owner_id=current_user.id,
        provider_type=ptype,
        model_id=payload.model_id.strip(),
        input_price_per_million=payload.input_price_per_million,
        output_price_per_million=payload.output_price_per_million,
        currency=payload.currency.upper().strip(),
        effective_date=payload.effective_date.strip(),
        source=payload.source.strip(),
        version=payload.version.strip(),
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return _serialize(record, current_user.id)


@router.patch("/{pricing_id}")
def update_pricing(
    pricing_id: str,
    payload: PricingUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = db.get(PricingRecord, pricing_id)
    if not record or record.owner_id != current_user.id:
        raise HTTPException(404, "Custom pricing record not found.")
    if payload.input_price_per_million is not None:
        record.input_price_per_million = payload.input_price_per_million
    if payload.output_price_per_million is not None:
        record.output_price_per_million = payload.output_price_per_million
    if payload.currency is not None:
        record.currency = payload.currency.upper().strip()
    if payload.effective_date is not None:
        record.effective_date = payload.effective_date.strip()
    if payload.source is not None:
        record.source = payload.source.strip()
    db.commit()
    db.refresh(record)
    return _serialize(record, current_user.id)


@router.delete("/{pricing_id}")
def delete_pricing(
    pricing_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = db.get(PricingRecord, pricing_id)
    if not record or record.owner_id != current_user.id:
        raise HTTPException(404, "Custom pricing record not found.")
    db.delete(record)
    db.commit()
    return {"deleted": True}

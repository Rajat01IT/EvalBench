from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.crypto import encrypt_secret
from app.core.database import get_db
from app.core.security import validate_outbound_url
from app.models.entities import User, Webhook

router = APIRouter(prefix="/webhooks", tags=["webhooks"])
ALLOWED_EVENTS = {"benchmark.completed", "benchmark.failed", "benchmark.cancelled"}


class WebhookCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    url: str = Field(min_length=8, max_length=500)
    secret: str | None = Field(default=None, max_length=255)
    events: list[str] = Field(default_factory=lambda: ["benchmark.completed", "benchmark.failed"])


class WebhookUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    url: str | None = Field(default=None, min_length=8, max_length=500)
    is_active: bool | None = None
    events: list[str] | None = None


def _serialize(w: Webhook) -> dict:
    return {
        "id": w.id,
        "name": w.name,
        "url": w.url,
        "has_secret": bool(w.secret_encrypted),
        "events": w.events,
        "is_active": w.is_active,
        "last_status_code": w.last_status_code,
        "last_triggered_at": w.last_triggered_at.isoformat() if w.last_triggered_at else None,
        "created_at": w.created_at.isoformat(),
    }


@router.get("")
def list_webhooks(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(Webhook).where(Webhook.owner_id == current_user.id).order_by(Webhook.created_at.desc())
    ).all()
    return [_serialize(r) for r in rows]


@router.post("")
def create_webhook(
    payload: WebhookCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        safe_url = validate_outbound_url(payload.url)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    events = [e for e in payload.events if e in ALLOWED_EVENTS]
    if not events:
        raise HTTPException(422, f"Select at least one valid event: {', '.join(sorted(ALLOWED_EVENTS))}")
    record = Webhook(
        owner_id=current_user.id,
        name=payload.name.strip(),
        url=safe_url,
        secret_encrypted=encrypt_secret(payload.secret) if payload.secret and payload.secret.strip() else None,
        events=events,
        is_active=True,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return _serialize(record)


@router.patch("/{webhook_id}")
def update_webhook(
    webhook_id: str,
    payload: WebhookUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = db.get(Webhook, webhook_id)
    if not record or record.owner_id != current_user.id:
        raise HTTPException(404, "Webhook not found.")
    if payload.url is not None:
        try:
            record.url = validate_outbound_url(payload.url)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    if payload.name is not None:
        record.name = payload.name.strip()
    if payload.is_active is not None:
        record.is_active = payload.is_active
    if payload.events is not None:
        events = [e for e in payload.events if e in ALLOWED_EVENTS]
        if not events:
            raise HTTPException(422, "At least one valid event is required.")
        record.events = events
    db.commit()
    db.refresh(record)
    return _serialize(record)


@router.delete("/{webhook_id}")
def delete_webhook(
    webhook_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = db.get(Webhook, webhook_id)
    if not record or record.owner_id != current_user.id:
        raise HTTPException(404, "Webhook not found.")
    db.delete(record)
    db.commit()
    return {"deleted": True}

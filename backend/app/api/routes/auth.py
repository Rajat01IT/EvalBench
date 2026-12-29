from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    generate_api_token,
    hash_password,
    verify_password,
)
from app.models.entities import ApiToken, User

router = APIRouter(prefix="/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str
    password: str


class TokenCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    expires_days: int | None = Field(default=90, ge=1, le=365)


def _normalize_email(email: str) -> str:
    cleaned = email.strip().lower()
    if "@" not in cleaned or "." not in cleaned.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please provide a valid email address.")
    return cleaned


def _set_auth_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key="llmb_access_token",
        value=token,
        httponly=True,
        secure=settings.is_production,
        samesite="lax",
        max_age=settings.jwt_expire_minutes * 60,
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, response: Response, db: Session = Depends(get_db)):
    email = _normalize_email(payload.email)
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    user = User(
        email=email,
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email)
    _set_auth_cookie(response, token)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "display_name": user.display_name},
    }


@router.post("/login")
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    email = _normalize_email(payload.email)
    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is disabled.")
    token = create_access_token(user.id, user.email)
    _set_auth_cookie(response, token)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "display_name": user.display_name},
    }


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("llmb_access_token")
    return {"logged_out": True}


@router.get("/me")
def me(current_user: User = Depends(get_current_user)):
    return {
        "id": current_user.id,
        "email": current_user.email,
        "display_name": current_user.display_name,
        "created_at": current_user.created_at.isoformat(),
    }


@router.get("/tokens")
def list_tokens(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tokens = db.scalars(
        select(ApiToken)
        .where(ApiToken.user_id == current_user.id)
        .order_by(ApiToken.created_at.desc())
    ).all()
    return [
        {
            "id": t.id,
            "name": t.name,
            "token_prefix": t.token_prefix,
            "is_active": t.is_active,
            "last_used_at": t.last_used_at.isoformat() if t.last_used_at else None,
            "expires_at": t.expires_at.isoformat() if t.expires_at else None,
            "created_at": t.created_at.isoformat(),
        }
        for t in tokens
    ]


@router.post("/tokens", status_code=status.HTTP_201_CREATED)
def create_token(
    payload: TokenCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw_token, prefix, token_hash = generate_api_token()
    expires_at = (
        datetime.now(timezone.utc) + timedelta(days=payload.expires_days)
        if payload.expires_days
        else None
    )
    record = ApiToken(
        user_id=current_user.id,
        name=payload.name.strip(),
        token_prefix=prefix,
        token_hash=token_hash,
        expires_at=expires_at,
        is_active=True,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return {
        "id": record.id,
        "name": record.name,
        "token_prefix": record.token_prefix,
        "token": raw_token,  # Shown ONCE on creation
        "expires_at": record.expires_at.isoformat() if record.expires_at else None,
        "note": "Copy this token now. It will not be shown again.",
    }


@router.delete("/tokens/{token_id}")
def revoke_token(
    token_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    token = db.get(ApiToken, token_id)
    if not token or token.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="API token not found.")
    db.delete(token)
    db.commit()
    return {"deleted": True}

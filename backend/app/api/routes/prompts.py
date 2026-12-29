from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.database import get_db
from app.models.entities import PromptTemplate, User

router = APIRouter(prefix="/prompts", tags=["prompts"])


class PromptCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    description: str | None = None
    system_prompt: str | None = None
    user_template: str = Field(default="{input}", min_length=1)


def _serialize(p: PromptTemplate) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "system_prompt": p.system_prompt,
        "user_template": p.user_template,
        "version": p.version,
        "parent_id": p.parent_id,
        "created_at": p.created_at.isoformat(),
    }


@router.get("")
def list_prompts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(PromptTemplate)
        .where(PromptTemplate.owner_id == current_user.id)
        .order_by(PromptTemplate.name.asc(), PromptTemplate.version.desc())
    ).all()
    return [_serialize(r) for r in rows]


@router.post("")
def create_prompt(
    payload: PromptCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    name = payload.name.strip()
    max_ver = db.scalar(
        select(func.max(PromptTemplate.version)).where(
            PromptTemplate.owner_id == current_user.id,
            PromptTemplate.name == name,
        )
    )
    parent = None
    if max_ver is not None:
        parent = db.scalar(
            select(PromptTemplate).where(
                PromptTemplate.owner_id == current_user.id,
                PromptTemplate.name == name,
                PromptTemplate.version == max_ver,
            )
        )
    record = PromptTemplate(
        owner_id=current_user.id,
        name=name,
        description=payload.description,
        system_prompt=payload.system_prompt,
        user_template=payload.user_template,
        version=(max_ver or 0) + 1,
        parent_id=parent.id if parent else None,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return _serialize(record)


@router.delete("/{prompt_id}")
def delete_prompt(
    prompt_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = db.get(PromptTemplate, prompt_id)
    if not record or record.owner_id != current_user.id:
        raise HTTPException(404, "Prompt template not found.")
    db.delete(record)
    db.commit()
    return {"deleted": True}

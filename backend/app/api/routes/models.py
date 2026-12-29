from fastapi import APIRouter

from app.providers import PROVIDER_MODEL_CATALOG

router = APIRouter(prefix="/models", tags=["models"])


@router.get("")
def list_models():
    return PROVIDER_MODEL_CATALOG

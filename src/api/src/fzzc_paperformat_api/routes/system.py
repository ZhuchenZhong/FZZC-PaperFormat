from fzzc_paperformat_engine.config import settings
from fzzc_paperformat_engine.selfcheck.checker import PAPER_TYPES, RULE_VERSION
from fastapi import APIRouter

router = APIRouter(tags=["system"])


@router.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "version": settings.API_VERSION,
        "standard": RULE_VERSION,
    }


@router.get("/system/summary")
def system_summary() -> dict:
    return {
        "backend": {
            "python": "3.11",
            "api_title": settings.API_TITLE,
            "standard": RULE_VERSION,
            "paper_types": PAPER_TYPES,
        },
        "scope": "zhicheng-2027",
    }

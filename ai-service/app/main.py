import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import analysis, estimation, health, ocr
from app.config import settings
from app.middleware import RequestIdMiddleware

_is_prod = (
    os.getenv("APP_ENV", "").lower() == "prod"
    or os.getenv("ENVIRONMENT", "").lower() == "prod"
    or os.getenv("RENDER", "").lower() == "true"
)
if _is_prod and (not settings.AI_SERVICE_KEY or settings.AI_SERVICE_KEY.strip() == "dev-service-key"):
    raise RuntimeError("AI_SERVICE_KEY must be set to a non-default secret in production")

app = FastAPI(title="PhysiqO AI Service", version=settings.VERSION)

app.add_middleware(RequestIdMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router, prefix="/api/v1", tags=["Health"])
app.include_router(ocr.router, prefix="/api/v1/ocr", tags=["OCR"])
app.include_router(analysis.router, prefix="/api/v1/analysis", tags=["Analysis"])
app.include_router(estimation.router, prefix="/api/v1/estimation", tags=["Estimation"])


@app.get("/health")
def health_check():
    return {"status": "ok", "service": settings.SERVICE_NAME, "version": settings.VERSION}

from fastapi import APIRouter, Depends, HTTPException

from app.core.provider_factory import get_provider
from app.dependencies import verify_service_key
from app.pipelines.analysis.progress import ProgressAnalysisPipeline
from app.schemas.analysis import ProgressAnalysisRequest, ProgressAnalysisResponse
from app.schemas.common import StructuredResponse

router = APIRouter()


@router.post("/progress", response_model=StructuredResponse[ProgressAnalysisResponse])
async def analyze_progress(
    request: ProgressAnalysisRequest,
    _: str = Depends(verify_service_key),
):
    try:
        provider, model_name, _ = get_provider()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    pipeline = ProgressAnalysisPipeline(provider, model_name=model_name)
    result = await pipeline.analyze(request)

    if result.error_message:
        raise HTTPException(status_code=502, detail=result.error_message)

    return result

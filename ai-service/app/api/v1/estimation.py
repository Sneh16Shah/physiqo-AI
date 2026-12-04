from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.core.provider_factory import get_provider
from app.dependencies import verify_service_key
from app.pipelines.nutrition.meal_estimator import MealEstimatorPipeline
from app.schemas.common import StructuredResponse
from app.schemas.nutrition import MealEstimationResponse

router = APIRouter()

MAX_IMAGE_BYTES = 15 * 1024 * 1024


@router.post("/meal", response_model=StructuredResponse[MealEstimationResponse])
async def estimate_meal(
    file: UploadFile = File(...),
    _: str = Depends(verify_service_key),
):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded image exceeds 15 MB limit")

    try:
        provider, model_name, _ = get_provider()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    pipeline = MealEstimatorPipeline(provider, model_name=model_name)
    result = await pipeline.estimate(image_bytes, mime_type=file.content_type)

    if result.error_message:
        status_code = 422 if "Invalid or unsupported image" in result.error_message else 502
        raise HTTPException(status_code=status_code, detail=result.error_message)

    return result

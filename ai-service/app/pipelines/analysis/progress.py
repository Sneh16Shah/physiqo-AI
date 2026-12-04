import json
from typing import Optional

from app.core.ai_provider import AIProvider
from app.core.confidence import calculate_confidence_category
from app.schemas.analysis import ProgressAnalysisRequest, ProgressAnalysisResponse
from app.schemas.common import StructuredResponse


class ProgressAnalysisPipeline:
    def __init__(self, provider: AIProvider, model_name: Optional[str] = None):
        self.provider = provider
        self.model_name = model_name or "gpt-4o"

    async def analyze(
        self, request: ProgressAnalysisRequest
    ) -> StructuredResponse[ProgressAnalysisResponse]:
        try:
            prompt = (
                f"Analyze these fitness and body composition metrics over the last {request.timeframe_days} days "
                f"for user {request.user_id}: {json.dumps(request.metrics)}"
            )
            system_prompt = (
                "You are a professional fitness and health data analyst. "
                "Provide actionable insights and recommendations based strictly on the user's data."
            )

            result = await self.provider.extract_structured(
                model_name=self.model_name,
                prompt=prompt,
                response_model=ProgressAnalysisResponse,
                system_prompt=system_prompt,
            )

            category = calculate_confidence_category(result.confidence_score)

            return StructuredResponse(
                data=result,
                confidence_score=result.confidence_score,
                confidence_category=category,
            )
        except Exception as e:
            return StructuredResponse(
                confidence_score=0.0,
                confidence_category="rejected",
                error_message=str(e),
            )

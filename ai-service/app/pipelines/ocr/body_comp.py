import asyncio
import logging
import time
from typing import Optional

from app.core.ai_provider import AIProvider
from app.core.confidence import calculate_confidence_category
from app.core.pricing import estimate_cost_usd
from app.core.provider_factory import get_provider
from app.schemas.common import StructuredResponse
from app.schemas.ocr import BodyCompositionExtractionResponse, BodyCompositionMeasurementExtracted
from .preprocessor import ImagePreprocessor

logger = logging.getLogger(__name__)


def _has_core_metrics(m: BodyCompositionMeasurementExtracted) -> bool:
    has_fat = m.body_fat_percentage is not None or m.body_fat_kg is not None
    return m.weight_kg is not None and m.skeletal_muscle_mass_kg is not None and has_fat


class BodyCompOCRPipeline:
    def __init__(
        self,
        provider: Optional[AIProvider] = None,
        model_name: Optional[str] = None,
        provider_name: Optional[str] = None,
    ):
        self.model_name = model_name
        self.provider_name = provider_name
        self.provider = provider
        if self.provider is None:
            try:
                resolved_provider, resolved_model, resolved_name = get_provider()
                self.provider = resolved_provider
                if not self.model_name:
                    self.model_name = resolved_model
                if not self.provider_name:
                    self.provider_name = resolved_name
                logger.info(f"Using '{resolved_name}' provider for BodyComp OCR (model: {self.model_name})")
            except RuntimeError as exc:
                logger.error(str(exc))

    async def extract(
        self, image_bytes: bytes, mime_type: str = "image/jpeg"
    ) -> StructuredResponse[BodyCompositionExtractionResponse]:
        started = time.perf_counter()
        if not self.provider:
            empty = BodyCompositionExtractionResponse(
                measurement=BodyCompositionMeasurementExtracted(), confidence=0.0
            )
            return StructuredResponse(
                data=empty,
                confidence_score=0.0,
                confidence_category="rejected",
                error_message="No AI provider configured. Set NVIDIA_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, or HF_TOKEN.",
            )

        try:
            processed_bytes = ImagePreprocessor.process(image_bytes)
        except ValueError as exc:
            logger.error(f"Invalid image for OCR extraction: {exc}")
            empty = BodyCompositionExtractionResponse(
                measurement=BodyCompositionMeasurementExtracted(), confidence=0.0
            )
            return StructuredResponse(
                data=empty,
                confidence_score=0.0,
                confidence_category="rejected",
                error_message=str(exc),
            )

        # ImagePreprocessor always re-encodes to JPEG
        processed_mime = "image/jpeg"

        prompt = (
            "Extract body composition measurements from this scale / monitor display image.\n\n"
            "STRICT EXTRACTION RULES (PREVENT HALLUCINATION):\n"
            "1. ONLY extract metrics that are EXPLICITLY labeled on the screen image.\n"
            "2. IF A METRIC IS NOT LABELED ON THIS SCREEN, YOU MUST LEAVE IT AS NULL. DO NOT GUESS, ESTIMATE, OR CALCULATE MISSING VALUES.\n"
            "3. IMPEDANCE TABLE WARNING: Numbers in tables labeled 'Impedance', '20kHz', '50kHz', '100kHz', 'RA', 'LA', 'TR', 'RL', 'LL' are bioelectrical impedance values (Ohms). DO NOT extract or map impedance numbers (e.g. 21.2, 513, 628) as BMI, Body Fat, Muscle, Protein, or Water!\n"
            "4. TARGET WEIGHT vs MEASURED WEIGHT: 'Target weight' (e.g. 70.0 kg) is target_weight_kg. DO NOT map 'Target weight' to current measured body weight (weight_kg). Only map to weight_kg if labeled 'Weight' or 'Body Weight'.\n"
            "5. HEIGHT: If the screen header shows 'Height' (e.g. '171cm'), extract it as height_cm. DO NOT confuse height with weight.\n"
            "6. EXACT DISAMBIGUATION:\n"
            "   - 'Body fat rate %' or 'Body fat %' -> body_fat_percentage (e.g. 20.7%).\n"
            "   - 'BMI (kg/m²)' -> bmi (e.g. 24.6). DO NOT confuse BMI with Body Fat Rate %.\n"
            "   - 'Basic metabolic' or 'BMR' -> bmr_kcal (e.g. 1697).\n"
            "   - 'Health assess-ment score' or 'Health score' -> health_score (e.g. 88).\n"
            "   - 'Weight Control' -> weight_control_kg (e.g. -2.2).\n"
            "   - 'Fat Control' -> fat_control_kg (e.g. -2.2).\n"
            "   - 'Muscle Control' -> muscle_control_kg (e.g. 0.0).\n\n"
            "Extract values for visible parameters only:"
        )
        system_prompt = (
            "You are a medical OCR specialist. Extract body composition scale screen numbers strictly and accurately. "
            "Never hallucinate or invent missing fields. Leave any unlabeled parameter as null."
        )

        errors: list[str] = []
        prompt_tokens_total = 0
        completion_tokens_total = 0
        has_token_usage = False
        effective_model = self.model_name

        async def _extract_candidate(label: str, img_candidate: bytes):
            nonlocal prompt_tokens_total, completion_tokens_total, has_token_usage, effective_model
            try:
                res = await self.provider.extract_structured(
                    model_name=self.model_name or "",
                    prompt=prompt,
                    response_model=BodyCompositionExtractionResponse,
                    image_bytes=img_candidate,
                    image_mime_type=processed_mime,
                    system_prompt=system_prompt,
                )
                usage = getattr(self.provider, "last_usage", None)
                if isinstance(usage, dict):
                    pt = usage.get("prompt_tokens")
                    ct = usage.get("completion_tokens")
                    if usage.get("model"):
                        effective_model = usage["model"]
                    if isinstance(pt, int) and isinstance(ct, int):
                        prompt_tokens_total += pt
                        completion_tokens_total += ct
                        has_token_usage = True
                return label, res
            except Exception as exc:
                logger.warning(f"Orientation attempt '{label}' error: {exc}")
                errors.append(f"{label}: {exc}")
                return label, None

        # Run original orientation first so correctly oriented scans don't pay 4x LLM calls
        orig_label, orig_result = await _extract_candidate("original", processed_bytes)
        candidates_results = [(orig_label, orig_result)]

        orig_count = (
            len(orig_result.measurement.model_dump(exclude_none=True))
            if orig_result and orig_result.measurement
            else 0
        )

        needs_rotation = True
        if orig_result and orig_result.measurement:
            if _has_core_metrics(orig_result.measurement) or (
                orig_count >= 5 and orig_result.confidence >= 0.70
            ):
                needs_rotation = False

        if needs_rotation:
            logger.info(
                f"Original orientation yielded {orig_count} metrics; trying rotated candidates"
            )
            rotated = [
                ("rotated_90_cw", ImagePreprocessor.rotate(processed_bytes, 90)),
                ("rotated_270_cw", ImagePreprocessor.rotate(processed_bytes, 270)),
                ("rotated_180_cw", ImagePreprocessor.rotate(processed_bytes, 180)),
            ]
            rot_results = await asyncio.gather(
                *(_extract_candidate(label, img) for label, img in rotated)
            )
            candidates_results.extend(rot_results)

        best_result = None
        best_metric_count = -1
        best_label = ""

        for label, result in candidates_results:
            if result and result.measurement:
                dumped = result.measurement.model_dump(exclude_none=True)
                metric_count = len(dumped)
                logger.info(
                    f"Orientation attempt '{label}' extracted {metric_count} metrics: {dumped}"
                )
                if metric_count > best_metric_count:
                    best_metric_count = metric_count
                    best_result = result
                    best_label = label

        latency_ms = int(round((time.perf_counter() - started) * 1000))
        orientation_attempts = len(candidates_results)
        prompt_tokens_out = prompt_tokens_total if has_token_usage else None
        completion_tokens_out = completion_tokens_total if has_token_usage else None
        estimated_cost = estimate_cost_usd(
            effective_model, prompt_tokens_out, completion_tokens_out
        )
        telemetry = {
            "provider": self.provider_name or type(self.provider).__name__,
            "model": effective_model,
            "latencyMs": latency_ms,
            "orientationAttempts": orientation_attempts,
            "selectedOrientation": best_label or None,
            "promptTokens": prompt_tokens_out,
            "completionTokens": completion_tokens_out,
            "estimatedCostUsd": estimated_cost,
        }

        if best_result and best_metric_count > 0:
            category = calculate_confidence_category(best_result.confidence)
            logger.info(
                f"AI extraction selected best candidate ({best_label}): {best_metric_count} metrics extracted "
                f"[latencyMs={latency_ms}, attempts={orientation_attempts}, costUsd={estimated_cost}]"
            )
            return StructuredResponse(
                data=best_result,
                confidence_score=best_result.confidence,
                confidence_category=category,
                telemetry=telemetry,
            )

        empty = BodyCompositionExtractionResponse(
            measurement=BodyCompositionMeasurementExtracted(), confidence=0.0
        )
        detail_msg = (
            f"AI extraction failed to extract body composition metrics from image ({errors[0]})"
            if errors
            else "AI extraction failed to extract body composition metrics from image"
        )
        return StructuredResponse(
            data=empty,
            confidence_score=0.0,
            confidence_category="rejected",
            error_message=detail_msg,
            telemetry=telemetry,
        )

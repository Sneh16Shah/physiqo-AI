from typing import Type, TypeVar, Any, Dict, List, Optional
from pydantic import BaseModel
import google.generativeai as genai
from app.config import settings
from .ai_provider import AIProvider
from .nvidia_provider import normalize_ocr_response
import os
import json
import logging

logger = logging.getLogger(__name__)

T = TypeVar('T', bound=BaseModel)

class GeminiProvider(AIProvider):
    def __init__(self, api_key: str = None):
        api_key = api_key or settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY")
        genai.configure(api_key=api_key)
        self.last_usage: Optional[Dict[str, Any]] = None

    async def extract_structured(
        self,
        model_name: str,
        prompt: str,
        response_model: Type[T],
        image_bytes: Optional[bytes] = None,
        image_mime_type: Optional[str] = None,
        system_prompt: Optional[str] = None
    ) -> T:
        schema_json = json.dumps(response_model.model_json_schema(), indent=2)

        structured_prompt = (
            f"{prompt}\n\n"
            f"Respond ONLY with a valid JSON object matching this exact JSON Schema:\n"
            f"{schema_json}\n\n"
            f"Do not include any markdown formatting, code fences, or explanation."
        )

        contents: List[Any] = [structured_prompt]
        if image_bytes and image_mime_type:
            contents.append({
                "mime_type": image_mime_type,
                "data": image_bytes
            })

        logger.info(f"Calling Gemini model '{model_name}' with {len(image_bytes) if image_bytes else 0} image bytes")

        candidate_models = [model_name]
        if model_name == "gemini-2.0-flash":
            candidate_models.append("gemini-2.5-flash")

        last_exc: Optional[Exception] = None
        raw_text = ""
        self.last_usage = None
        for candidate in candidate_models:
            try:
                model = genai.GenerativeModel(
                    candidate,
                    system_instruction=system_prompt
                )
                response = await model.generate_content_async(
                    contents,
                    generation_config=genai.GenerationConfig(
                        response_mime_type="application/json",
                    )
                )
                raw_text = response.text or ""
                usage = getattr(response, "usage_metadata", None)
                if usage is not None:
                    self.last_usage = {
                        "model": candidate,
                        "prompt_tokens": getattr(usage, "prompt_token_count", None),
                        "completion_tokens": getattr(usage, "candidates_token_count", None),
                    }
                else:
                    self.last_usage = {"model": candidate, "prompt_tokens": None, "completion_tokens": None}
                last_exc = None
                break
            except Exception as exc:
                last_exc = exc
                logger.warning(f"Gemini model '{candidate}' call failed: {exc}")

        if last_exc is not None:
            raise last_exc

        logger.info(f"Gemini raw response text: {raw_text[:500] if raw_text else 'EMPTY'}")

        if not raw_text:
            raise ValueError("Gemini returned an empty or blocked response")

        cleaned = raw_text.strip()
        if cleaned.startswith("```"):
            lines = cleaned.splitlines()
            if lines and lines[0].startswith("```"):
                lines = lines[1:]
            if lines and lines[-1].strip() == "```":
                lines = lines[:-1]
            cleaned = "\n".join(lines).strip()

        try:
            data = json.loads(cleaned)
            if response_model.__name__ == "BodyCompositionExtractionResponse":
                data = normalize_ocr_response(data)
            return response_model.model_validate(data)
        except Exception as e:
            logger.error(f"Failed to parse gemini response: {e}. Raw text: {raw_text[:500]}")
            raise Exception(f"Failed to parse gemini response: {e}")

    async def analyze(
        self,
        model_name: str,
        prompt: str,
        system_prompt: Optional[str] = None
    ) -> str:
        model = genai.GenerativeModel(
            model_name,
            system_instruction=system_prompt
        )
        response = await model.generate_content_async(prompt)
        return response.text or ""

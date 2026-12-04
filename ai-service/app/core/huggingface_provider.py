from typing import Type, TypeVar, Optional
from pydantic import BaseModel
from app.config import settings
from .ai_provider import AIProvider
import base64
import httpx
import json
import logging
import os
import re

logger = logging.getLogger(__name__)

T = TypeVar('T', bound=BaseModel)


class HuggingFaceProvider(AIProvider):
    """Vision provider using HuggingFace Inference API (free, OpenAI-compatible)."""

    def __init__(self, api_key: str = None):
        self.api_key = (
            api_key
            or settings.HF_TOKEN
            or settings.HUGGINGFACE_API_KEY
            or os.environ.get("HF_TOKEN")
            or os.environ.get("HUGGINGFACE_API_KEY", "")
        )

    async def extract_structured(
        self,
        model_name: str,
        prompt: str,
        response_model: Type[T],
        image_bytes: Optional[bytes] = None,
        image_mime_type: Optional[str] = None,
        system_prompt: Optional[str] = None
    ) -> T:
        # Build the JSON schema hint for the prompt
        schema_fields = response_model.model_json_schema().get("properties", {})
        field_names = list(schema_fields.keys())

        full_prompt = (
            f"{prompt}\n\n"
            f"Respond ONLY with a valid JSON object containing these fields: {field_names}.\n"
            f"Use null for any value you cannot read. Do not include markdown, code fences, or explanation."
        )

        # Build messages array (OpenAI chat format)
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})

        user_content = []
        if image_bytes and image_mime_type:
            b64 = base64.b64encode(image_bytes).decode("utf-8")
            user_content.append({
                "type": "image_url",
                "image_url": {"url": f"data:{image_mime_type};base64,{b64}"}
            })
        user_content.append({"type": "text", "text": full_prompt})
        messages.append({"role": "user", "content": user_content})

        # HuggingFace Inference API (OpenAI-compatible)
        url = f"https://router.huggingface.co/hf-inference/models/{model_name}/v1/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json"
        }
        payload = {
            "model": model_name,
            "messages": messages,
            "max_tokens": 1024,
            "temperature": 0.1
        }

        logger.info(f"Calling HuggingFace model '{model_name}' with {len(image_bytes) if image_bytes else 0} image bytes")

        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(url, headers=headers, json=payload)

        if resp.status_code != 200:
            error_text = resp.text[:500]
            logger.error(f"HuggingFace API error {resp.status_code}: {error_text}")
            raise Exception(f"HuggingFace API error {resp.status_code}: {error_text}")

        resp_json = resp.json()
        raw_text = resp_json["choices"][0]["message"]["content"]
        logger.info(f"HuggingFace raw response: {raw_text[:500]}")

        # Clean markdown fences or extract JSON object using regex
        cleaned = raw_text.strip()
        json_match = re.search(r"(\{.*\})", cleaned, re.DOTALL)
        if json_match:
            cleaned = json_match.group(1).strip()

        try:
            data = json.loads(cleaned)
            return response_model.model_validate(data)
        except Exception as e:
            logger.error(f"Failed to parse HuggingFace response: {e}. Raw: {raw_text[:500]}")
            raise Exception(f"Failed to parse HuggingFace response: {e}")

    async def analyze(
        self,
        model_name: str,
        prompt: str,
        system_prompt: Optional[str] = None
    ) -> str:
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})

        url = f"https://router.huggingface.co/hf-inference/models/{model_name}/v1/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json"
        }
        payload = {"model": model_name, "messages": messages, "max_tokens": 1024}

        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(url, headers=headers, json=payload)

        resp.raise_for_status()
        resp_json = resp.json()
        return resp_json["choices"][0]["message"]["content"]

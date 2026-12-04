"""Factory for resolving the configured AIProvider and model name."""

import logging
import os
from typing import Optional, Tuple

from app.config import settings
from app.core.ai_provider import AIProvider
from app.core.gemini_provider import GeminiProvider
from app.core.huggingface_provider import HuggingFaceProvider
from app.core.nvidia_provider import NvidiaProvider
from app.core.openai_provider import OpenAIProvider

logger = logging.getLogger(__name__)

SKIP_VALUES = {"", "sk-replace-me", "hf-replace-me", "nvapi-replace-me"}


def _clean_key(val: Optional[str]) -> str:
    if not val:
        return ""
    stripped = val.strip()
    return "" if stripped in SKIP_VALUES else stripped


def get_provider(preferred: Optional[str] = None) -> Tuple[AIProvider, str, str]:
    """
    Resolve an initialized (provider_instance, model_name, provider_name) tuple.

    Honors ``preferred`` (or ``settings.AI_PROVIDER``) first, then falls back
    through configured providers if the preferred provider lacks an API key.
    """
    nvidia_key = _clean_key(settings.NVIDIA_API_KEY or os.environ.get("NVIDIA_API_KEY"))
    gemini_key = _clean_key(settings.GEMINI_API_KEY or os.environ.get("GEMINI_API_KEY"))
    openai_key = _clean_key(settings.OPENAI_API_KEY or os.environ.get("OPENAI_API_KEY"))
    hf_key = _clean_key(
        settings.HF_TOKEN
        or settings.HUGGINGFACE_API_KEY
        or os.environ.get("HF_TOKEN")
        or os.environ.get("HUGGINGFACE_API_KEY")
    )

    registry = {
        "nvidia": (
            nvidia_key,
            lambda k: NvidiaProvider(api_key=k),
            settings.NVIDIA_MODEL or "meta/llama-3.2-90b-vision-instruct",
        ),
        "gemini": (
            gemini_key,
            lambda k: GeminiProvider(api_key=k),
            settings.GEMINI_MODEL or "gemini-2.0-flash",
        ),
        "openai": (
            openai_key,
            lambda k: OpenAIProvider(api_key=k),
            settings.OPENAI_MODEL or "gpt-4o",
        ),
        "huggingface": (
            hf_key,
            lambda k: HuggingFaceProvider(api_key=k),
            settings.HF_MODEL or "meta-llama/Llama-3.2-11b-vision-instruct",
        ),
    }

    pref = (preferred or settings.AI_PROVIDER or "nvidia").strip().lower()
    order = [pref] + [p for p in ("nvidia", "gemini", "openai", "huggingface") if p != pref]

    for name in order:
        entry = registry.get(name)
        if not entry:
            continue
        api_key, builder, model_name = entry
        if api_key:
            logger.info(f"Resolved AI provider '{name}' with model '{model_name}'")
            return builder(api_key), model_name, name

    raise RuntimeError(
        "No AI provider configured. Set NVIDIA_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY, or HF_TOKEN."
    )

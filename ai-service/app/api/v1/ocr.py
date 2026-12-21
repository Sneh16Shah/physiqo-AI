import base64
import ipaddress
import json
import logging
import socket
from typing import Any, Dict, Optional
from urllib.parse import urlparse, urlunparse

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile

from app.config import settings
from app.dependencies import verify_service_key
from app.pipelines.ocr.body_comp import BodyCompOCRPipeline
from app.pipelines.ocr.deriver import derive_missing_metrics, get_missing_mandatory
from app.schemas.common import StructuredResponse
from app.schemas.ocr import BodyCompositionExtractionResponse

logger = logging.getLogger(__name__)
router = APIRouter()

MAX_IMAGE_BYTES = 15 * 1024 * 1024


def _validate_and_normalize_image_url(raw_url: str) -> str:
    """Validate image_url against SSRF risks while permitting the configured MinIO host."""
    minio_parsed = urlparse(settings.MINIO_ENDPOINT)
    minio_host = (minio_parsed.hostname or "").lower()

    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Invalid image_url scheme or hostname")

    host = parsed.hostname.lower()
    # Map host-local MinIO alias only when the configured MinIO service is Docker-internal `minio`
    if minio_host == "minio" and host in ("localhost", "127.0.0.1") and parsed.port == (minio_parsed.port or 9000):
        netloc = f"minio:{minio_parsed.port or 9000}"
        parsed = parsed._replace(netloc=netloc)
        host = "minio"

    if host != minio_host:
        try:
            addr_infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
        except socket.gaierror as exc:
            raise HTTPException(status_code=400, detail=f"Could not resolve image_url host: {host}") from exc

        for _, _, _, _, sockaddr in addr_infos:
            ip = ipaddress.ip_address(sockaddr[0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                raise HTTPException(status_code=400, detail="Blocked non-public image_url address")

    return urlunparse(parsed)


@router.post("/scan", dependencies=[Depends(verify_service_key)])
async def scan_ocr_image(request: Request):
    """
    Endpoint called by Spring Boot AiServiceClient: POST /api/v1/ocr/scan
    Payload: {"image_base64": "...", "mime_type": "image/jpeg", "height_cm": 171} or {"image_url": "..."}
    """
    body_bytes = await request.body()
    request_id = request.headers.get("X-Request-Id", "unknown")
    logger.info(f"Received /ocr/scan request [requestId={request_id}] - raw_body_len={len(body_bytes)}")

    raw_payload: Dict[str, Any] = {}
    if body_bytes:
        try:
            raw_payload = json.loads(body_bytes.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Malformed JSON request body") from exc

    image_base64 = raw_payload.get("image_base64") or raw_payload.get("imageBase64")
    image_url = raw_payload.get("image_url") or raw_payload.get("imageUrl")
    mime_type = raw_payload.get("mime_type") or raw_payload.get("mimeType") or "image/jpeg"
    height_cm = raw_payload.get("height_cm") or raw_payload.get("heightCm")

    if height_cm is not None:
        try:
            height_cm = float(height_cm)
        except (ValueError, TypeError):
            height_cm = None

    image_bytes: Optional[bytes] = None
    if image_base64:
        try:
            raw_b64 = str(image_base64)
            if "," in raw_b64:
                raw_b64 = raw_b64.split(",", 1)[1]
            image_bytes = base64.b64decode(raw_b64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid base64 image payload") from exc

    if not image_bytes and image_url:
        target_url = _validate_and_normalize_image_url(str(image_url))
        try:
            async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
                res = await client.get(target_url)
                if res.status_code != 200:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Failed to download image from image_url (HTTP {res.status_code})",
                    )
                if len(res.content) > MAX_IMAGE_BYTES:
                    raise HTTPException(status_code=413, detail="Downloaded image exceeds 15 MB limit")
                image_bytes = res.content
                mime_type = res.headers.get("content-type", mime_type)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Error fetching image from image_url: {exc}") from exc

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Missing image_base64 or image_url payload")

    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image payload exceeds 15 MB limit")

    pipeline = BodyCompOCRPipeline()
    if not pipeline.provider:
        raise HTTPException(
            status_code=503,
            detail="No AI provider configured on AI service",
        )

    result = await pipeline.extract(image_bytes, mime_type=mime_type)
    if result.error_message:
        status_code = 422 if "Invalid or unsupported image" in result.error_message else 502
        raise HTTPException(status_code=status_code, detail=result.error_message)

    derived_fields: list[str] = []
    if result.data and result.data.measurement:
        derived_fields = derive_missing_metrics(result.data.measurement, height_cm=height_cm)
        logger.info(f"Derivation engine filled {len(derived_fields)} fields: {derived_fields}")

    measurements_map: Dict[str, Any] = {}
    if result.data and result.data.measurement:
        m = result.data.measurement
        mapping = [
            ("height_cm", m.height_cm),
            ("weight", m.weight_kg),
            ("skeletal_muscle_mass", m.skeletal_muscle_mass_kg),
            ("body_fat_mass", m.body_fat_kg),
            ("body_fat_pct", m.body_fat_percentage),
            ("fat_free_mass", m.fat_free_mass_kg),
            ("water_content", m.water_content_kg),
            ("water_pct", m.water_percentage),
            ("protein", m.protein_kg),
            ("inorganic_salt", m.inorganic_salt_kg),
            ("bmi", m.bmi),
            ("waist_hip_ratio", m.waist_hip_ratio),
            ("bmr", m.bmr_kcal),
            ("visceral_fat_level", m.visceral_fat_level),
            ("health_score", m.health_score),
            ("target_weight", m.target_weight_kg),
            ("weight_control", m.weight_control_kg),
            ("fat_control", m.fat_control_kg),
            ("muscle_control", m.muscle_control_kg),
        ]
        for key, val in mapping:
            if val is not None:
                measurements_map[key] = val

    derived_key_map = {
        "body_fat_percentage": "body_fat_pct",
        "body_fat_kg": "body_fat_mass",
        "fat_free_mass_kg": "fat_free_mass",
        "water_content_kg": "water_content",
        "water_percentage": "water_pct",
        "protein_kg": "protein",
        "inorganic_salt_kg": "inorganic_salt",
        "bmi": "bmi",
        "bmr_kcal": "bmr",
    }
    derived_keys_for_frontend = [derived_key_map.get(f, f) for f in derived_fields]

    missing_mandatory: list[str] = []
    if result.data and result.data.measurement:
        missing_mandatory = get_missing_mandatory(result.data.measurement)

    mandatory_key_map = {
        "weight_kg": "weight",
        "skeletal_muscle_mass_kg": "skeletal_muscle_mass",
        "body_fat_kg_or_percentage": "body_fat_mass_or_pct",
    }
    missing_mandatory_frontend = [mandatory_key_map.get(f, f) for f in missing_mandatory]

    return {
        "confidence": result.confidence_score,
        "confidenceCategory": result.confidence_category,
        "measurements": measurements_map,
        "derivedFields": derived_keys_for_frontend,
        "missingMandatory": missing_mandatory_frontend,
        "telemetry": result.telemetry,
    }


@router.post(
    "/body-composition",
    response_model=StructuredResponse[BodyCompositionExtractionResponse],
    dependencies=[Depends(verify_service_key)],
)
async def extract_body_composition(
    file: UploadFile = File(...),
    height_cm: Optional[float] = Form(None),
):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image")

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded image exceeds 15 MB limit")

    pipeline = BodyCompOCRPipeline()
    if not pipeline.provider:
        raise HTTPException(status_code=503, detail="No AI provider configured on AI service")

    result = await pipeline.extract(image_bytes, mime_type=file.content_type)
    if result.error_message:
        status_code = 422 if "Invalid or unsupported image" in result.error_message else 502
        raise HTTPException(status_code=status_code, detail=result.error_message)

    if result.data and result.data.measurement:
        derived = derive_missing_metrics(result.data.measurement, height_cm=height_cm)
        result.data.derived_fields = derived

    return result

"""
Reusable FastAPI dependencies.

The service-key guard is applied to all routes except the health check,
ensuring only Spring Boot can call AI endpoints (docs/SECURITY.md §5).
"""

import hmac

from fastapi import Header, HTTPException, status

from app.config import settings


async def verify_service_key(
    x_service_key: str = Header(..., alias="X-Service-Key"),
) -> str:
    """
    Validate the ``X-Service-Key`` header against the configured secret.

    Uses constant-time comparison to prevent timing attacks.

    Raises:
        HTTPException 401 if the header is missing or does not match.
    """
    expected = settings.AI_SERVICE_KEY or ""
    if not expected or not hmac.compare_digest(x_service_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing service key",
        )
    return x_service_key

# PhysiqO-AI — Mandatory Engineering & Security Guidelines (AGENTS.md)

Every human contributor and AI coding agent modifying this repository MUST follow these security rules:

## 1. Authentication & Session Handling
- Never store JWT access tokens or refresh tokens in `localStorage` or `sessionStorage`. Web clients keep short-lived access tokens strictly in memory and rely on `HttpOnly`, `SameSite=Lax` (`Secure` in HTTPS) refresh cookies.
- Never silently pad weak JWT secrets or allow default dev `JWT_SECRET` values in the `prod` Spring profile.
- Always enforce account status (`enabled`, `deletedAt`, lockout state) during both login and token refresh, and revoke all active user refresh tokens when passwords are changed or reset.
- Never allow clients to supply `role`, `id`, `userId`, `createdBy`, or `emailVerified` during registration or resource creation.

## 2. Authorization & BOLA/IDOR Prevention
- Never trust client-supplied `userId` query parameters or body fields. Derive ownership solely from `@CurrentUser UserPrincipal` in Spring Boot.
- Shared catalog mutations (`products`, `prices`, `verifications`) must require `@PreAuthorize("hasRole('ADMIN')")`.
- All internal Python FastAPI routes under `/api/v1/*` (except `/health` and `/api/v1/health`) MUST enforce `Depends(verify_service_key)`.

## 3. Input Validation, Storage & Injection
- Validate all API payloads with `@Valid` + Bean Validation constraints on dedicated DTOs or sanitized entities; nullify client `id` on creation.
- Never build SQL via string concatenation; use Spring Data JPA / parameterized queries.
- Never make MinIO buckets public (`Principal: "*"`); serve user files through authenticated, ownership-verified proxy endpoints (`/api/v1/files/{id}/content`).
- Validate any remote URLs against SSRF (allowlist scheme + reject loopback/private/link-local IPs).
- Keep stack traces, SQL queries, and secrets out of API responses and production logs.

## 4. Rate Limiting, Headers & Supply Chain
- Enforce rate limiting via Redis (`RateLimitFilter`) + Nginx edge limits on `/auth/*`, `/ai/*`, file uploads, and general API routes.
- Preserve `Content-Security-Policy` (`script-src 'self'`, no inline scripts), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and dotfile blocking across all Nginx server and static asset blocks.
- Keep `.env` untracked, pin runtime dependency versions, and never commit secrets or credentials.

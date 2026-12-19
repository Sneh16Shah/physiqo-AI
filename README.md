# PhysiqLab

An AI-powered fitness, workout tracking, nutrition logging, and body-composition platform — with OCR scale scan extraction, cardio pace/distance analytics, and supplement discovery.

> **Live App:** [https://physiqlab.snehdev.workers.dev](https://physiqlab.snehdev.workers.dev)

## Architecture

```
React + TypeScript (Cloudflare Workers)
        │
        ├── /api/*  →  Go Backend (backend-go)  →  PostgreSQL (Neon) + Redis (Upstash)
        │              (Spring Boot 3 in backend/ also supported)
        │
        └── (internal) → Python FastAPI AI/OCR Service (ai-service) → Gemini / OpenAI / NVIDIA
```

---

## Features

- **Workout Tracker & Cardio Analytics:** Routine builder with weekday scheduling (`Monday`–`Sunday`), custom exercises, live set tracking (`WORKING` / `WARMUP` / `ASSISTED`), cardio (`Running`, `Walking`, `Treadmill`, `Stationary Cycle`, `Step Up / Step Down`) with distance (`km`), speed (`km/h`), live Strava-style pace (`min/km`), history editing, PDF reports, and a **Trends & Cardio** dashboard.
- **Body Composition & AI OCR:** Multi-screen scale/InBody photo OCR extraction, tape measurements (including belly/waist trends), and historical charts.
- **Nutrition & AI Insights:** Daily meal/macro tracking, Indian & custom foods, nutrition goals, meal photo estimation, and AI progress insights.
- **Security Hardened:** In-memory JWT access tokens, `HttpOnly` + `SameSite=Lax` + `Secure` refresh cookies, Redis rate limiting & lockout, single-use SHA-256 hashed password reset tokens, parameterized SQL everywhere, and CSP/security headers.

---

## Quickstart (Local Docker)

```bash
cp .env.example .env
docker compose --profile app up -d --build
```

| Service | Local URL | Port |
|---|---|---|
| **React Frontend SPA** | [http://localhost:5173](http://localhost:5173) | `5173` |
| **Backend API (`backend-go` / `backend`)** | [http://localhost:8080](http://localhost:8080) | `8080` |
| **FastAPI Python AI Service** | [http://localhost:8000](http://localhost:8000) | `8000` |
| **PostgreSQL** | `localhost:5433` | `5433` |
| **Redis** | `localhost:6379` | `6379` |

---

## Repository Layout

```
physiqo-AI/
├── frontend/        # React + TypeScript + Vite SPA (Cloudflare Workers)
├── backend-go/      # High-speed Go API backend (Render production default)
├── backend/         # Spring Boot 3 / Java 21 API backend + Flyway migrations
├── ai-service/      # Python FastAPI AI & OCR service
├── mobile/          # Expo / React Native mobile app
├── docs/            # Architecture, DB schema, API spec, security, deployment
└── render.yaml      # Render deployment blueprint
```

---

## Environment Variables for Password Reset Emails (Optional)

To send password reset emails directly in production (`backend-go`):
- `FRONTEND_URL` — `https://physiqlab.snehdev.workers.dev`
- `RESEND_API_KEY` — Resend API key (free tier available)
- `EMAIL_FROM` — Verified sender address (e.g. `PhysiqLab <noreply@yourdomain.com>`)

---

## Documentation

See the [`docs/`](docs/) directory for architecture, database schema, security rules, and deployment guides.

# PhysiqLab Go Backend (`backend-go`)

Lightweight, fast-booting Go (`net/http` + `pgx/v5` + `go-redis/v9`) backend targeting the same Neon PostgreSQL schema (managed by `backend/` Flyway migrations `V1`–`V21`) and Upstash Redis instance.

- **Cold boot**: < 0.5s
- **Memory footprint**: ~20 MB RAM (ideal for 512 MB free-tier containers)
- **Run locally**:
  ```powershell
  cd backend-go
  go run ./cmd/server
  ```

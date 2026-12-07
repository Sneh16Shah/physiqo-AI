package handlers

import (
	"context"
	"net/http"
	"time"

	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type HealthHandler struct {
	Store *db.Store
}

func (h *HealthHandler) Health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()

	if err := h.Store.PG.Ping(ctx); err != nil {
		middleware.WriteJSON(w, http.StatusServiceUnavailable, map[string]any{
			"status": "DOWN",
			"db":     "error",
		})
		return
	}

	redisStatus := "UP"
	if err := h.Store.Redis.Ping(ctx).Err(); err != nil {
		redisStatus = "DEGRADED"
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"status": "UP",
		"db":     "UP",
		"redis":  redisStatus,
	})
}

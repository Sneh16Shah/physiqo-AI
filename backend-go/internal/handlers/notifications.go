package handlers

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type NotificationHandler struct {
	Store *db.Store
}

func (h *NotificationHandler) List(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	unreadOnly := strings.EqualFold(r.URL.Query().Get("unreadOnly"), "true")
	limit := 50
	if l, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && l > 0 && l <= 200 {
		limit = l
	}

	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, type, title, COALESCE(content, ''), COALESCE(is_read, false), action_url, created_at
		 FROM notifications
		 WHERE user_id=$1 AND ($2::boolean = false OR COALESCE(is_read, false) = false)
		 ORDER BY created_at DESC
		 LIMIT $3`,
		uid, unreadOnly, limit,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch notifications")
		return
	}
	defer rows.Close()

	list := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var nType, title, msg string
		var isRead bool
		var actionURL *string
		var createdAt time.Time
		if rows.Scan(&id, &nType, &title, &msg, &isRead, &actionURL, &createdAt) == nil {
			list = append(list, map[string]any{
				"id": id, "type": nType, "title": title, "message": msg,
				"isRead": isRead, "actionUrl": actionURL, "createdAt": createdAt,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, list)
}

func (h *NotificationHandler) MarkRead(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid notification id")
		return
	}
	_, _ = h.Store.PG.Exec(r.Context(),
		`UPDATE notifications SET is_read=true, updated_at=NOW() WHERE id=$1 AND user_id=$2`,
		id, uid,
	)
	w.WriteHeader(http.StatusNoContent)
}

func (h *NotificationHandler) MarkAllRead(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	_, _ = h.Store.PG.Exec(r.Context(),
		`UPDATE notifications SET is_read=true, updated_at=NOW() WHERE user_id=$1 AND COALESCE(is_read, false)=false`,
		uid,
	)
	w.WriteHeader(http.StatusNoContent)
}

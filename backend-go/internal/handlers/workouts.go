package handlers

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type WorkoutHandler struct {
	Store *db.Store
}

func (h *WorkoutHandler) ListExercises(w http.ResponseWriter, r *http.Request) {
	uid, _ := middleware.UserIDFromContext(r.Context())
	search := strings.TrimSpace(r.URL.Query().Get("search"))
	var searchPattern *string
	if search != "" {
		p := "%" + strings.ToLower(search) + "%"
		searchPattern = &p
	}

	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, name, category, equipment, is_custom
		 FROM exercises
		 WHERE ($1::text IS NULL OR LOWER(name) LIKE $1)
		   AND (is_custom = false OR created_by = $2)
		 ORDER BY name ASC
		 LIMIT 200`,
		searchPattern, uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch exercises")
		return
	}
	defer rows.Close()

	var items []map[string]any
	for rows.Next() {
		var id uuid.UUID
		var name string
		var category, equipment *string
		var isCustom bool
		if err := rows.Scan(&id, &name, &category, &equipment, &isCustom); err == nil {
			items = append(items, map[string]any{
				"id":        id,
				"name":      name,
				"category":  category,
				"equipment": equipment,
				"custom":    isCustom,
			})
		}
	}
	if items == nil {
		items = []map[string]any{}
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": items})
}

func (h *WorkoutHandler) ListPlans(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, name, description, target_frequency_days, is_active, created_at
		 FROM workout_plans
		 WHERE user_id=$1
		 ORDER BY created_at DESC`,
		uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch workout plans")
		return
	}
	defer rows.Close()

	var plans []map[string]any
	for rows.Next() {
		var id uuid.UUID
		var name string
		var desc *string
		var freq *int
		var active bool
		var createdAt time.Time
		if err := rows.Scan(&id, &name, &desc, &freq, &active, &createdAt); err == nil {
			plans = append(plans, map[string]any{
				"id":                  id,
				"name":                name,
				"description":         desc,
				"targetFrequencyDays": freq,
				"active":              active,
				"createdAt":           createdAt,
			})
		}
	}
	if plans == nil {
		plans = []map[string]any{}
	}
	middleware.WriteJSON(w, http.StatusOK, plans)
}

func (h *WorkoutHandler) CreatePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		Name                string  `json:"name"`
		Description         *string `json:"description"`
		TargetFrequencyDays *int    `json:"targetFrequencyDays"`
		Active              *bool   `json:"active"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Plan name is required")
		return
	}
	id := uuid.New()
	freq := 4
	if body.TargetFrequencyDays != nil && *body.TargetFrequencyDays > 0 {
		freq = *body.TargetFrequencyDays
	}
	active := true
	if body.Active != nil {
		active = *body.Active
	}
	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO workout_plans (id, user_id, name, description, target_frequency_days, is_active, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())`,
		id, uid, strings.TrimSpace(body.Name), body.Description, freq, active,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create plan")
		return
	}
	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id":                  id,
		"name":                strings.TrimSpace(body.Name),
		"description":         body.Description,
		"targetFrequencyDays": freq,
		"active":              active,
	})
}

func (h *WorkoutHandler) DeletePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	planID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid plan id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(), `DELETE FROM workout_plans WHERE id=$1 AND user_id=$2`, planID, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout plan not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *WorkoutHandler) ListSessions(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes
		 FROM workout_sessions
		 WHERE user_id=$1
		 ORDER BY started_at DESC
		 LIMIT 50`,
		uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch workout sessions")
		return
	}
	defer rows.Close()

	var sessions []map[string]any
	for rows.Next() {
		var id uuid.UUID
		var name, notes *string
		var startedAt time.Time
		var completedAt *time.Time
		var duration *int
		var volume *float64
		var rating *int
		if err := rows.Scan(&id, &name, &startedAt, &completedAt, &duration, &volume, &rating, &notes); err == nil {
			sets := h.loadSessionSets(r, id)
			sessions = append(sessions, map[string]any{
				"id":              id,
				"sessionName":     name,
				"name":            name,
				"startedAt":       startedAt,
				"completedAt":     completedAt,
				"durationMinutes": duration,
				"totalVolumeKg":   volume,
				"rating":          rating,
				"notes":           notes,
				"sets":            sets,
			})
		}
	}
	if sessions == nil {
		sessions = []map[string]any{}
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": sessions})
}

func (h *WorkoutHandler) loadSessionSets(r *http.Request, sessionID uuid.UUID) []map[string]any {
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT s.id, s.set_number, s.set_type, s.weight_kg, s.reps, s.completed, e.id, e.name
		 FROM exercise_sets s
		 JOIN exercises e ON e.id = s.exercise_id
		 WHERE s.session_id=$1
		 ORDER BY s.created_at ASC, s.set_number ASC`,
		sessionID,
	)
	if err != nil {
		return []map[string]any{}
	}
	defer rows.Close()

	var sets []map[string]any
	for rows.Next() {
		var id, exID uuid.UUID
		var setNum int
		var setType, exName string
		var weight *float64
		var reps *int
		var completed bool
		if err := rows.Scan(&id, &setNum, &setType, &weight, &reps, &completed, &exID, &exName); err == nil {
			sets = append(sets, map[string]any{
				"id":           id,
				"setNumber":    setNum,
				"setType":      setType,
				"weightKg":     weight,
				"reps":         reps,
				"completed":    completed,
				"exerciseName": exName,
				"exercise": map[string]any{
					"id":   exID,
					"name": exName,
				},
			})
		}
	}
	if sets == nil {
		return []map[string]any{}
	}
	return sets
}

func (h *WorkoutHandler) DeleteSession(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	sessionID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(), `DELETE FROM workout_sessions WHERE id=$1 AND user_id=$2`, sessionID, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout session not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

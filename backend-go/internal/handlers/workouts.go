package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type WorkoutHandler struct {
	Store *db.Store
}

func (h *WorkoutHandler) ListMuscles(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, name, description, muscle_group FROM muscles ORDER BY name ASC`,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch muscles")
		return
	}
	defer rows.Close()

	items := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var name, group string
		var desc *string
		if err := rows.Scan(&id, &name, &desc, &group); err == nil {
			items = append(items, map[string]any{
				"id":          id,
				"name":        name,
				"description": desc,
				"muscleGroup": group,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, items)
}

func (h *WorkoutHandler) ListExercises(w http.ResponseWriter, r *http.Request) {
	uid, _ := middleware.UserIDFromContext(r.Context())
	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("search"))
	category := strings.TrimSpace(q.Get("category"))
	equipment := strings.TrimSpace(q.Get("equipment"))
	customParam := strings.TrimSpace(q.Get("custom"))

	var searchPattern, catVal, eqVal *string
	if search != "" {
		p := "%" + strings.ToLower(search) + "%"
		searchPattern = &p
	}
	if category != "" {
		c := strings.ToUpper(category)
		catVal = &c
	}
	if equipment != "" {
		e := strings.ToUpper(equipment)
		eqVal = &e
	}
	var customFilter *bool
	if customParam != "" {
		b := strings.EqualFold(customParam, "true")
		customFilter = &b
	}

	limit := 500
	if sz, err := strconv.Atoi(q.Get("size")); err == nil && sz > 0 && sz <= 1000 {
		limit = sz
	}

	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, name, description, category, equipment, difficulty, instructions, is_custom
		 FROM exercises
		 WHERE ($1::text IS NULL OR LOWER(name) LIKE $1)
		   AND ($2::text IS NULL OR UPPER(category) = $2)
		   AND ($3::text IS NULL OR UPPER(equipment) = $3)
		   AND ($4::boolean IS NULL OR is_custom = $4)
		   AND (is_custom = false OR created_by = $5)
		 ORDER BY name ASC
		 LIMIT $6`,
		searchPattern, catVal, eqVal, customFilter, uid, limit,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch exercises")
		return
	}
	defer rows.Close()

	items := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var name, cat string
		var desc, equip, diff, instr *string
		var isCustom bool
		if err := rows.Scan(&id, &name, &desc, &cat, &equip, &diff, &instr, &isCustom); err == nil {
			items = append(items, map[string]any{
				"id":           id,
				"name":         name,
				"description":  desc,
				"category":     cat,
				"equipment":    equip,
				"difficulty":   diff,
				"instructions": instr,
				"custom":       isCustom,
				"isCustom":     isCustom,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": items})
}

func (h *WorkoutHandler) GetExercise(w http.ResponseWriter, r *http.Request) {
	uid, _ := middleware.UserIDFromContext(r.Context())
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid exercise id")
		return
	}
	var name, cat string
	var desc, equip, diff, instr *string
	var isCustom bool
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT name, description, category, equipment, difficulty, instructions, is_custom
		 FROM exercises WHERE id=$1 AND (is_custom = false OR created_by = $2)`,
		id, uid,
	).Scan(&name, &desc, &cat, &equip, &diff, &instr, &isCustom)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Exercise not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":           id,
		"name":         name,
		"description":  desc,
		"category":     cat,
		"equipment":    equip,
		"difficulty":   diff,
		"instructions": instr,
		"custom":       isCustom,
		"isCustom":     isCustom,
	})
}

func (h *WorkoutHandler) CreateExercise(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		Name         string  `json:"name"`
		Description  *string `json:"description"`
		Category     string  `json:"category"`
		Equipment    *string `json:"equipment"`
		Difficulty   *string `json:"difficulty"`
		Instructions *string `json:"instructions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Exercise name is required")
		return
	}
	cat := strings.ToUpper(strings.TrimSpace(body.Category))
	if cat == "" {
		cat = "ISOLATION"
	}
	var equip *string
	if body.Equipment != nil && strings.TrimSpace(*body.Equipment) != "" {
		v := strings.ToUpper(strings.TrimSpace(*body.Equipment))
		equip = &v
	}
	id := uuid.New()
	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO exercises (id, name, description, category, equipment, difficulty, instructions, is_custom, created_by, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, NOW(), NOW())`,
		id, strings.TrimSpace(body.Name), body.Description, cat, equip, body.Difficulty, body.Instructions, uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusConflict, "CONFLICT", "Could not create custom exercise (name may already exist)")
		return
	}
	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id":           id,
		"name":         strings.TrimSpace(body.Name),
		"description":  body.Description,
		"category":     cat,
		"equipment":    equip,
		"difficulty":   body.Difficulty,
		"instructions": body.Instructions,
		"custom":       true,
		"isCustom":     true,
	})
}

func (h *WorkoutHandler) UpdateExercise(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid exercise id")
		return
	}
	var body struct {
		Name         *string `json:"name"`
		Description  *string `json:"description"`
		Category     *string `json:"category"`
		Equipment    *string `json:"equipment"`
		Difficulty   *string `json:"difficulty"`
		Instructions *string `json:"instructions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid payload")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE exercises
		 SET name = COALESCE(NULLIF(TRIM($1), ''), name),
		     description = COALESCE($2, description),
		     category = COALESCE(NULLIF(UPPER(TRIM($3)), ''), category),
		     equipment = COALESCE(NULLIF(UPPER(TRIM($4)), ''), equipment),
		     difficulty = COALESCE($5, difficulty),
		     instructions = COALESCE($6, instructions),
		     updated_at = NOW()
		 WHERE id=$7 AND is_custom=true AND created_by=$8`,
		body.Name, body.Description, body.Category, body.Equipment, body.Difficulty, body.Instructions, id, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Custom exercise not found")
		return
	}
	h.GetExercise(w, r)
}

func (h *WorkoutHandler) DeleteExercise(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid exercise id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(), `DELETE FROM exercises WHERE id=$1 AND is_custom=true AND created_by=$2`, id, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Custom exercise not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type planExercisePayload struct {
	OrderIndex    int     `json:"orderIndex"`
	ExerciseID    *string `json:"exerciseId"`
	Exercise      *struct {
		ID string `json:"id"`
	} `json:"exercise"`
	TargetSets    *int    `json:"targetSets"`
	TargetReps    *string `json:"targetReps"`
	RestSeconds   *int    `json:"restSeconds"`
	TargetWeight  *float64 `json:"targetWeightKg"`
	Notes         *string `json:"notes"`
}

type planDayPayload struct {
	DayNumber int                   `json:"dayNumber"`
	Name      string                `json:"name"`
	Weekday   *string               `json:"weekday"`
	Notes     *string               `json:"notes"`
	Exercises []planExercisePayload `json:"exercises"`
}

func (h *WorkoutHandler) loadPlanDays(ctx context.Context, planID uuid.UUID) []map[string]any {
	dayRows, err := h.Store.PG.Query(ctx,
		`SELECT id, day_number, name, weekday, notes
		 FROM workout_days
		 WHERE plan_id=$1
		 ORDER BY day_number ASC`,
		planID,
	)
	if err != nil {
		return []map[string]any{}
	}
	defer dayRows.Close()

	days := []map[string]any{}
	for dayRows.Next() {
		var dID uuid.UUID
		var dNum int
		var dName string
		var weekday, notes *string
		if err := dayRows.Scan(&dID, &dNum, &dName, &weekday, &notes); err == nil {
			days = append(days, map[string]any{
				"id":        dID,
				"dayNumber": dNum,
				"name":      dName,
				"weekday":   weekday,
				"notes":     notes,
				"exercises": []map[string]any{},
			})
		}
	}

	for i, d := range days {
		dID := d["id"].(uuid.UUID)
		exRows, err := h.Store.PG.Query(ctx,
			`SELECT we.id, we.order_index, we.target_sets, we.target_reps, we.rest_seconds,
			        e.id, e.name, e.category, e.equipment
			 FROM workout_exercises we
			 JOIN exercises e ON e.id = we.exercise_id
			 WHERE we.day_id=$1
			 ORDER BY we.order_index ASC`,
			dID,
		)
		if err != nil {
			continue
		}
		exList := []map[string]any{}
		for exRows.Next() {
			var weID, exID uuid.UUID
			var ord int
			var tSets, rest *int
			var tReps *string
			var exName, exCat string
			var exEquip *string
			if err := exRows.Scan(&weID, &ord, &tSets, &tReps, &rest, &exID, &exName, &exCat, &exEquip); err == nil {
				exList = append(exList, map[string]any{
					"id":          weID,
					"orderIndex":  ord,
					"targetSets":  tSets,
					"targetReps":  tReps,
					"restSeconds": rest,
					"exerciseId":  exID,
					"exercise": map[string]any{
						"id":        exID,
						"name":      exName,
						"category":  exCat,
						"equipment": exEquip,
					},
				})
			}
		}
		exRows.Close()
		days[i]["exercises"] = exList
	}
	return days
}

func (h *WorkoutHandler) insertPlanDays(ctx context.Context, tx pgx.Tx, planID uuid.UUID, days []planDayPayload) error {
	for idx, d := range days {
		dayNum := d.DayNumber
		if dayNum <= 0 {
			dayNum = idx + 1
		}
		dayName := strings.TrimSpace(d.Name)
		if dayName == "" {
			dayName = "Day " + strconv.Itoa(dayNum)
		}
		var weekday *string
		if d.Weekday != nil && strings.TrimSpace(*d.Weekday) != "" {
			w := strings.ToUpper(strings.TrimSpace(*d.Weekday))
			weekday = &w
		}
		dayID := uuid.New()
		_, err := tx.Exec(ctx,
			`INSERT INTO workout_days (id, plan_id, day_number, name, weekday, notes, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())`,
			dayID, planID, dayNum, dayName, weekday, d.Notes,
		)
		if err != nil {
			return err
		}
		for exIdx, ex := range d.Exercises {
			var rawExID string
			if ex.Exercise != nil && ex.Exercise.ID != "" {
				rawExID = ex.Exercise.ID
			} else if ex.ExerciseID != nil {
				rawExID = *ex.ExerciseID
			}
			exUUID, err := uuid.Parse(rawExID)
			if err != nil {
				continue
			}
			sets := 3
			if ex.TargetSets != nil && *ex.TargetSets > 0 {
				sets = *ex.TargetSets
			}
			reps := "8-12"
			if ex.TargetReps != nil && strings.TrimSpace(*ex.TargetReps) != "" {
				reps = strings.TrimSpace(*ex.TargetReps)
			}
			rest := 90
			if ex.RestSeconds != nil && *ex.RestSeconds > 0 {
				rest = *ex.RestSeconds
			}
			ord := ex.OrderIndex
			if ord < 0 {
				ord = exIdx
			}
			_, err = tx.Exec(ctx,
				`INSERT INTO workout_exercises (id, day_id, exercise_id, order_index, target_sets, target_reps, target_weight_kg, rest_seconds, notes, created_at, updated_at)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())`,
				uuid.New(), dayID, exUUID, ord, sets, reps, ex.TargetWeight, rest, ex.Notes,
			)
			if err != nil {
				return err
			}
		}
	}
	return nil
}

func (h *WorkoutHandler) ListPlans(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, name, description, goal, difficulty, target_frequency_days, is_active, created_at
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

	plans := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var name string
		var desc, goal, diff *string
		var freq *int
		var active bool
		var createdAt time.Time
		if err := rows.Scan(&id, &name, &desc, &goal, &diff, &freq, &active, &createdAt); err == nil {
			plans = append(plans, map[string]any{
				"id":                  id,
				"name":                name,
				"description":         desc,
				"goal":                goal,
				"difficulty":          diff,
				"targetFrequencyDays": freq,
				"active":              active,
				"createdAt":           createdAt,
				"days":                []map[string]any{},
			})
		}
	}
	for i, p := range plans {
		plans[i]["days"] = h.loadPlanDays(r.Context(), p["id"].(uuid.UUID))
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": plans})
}

func (h *WorkoutHandler) GetPlan(w http.ResponseWriter, r *http.Request) {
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
	var name string
	var desc, goal, diff *string
	var freq *int
	var active bool
	var createdAt time.Time
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT name, description, goal, difficulty, target_frequency_days, is_active, created_at
		 FROM workout_plans WHERE id=$1 AND user_id=$2`,
		planID, uid,
	).Scan(&name, &desc, &goal, &diff, &freq, &active, &createdAt)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout plan not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":                  planID,
		"name":                name,
		"description":         desc,
		"goal":                goal,
		"difficulty":          diff,
		"targetFrequencyDays": freq,
		"active":              active,
		"createdAt":           createdAt,
		"days":                h.loadPlanDays(r.Context(), planID),
	})
}

func (h *WorkoutHandler) CreatePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		Name                string           `json:"name"`
		Description         *string          `json:"description"`
		Goal                *string          `json:"goal"`
		Difficulty          *string          `json:"difficulty"`
		TargetFrequencyDays *int             `json:"targetFrequencyDays"`
		Active              *bool            `json:"active"`
		Days                []planDayPayload `json:"days"`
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

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not start transaction")
		return
	}
	defer tx.Rollback(r.Context())

	_, err = tx.Exec(r.Context(),
		`INSERT INTO workout_plans (id, user_id, name, description, goal, difficulty, target_frequency_days, is_active, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())`,
		id, uid, strings.TrimSpace(body.Name), body.Description, body.Goal, body.Difficulty, freq, active,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create plan")
		return
	}
	if err := h.insertPlanDays(r.Context(), tx, id, body.Days); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not save plan days")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit plan")
		return
	}

	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id":                  id,
		"name":                strings.TrimSpace(body.Name),
		"description":         body.Description,
		"goal":                body.Goal,
		"difficulty":          body.Difficulty,
		"targetFrequencyDays": freq,
		"active":              active,
		"days":                h.loadPlanDays(r.Context(), id),
	})
}

func (h *WorkoutHandler) UpdatePlan(w http.ResponseWriter, r *http.Request) {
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
	var body struct {
		Name                *string          `json:"name"`
		Description         *string          `json:"description"`
		Goal                *string          `json:"goal"`
		Difficulty          *string          `json:"difficulty"`
		TargetFrequencyDays *int             `json:"targetFrequencyDays"`
		Active              *bool            `json:"active"`
		Days                []planDayPayload `json:"days"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid plan payload")
		return
	}

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not start transaction")
		return
	}
	defer tx.Rollback(r.Context())

	tag, err := tx.Exec(r.Context(),
		`UPDATE workout_plans
		 SET name = COALESCE(NULLIF(TRIM($1), ''), name),
		     description = COALESCE($2, description),
		     goal = COALESCE($3, goal),
		     difficulty = COALESCE($4, difficulty),
		     target_frequency_days = COALESCE($5, target_frequency_days),
		     is_active = COALESCE($6, is_active),
		     updated_at = NOW()
		 WHERE id=$7 AND user_id=$8`,
		body.Name, body.Description, body.Goal, body.Difficulty, body.TargetFrequencyDays, body.Active, planID, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout plan not found")
		return
	}

	if body.Days != nil {
		_, _ = tx.Exec(r.Context(), `UPDATE workout_sessions SET day_id = NULL WHERE day_id IN (SELECT id FROM workout_days WHERE plan_id=$1)`, planID)
		_, _ = tx.Exec(r.Context(), `DELETE FROM workout_exercises WHERE day_id IN (SELECT id FROM workout_days WHERE plan_id=$1)`, planID)
		_, _ = tx.Exec(r.Context(), `DELETE FROM workout_days WHERE plan_id=$1`, planID)
		if err := h.insertPlanDays(r.Context(), tx, planID, body.Days); err != nil {
			middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not update plan days")
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit plan update")
		return
	}

	r.SetPathValue("id", planID.String())
	h.GetPlan(w, r)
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
	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not delete plan")
		return
	}
	defer tx.Rollback(r.Context())
	_, _ = tx.Exec(r.Context(), `UPDATE workout_sessions SET plan_id = NULL, day_id = NULL WHERE plan_id=$1`, planID)
	_, _ = tx.Exec(r.Context(), `DELETE FROM workout_exercises WHERE day_id IN (SELECT id FROM workout_days WHERE plan_id=$1)`, planID)
	_, _ = tx.Exec(r.Context(), `DELETE FROM workout_days WHERE plan_id=$1`, planID)
	tag, err := tx.Exec(r.Context(), `DELETE FROM workout_plans WHERE id=$1 AND user_id=$2`, planID, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout plan not found")
		return
	}
	_ = tx.Commit(r.Context())
	w.WriteHeader(http.StatusNoContent)
}

func (h *WorkoutHandler) ListSessions(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	limit := 100
	if sz, err := strconv.Atoi(r.URL.Query().Get("size")); err == nil && sz > 0 && sz <= 500 {
		limit = sz
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, plan_id, day_id, session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes
		 FROM workout_sessions
		 WHERE user_id=$1
		 ORDER BY started_at DESC
		 LIMIT $2`,
		uid, limit,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch workout sessions")
		return
	}
	defer rows.Close()

	sessions := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var planID, dayID *uuid.UUID
		var name, notes *string
		var startedAt time.Time
		var completedAt *time.Time
		var duration, rating *int
		var volume *float64
		if err := rows.Scan(&id, &planID, &dayID, &name, &startedAt, &completedAt, &duration, &volume, &rating, &notes); err == nil {
			sessions = append(sessions, map[string]any{
				"id":              id,
				"planId":          planID,
				"dayId":           dayID,
				"sessionName":     name,
				"name":            name,
				"startedAt":       startedAt,
				"completedAt":     completedAt,
				"durationMinutes": duration,
				"totalVolumeKg":   volume,
				"rating":          rating,
				"notes":           notes,
				"sets":            []map[string]any{},
			})
		}
	}
	for i, s := range sessions {
		sessions[i]["sets"] = h.loadSessionSets(r.Context(), s["id"].(uuid.UUID))
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": sessions})
}

func (h *WorkoutHandler) CreateSession(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		PlanID          *string  `json:"planId"`
		DayID           *string  `json:"dayId"`
		SessionName     *string  `json:"sessionName"`
		StartedAt       *string  `json:"startedAt"`
		CompletedAt     *string  `json:"completedAt"`
		DurationMinutes *int     `json:"durationMinutes"`
		TotalVolumeKg   *float64 `json:"totalVolumeKg"`
		Rating          *int     `json:"rating"`
		Notes           *string  `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session payload")
		return
	}
	var planUUID, dayUUID *uuid.UUID
	if body.PlanID != nil && *body.PlanID != "" {
		if parsed, err := uuid.Parse(*body.PlanID); err == nil {
			planUUID = &parsed
		}
	}
	if body.DayID != nil && *body.DayID != "" {
		if parsed, err := uuid.Parse(*body.DayID); err == nil {
			dayUUID = &parsed
		}
	}
	startedAt := time.Now().UTC()
	if body.StartedAt != nil && *body.StartedAt != "" {
		if parsed, err := time.Parse(time.RFC3339, *body.StartedAt); err == nil {
			startedAt = parsed
		}
	}
	var completedAt *time.Time
	if body.CompletedAt != nil && *body.CompletedAt != "" {
		if parsed, err := time.Parse(time.RFC3339, *body.CompletedAt); err == nil {
			completedAt = &parsed
		}
	}
	id := uuid.New()
	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO workout_sessions (id, user_id, plan_id, day_id, session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())`,
		id, uid, planUUID, dayUUID, body.SessionName, startedAt, completedAt, body.DurationMinutes, body.TotalVolumeKg, body.Rating, body.Notes,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create workout session")
		return
	}
	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id":              id,
		"planId":          planUUID,
		"dayId":           dayUUID,
		"sessionName":     body.SessionName,
		"startedAt":       startedAt,
		"completedAt":     completedAt,
		"durationMinutes": body.DurationMinutes,
		"totalVolumeKg":   body.TotalVolumeKg,
		"rating":          body.Rating,
		"notes":           body.Notes,
		"sets":            []map[string]any{},
	})
}

func (h *WorkoutHandler) UpdateSession(w http.ResponseWriter, r *http.Request) {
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
	var body struct {
		SessionName     *string  `json:"sessionName"`
		StartedAt       *string  `json:"startedAt"`
		CompletedAt     *string  `json:"completedAt"`
		DurationMinutes *int     `json:"durationMinutes"`
		TotalVolumeKg   *float64 `json:"totalVolumeKg"`
		Rating          *int     `json:"rating"`
		Notes           *string  `json:"notes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session payload")
		return
	}
	var startedAt, completedAt *time.Time
	if body.StartedAt != nil && *body.StartedAt != "" {
		if parsed, err := time.Parse(time.RFC3339, *body.StartedAt); err == nil {
			startedAt = &parsed
		}
	}
	if body.CompletedAt != nil && *body.CompletedAt != "" {
		if parsed, err := time.Parse(time.RFC3339, *body.CompletedAt); err == nil {
			completedAt = &parsed
		}
	}
	var vol *float64
	if body.TotalVolumeKg != nil && *body.TotalVolumeKg >= 0 {
		vol = body.TotalVolumeKg
	}
	var rating *int
	if body.Rating != nil && *body.Rating > 0 {
		rating = body.Rating
	}

	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE workout_sessions
		 SET session_name = COALESCE($1, session_name),
		     started_at = COALESCE($2, started_at),
		     completed_at = COALESCE($3, completed_at),
		     duration_minutes = COALESCE($4, duration_minutes),
		     total_volume_kg = COALESCE($5, total_volume_kg),
		     rating = COALESCE($6, rating),
		     notes = COALESCE($7, notes),
		     updated_at = NOW()
		 WHERE id=$8 AND user_id=$9`,
		body.SessionName, startedAt, completedAt, body.DurationMinutes, vol, rating, body.Notes, sessionID, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout session not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":              sessionID,
		"sessionName":     body.SessionName,
		"durationMinutes": body.DurationMinutes,
		"totalVolumeKg":   vol,
		"rating":          rating,
		"notes":           body.Notes,
		"sets":            h.loadSessionSets(r.Context(), sessionID),
	})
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
	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not delete session")
		return
	}
	defer tx.Rollback(r.Context())
	_, _ = tx.Exec(r.Context(), `DELETE FROM exercise_sets WHERE session_id=$1 AND session_id IN (SELECT id FROM workout_sessions WHERE user_id=$2)`, sessionID, uid)
	tag, err := tx.Exec(r.Context(), `DELETE FROM workout_sessions WHERE id=$1 AND user_id=$2`, sessionID, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout session not found")
		return
	}
	_ = tx.Commit(r.Context())
	w.WriteHeader(http.StatusNoContent)
}

func (h *WorkoutHandler) resolveExerciseID(ctx context.Context, uid uuid.UUID, exObj *struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}) (uuid.UUID, string, error) {
	if exObj != nil && strings.TrimSpace(exObj.ID) != "" {
		if id, err := uuid.Parse(strings.TrimSpace(exObj.ID)); err == nil {
			var name string
			err := h.Store.PG.QueryRow(ctx, `SELECT name FROM exercises WHERE id=$1`, id).Scan(&name)
			if err == nil {
				return id, name, nil
			}
		}
	}
	name := "Exercise"
	if exObj != nil && strings.TrimSpace(exObj.Name) != "" {
		name = strings.TrimSpace(exObj.Name)
	}
	var id uuid.UUID
	var foundName string
	err := h.Store.PG.QueryRow(ctx,
		`SELECT id, name FROM exercises
		 WHERE LOWER(name) = LOWER($1) AND (is_custom = false OR created_by = $2)
		 ORDER BY is_custom ASC LIMIT 1`,
		name, uid,
	).Scan(&id, &foundName)
	if err == nil {
		return id, foundName, nil
	}
	id = uuid.New()
	_, err = h.Store.PG.Exec(ctx,
		`INSERT INTO exercises (id, name, category, is_custom, created_by, created_at, updated_at)
		 VALUES ($1, $2, 'COMPOUND', true, $3, NOW(), NOW())`,
		id, name, uid,
	)
	return id, name, err
}

func (h *WorkoutHandler) LogSet(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	sessionID, err := uuid.Parse(r.PathValue("sessionId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session id")
		return
	}
	var exists bool
	_ = h.Store.PG.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM workout_sessions WHERE id=$1 AND user_id=$2)`, sessionID, uid).Scan(&exists)
	if !exists {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout session not found")
		return
	}

	var body struct {
		Exercise *struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"exercise"`
		SetNumber       int      `json:"setNumber"`
		SetType         string   `json:"setType"`
		WeightKg        *float64 `json:"weightKg"`
		Reps            *int     `json:"reps"`
		RPE             *float64 `json:"rpe"`
		DurationSeconds *int     `json:"durationSeconds"`
		Notes           *string  `json:"notes"`
		Completed       *bool    `json:"completed"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid set payload")
		return
	}

	exID, exName, err := h.resolveExerciseID(r.Context(), uid, body.Exercise)
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Could not resolve exercise")
		return
	}

	setType := strings.ToUpper(strings.TrimSpace(body.SetType))
	if setType == "" {
		setType = "WORKING"
	}
	completed := true
	if body.Completed != nil {
		completed = *body.Completed
	}
	setNum := body.SetNumber
	if setNum <= 0 {
		setNum = 1
	}

	setID := uuid.New()
	_, err = h.Store.PG.Exec(r.Context(),
		`INSERT INTO exercise_sets (id, session_id, exercise_id, set_number, set_type, weight_kg, reps, rpe, duration_seconds, notes, completed, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())`,
		setID, sessionID, exID, setNum, setType, body.WeightKg, body.Reps, body.RPE, body.DurationSeconds, body.Notes, completed,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not save exercise set")
		return
	}

	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id":              setID,
		"setNumber":       setNum,
		"setType":         setType,
		"weightKg":        body.WeightKg,
		"reps":            body.Reps,
		"rpe":             body.RPE,
		"durationSeconds": body.DurationSeconds,
		"notes":           body.Notes,
		"completed":       completed,
		"exercise": map[string]any{
			"id":   exID,
			"name": exName,
		},
	})
}

func (h *WorkoutHandler) UpdateSet(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	sessionID, err := uuid.Parse(r.PathValue("sessionId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session id")
		return
	}
	setID, err := uuid.Parse(r.PathValue("setId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid set id")
		return
	}

	var exists bool
	_ = h.Store.PG.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM workout_sessions WHERE id=$1 AND user_id=$2)`, sessionID, uid).Scan(&exists)
	if !exists {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout session not found")
		return
	}

	var body struct {
		Exercise *struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"exercise"`
		SetType         *string  `json:"setType"`
		WeightKg        *float64 `json:"weightKg"`
		Reps            *int     `json:"reps"`
		RPE             *float64 `json:"rpe"`
		DurationSeconds *int     `json:"durationSeconds"`
		Notes           *string  `json:"notes"`
		Completed       *bool    `json:"completed"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid set payload")
		return
	}

	var exIDPtr *uuid.UUID
	if body.Exercise != nil && (body.Exercise.ID != "" || body.Exercise.Name != "") {
		resolvedID, _, err := h.resolveExerciseID(r.Context(), uid, body.Exercise)
		if err == nil {
			exIDPtr = &resolvedID
		}
	}
	var setType *string
	if body.SetType != nil && strings.TrimSpace(*body.SetType) != "" {
		v := strings.ToUpper(strings.TrimSpace(*body.SetType))
		setType = &v
	}

	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE exercise_sets
		 SET exercise_id = COALESCE($1, exercise_id),
		     set_type = COALESCE($2, set_type),
		     weight_kg = COALESCE($3, weight_kg),
		     reps = COALESCE($4, reps),
		     rpe = COALESCE($5, rpe),
		     duration_seconds = COALESCE($6, duration_seconds),
		     notes = COALESCE($7, notes),
		     completed = COALESCE($8, completed),
		     updated_at = NOW()
		 WHERE id=$9 AND session_id=$10`,
		exIDPtr, setType, body.WeightKg, body.Reps, body.RPE, body.DurationSeconds, body.Notes, body.Completed, setID, sessionID,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Exercise set not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"id": setID, "updated": true})
}

func (h *WorkoutHandler) DeleteSet(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	sessionID, err := uuid.Parse(r.PathValue("sessionId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session id")
		return
	}
	setID, err := uuid.Parse(r.PathValue("setId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid set id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(),
		`DELETE FROM exercise_sets
		 WHERE id=$1 AND session_id=$2
		   AND session_id IN (SELECT id FROM workout_sessions WHERE user_id=$3)`,
		setID, sessionID, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Exercise set not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *WorkoutHandler) loadSessionSets(ctx context.Context, sessionID uuid.UUID) []map[string]any {
	rows, err := h.Store.PG.Query(ctx,
		`SELECT s.id, s.set_number, s.set_type, s.weight_kg, s.reps, s.rpe, s.duration_seconds, s.notes, s.completed, e.id, e.name, e.category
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

	sets := []map[string]any{}
	for rows.Next() {
		var id, exID uuid.UUID
		var setNum int
		var setType, exName, exCat string
		var weight, rpe *float64
		var reps, durSec *int
		var notes *string
		var completed bool
		if err := rows.Scan(&id, &setNum, &setType, &weight, &reps, &rpe, &durSec, &notes, &completed, &exID, &exName, &exCat); err == nil {
			sets = append(sets, map[string]any{
				"id":              id,
				"setNumber":       setNum,
				"setType":         setType,
				"weightKg":        weight,
				"reps":            reps,
				"rpe":             rpe,
				"durationSeconds": durSec,
				"notes":           notes,
				"completed":       completed,
				"exerciseName":    exName,
				"exercise": map[string]any{
					"id":       exID,
					"name":     exName,
					"category": exCat,
				},
			})
		}
	}
	return sets
}

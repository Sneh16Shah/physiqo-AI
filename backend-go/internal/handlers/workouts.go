package handlers

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type sessionCursor struct {
	StartedAt time.Time `json:"startedAt"`
	ID        uuid.UUID `json:"id"`
}

func encodeSessionCursor(startedAt time.Time, id uuid.UUID) string {
	raw, _ := json.Marshal(sessionCursor{
		StartedAt: startedAt.UTC(),
		ID:        id,
	})
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeSessionCursor(encoded string) (sessionCursor, error) {
	var cur sessionCursor
	trimmed := strings.TrimSpace(encoded)
	if trimmed == "" {
		return cur, errors.New("empty cursor")
	}
	raw, err := base64.RawURLEncoding.DecodeString(trimmed)
	if err != nil {
		return cur, err
	}
	if err := json.Unmarshal(raw, &cur); err != nil {
		return cur, err
	}
	if cur.StartedAt.IsZero() || cur.ID == uuid.Nil {
		return cur, errors.New("invalid cursor fields")
	}
	return cur, nil
}

func parseOptionalRFC3339(raw string) (*time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}
	t, err := time.Parse(time.RFC3339Nano, trimmed)
	if err != nil {
		return nil, err
	}
	utc := t.UTC()
	return &utc, nil
}

func roundTo(val float64, decimals int) float64 {
	if math.IsNaN(val) || math.IsInf(val, 0) {
		return 0
	}
	pow := math.Pow(10, float64(decimals))
	return math.Round(val*pow) / pow
}

func isCardioSQL(alias string) string {
	return `(UPPER(` + alias + `.category) = 'CARDIO'
		OR LOWER(` + alias + `.name) LIKE '%treadmill%'
		OR LOWER(` + alias + `.name) LIKE '%cycle%'
		OR LOWER(` + alias + `.name) LIKE '%cycling%'
		OR LOWER(` + alias + `.name) LIKE '%bike%'
		OR LOWER(` + alias + `.name) LIKE '%step up%'
		OR LOWER(` + alias + `.name) LIKE '%step-up%'
		OR LOWER(` + alias + `.name) LIKE '%step down%'
		OR LOWER(` + alias + `.name) LIKE '%stair%'
		OR LOWER(` + alias + `.name) ~ '\m(run|running|jog|jogging|sprint|walk|walking)\M')`
}

func isCardioExerciseNameGo(name, category string) bool {
	if strings.EqualFold(category, "CARDIO") {
		return true
	}
	n := strings.ToLower(name)
	for _, kw := range []string{"treadmill", "cycle", "cycling", "bike", "step up", "step-up", "step down", "stair", "run", "running", "jog", "jogging", "sprint", "walk", "walking"} {
		if strings.Contains(n, kw) {
			return true
		}
	}
	return false
}

type setRow struct {
	SessionID       uuid.UUID
	ID              uuid.UUID
	SetNumber       int
	SetType         string
	WeightKg        *float64
	Reps            *int
	RPE             *float64
	DurationSeconds *int
	DistanceMeters  *float64
	SpeedKph        *float64
	InclinePercent  *float64
	Notes           *string
	Completed       bool
	ExerciseID      uuid.UUID
	ExerciseName    string
	ExerciseCat     string
}

func groupSetsBySession(rows []setRow) map[uuid.UUID][]map[string]any {
	grouped := make(map[uuid.UUID][]map[string]any)
	for _, s := range rows {
		grouped[s.SessionID] = append(grouped[s.SessionID], map[string]any{
			"id":              s.ID,
			"setNumber":       s.SetNumber,
			"setType":         s.SetType,
			"weightKg":        s.WeightKg,
			"reps":            s.Reps,
			"rpe":             s.RPE,
			"durationSeconds": s.DurationSeconds,
			"distanceMeters":  s.DistanceMeters,
			"speedKph":        s.SpeedKph,
			"inclinePercent":  s.InclinePercent,
			"notes":           s.Notes,
			"completed":       s.Completed,
			"exerciseName":    s.ExerciseName,
			"exercise": map[string]any{
				"id":       s.ExerciseID,
				"name":     s.ExerciseName,
				"category": s.ExerciseCat,
			},
		})
	}
	return grouped
}

// OptionalField distinguishes three JSON states:
//   - Set == false: field was omitted from the JSON payload (leave DB value unchanged)
//   - Set == true, Valid == false: field was explicitly set to null (clear DB value to NULL)
//   - Set == true, Valid == true: field was set to a concrete Value
type OptionalField[T any] struct {
	Set   bool
	Valid bool
	Value T
}

func (o *OptionalField[T]) UnmarshalJSON(data []byte) error {
	o.Set = true
	trimmed := bytes.TrimSpace(data)
	if bytes.Equal(trimmed, []byte("null")) {
		o.Valid = false
		var zero T
		o.Value = zero
		return nil
	}
	var val T
	if err := json.Unmarshal(trimmed, &val); err != nil {
		return err
	}
	o.Valid = true
	o.Value = val
	return nil
}

// resolveSessionRating applies three-state semantics for workout session rating:
//   - omitted: updateRating=false (keep existing DB value)
//   - explicit null: updateRating=true, ratingVal=nil (clear DB value to NULL)
//   - 0: treated as explicit clear for backwards compatibility (updateRating=true, ratingVal=nil)
//   - 1..5: updateRating=true, ratingVal=&value
//   - <0 or >5: validation error
func resolveSessionRating(field OptionalField[int]) (updateRating bool, ratingVal *int, ok bool) {
	if !field.Set {
		return false, nil, true
	}
	if !field.Valid {
		return true, nil, true
	}
	if field.Value == 0 {
		return true, nil, true
	}
	if field.Value < 1 || field.Value > 5 {
		return false, nil, false
	}
	v := field.Value
	return true, &v, true
}

// resolveSessionVolume applies three-state semantics for totalVolumeKg:
//   - omitted: updateVolume=false
//   - explicit null or negative sentinel (<0): updateVolume=true, volumeVal=nil
//   - >=0: updateVolume=true, volumeVal=&value
func resolveSessionVolume(field OptionalField[float64]) (updateVolume bool, volumeVal *float64) {
	if !field.Set {
		return false, nil
	}
	if !field.Valid || field.Value < 0 {
		return true, nil
	}
	v := field.Value
	return true, &v
}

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
	q := r.URL.Query()
	limit := 20
	if sz, err := strconv.Atoi(q.Get("size")); err == nil && sz > 0 && sz <= 500 {
		limit = sz
	}

	fromTime, err := parseOptionalRFC3339(q.Get("from"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid 'from' timestamp")
		return
	}
	toTime, err := parseOptionalRFC3339(q.Get("to"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid 'to' timestamp")
		return
	}

	cursorParam := strings.TrimSpace(q.Get("cursor"))
	var hasCursor bool
	var cursorTime time.Time
	var cursorID uuid.UUID
	page := 0
	offset := 0
	if cursorParam != "" {
		cur, err := decodeSessionCursor(cursorParam)
		if err != nil {
			middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid cursor")
			return
		}
		hasCursor = true
		cursorTime = cur.StartedAt
		cursorID = cur.ID
	} else if pStr := strings.TrimSpace(q.Get("page")); pStr != "" {
		parsedPage, err := strconv.Atoi(pStr)
		if err != nil || parsedPage < 0 {
			middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid page number")
			return
		}
		page = parsedPage
		offset = page * limit
	}

	// Fetch limit + 1 to determine hasMore/nextCursor without an extra COUNT query.
	fetchLimit := limit + 1
	var rows pgx.Rows
	if hasCursor {
		rows, err = h.Store.PG.Query(r.Context(),
			`SELECT id, plan_id, day_id, session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes
			 FROM workout_sessions
			 WHERE user_id = $1
			   AND ($2::timestamptz IS NULL OR started_at >= $2)
			   AND ($3::timestamptz IS NULL OR started_at <= $3)
			   AND (started_at, id) < ($4, $5)
			 ORDER BY started_at DESC, id DESC
			 LIMIT $6`,
			uid, fromTime, toTime, cursorTime, cursorID, fetchLimit,
		)
	} else {
		rows, err = h.Store.PG.Query(r.Context(),
			`SELECT id, plan_id, day_id, session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes
			 FROM workout_sessions
			 WHERE user_id = $1
			   AND ($2::timestamptz IS NULL OR started_at >= $2)
			   AND ($3::timestamptz IS NULL OR started_at <= $3)
			 ORDER BY started_at DESC, id DESC
			 LIMIT $4 OFFSET $5`,
			uid, fromTime, toTime, fetchLimit, offset,
		)
	}
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch workout sessions")
		return
	}
	defer rows.Close()

	sessions := []map[string]any{}
	sessionIDs := []uuid.UUID{}
	var lastStartedAt time.Time
	var lastID uuid.UUID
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
			sessionIDs = append(sessionIDs, id)
			lastStartedAt = startedAt
			lastID = id
		}
	}

	hasMore := false
	var nextCursor *string
	if len(sessions) > limit {
		hasMore = true
		sessions = sessions[:limit]
		sessionIDs = sessionIDs[:limit]
		lastStartedAt = sessions[limit-1]["startedAt"].(time.Time)
		lastID = sessions[limit-1]["id"].(uuid.UUID)
		c := encodeSessionCursor(lastStartedAt, lastID)
		nextCursor = &c
	} else if len(sessions) > 0 && hasCursor {
		_ = lastStartedAt
		_ = lastID
	}

	// Single batched query for all sets belonging to the fetched sessions (no N+1).
	if len(sessionIDs) > 0 {
		setsBySession, err := h.loadSetsForSessions(r.Context(), sessionIDs)
		if err != nil {
			middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch exercise sets")
			return
		}
		for i, s := range sessions {
			sid := s["id"].(uuid.UUID)
			if list, ok := setsBySession[sid]; ok {
				sessions[i]["sets"] = list
			}
		}
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"content":    sessions,
		"nextCursor": nextCursor,
		"hasMore":    hasMore,
		"size":       limit,
		"page":       page,
		"last":       !hasMore,
	})
}

func (h *WorkoutHandler) GetWorkoutAnalytics(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	q := r.URL.Query()
	fromTime, err := parseOptionalRFC3339(q.Get("from"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid 'from' timestamp")
		return
	}
	toTime, err := parseOptionalRFC3339(q.Get("to"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid 'to' timestamp")
		return
	}
	cardioFilter := strings.TrimSpace(q.Get("cardioFilter"))
	if cardioFilter == "" {
		cardioFilter = "ALL"
	}
	strengthExercise := strings.TrimSpace(q.Get("strengthExercise"))

	// 1. Discover all distinct cardio and strength exercise names across ALL history.
	exRows, err := h.Store.PG.Query(r.Context(),
		`SELECT e.name, e.category, COUNT(*) AS cnt
		 FROM exercise_sets s
		 JOIN workout_sessions ws ON ws.id = s.session_id
		 JOIN exercises e ON e.id = s.exercise_id
		 WHERE ws.user_id = $1
		   AND s.completed = true
		 GROUP BY e.name, e.category`,
		uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch exercise catalog")
		return
	}
	cardioSet := make(map[string]struct{})
	strengthCounts := make(map[string]int)
	for exRows.Next() {
		var name, cat string
		var cnt int
		if err := exRows.Scan(&name, &cat, &cnt); err == nil {
			if isCardioExerciseNameGo(name, cat) {
				cardioSet[name] = struct{}{}
			} else {
				strengthCounts[name] += cnt
			}
		}
	}
	exRows.Close()

	cardioNames := make([]string, 0, len(cardioSet))
	for n := range cardioSet {
		cardioNames = append(cardioNames, n)
	}
	sort.Strings(cardioNames)

	type nameCount struct {
		name  string
		count int
	}
	strengthList := make([]nameCount, 0, len(strengthCounts))
	for n, c := range strengthCounts {
		strengthList = append(strengthList, nameCount{name: n, count: c})
	}
	sort.Slice(strengthList, func(i, j int) bool {
		if strengthList[i].count != strengthList[j].count {
			return strengthList[i].count > strengthList[j].count
		}
		return strengthList[i].name < strengthList[j].name
	})
	strengthNames := make([]string, 0, len(strengthList))
	for _, sc := range strengthList {
		strengthNames = append(strengthNames, sc.name)
	}
	if strengthExercise == "" && len(strengthNames) > 0 {
		strengthExercise = strengthNames[0]
	}

	var cardioFilterPtr *string
	if cardioFilter != "" && !strings.EqualFold(cardioFilter, "ALL") {
		cardioFilterPtr = &cardioFilter
	}

	// 2. Cardio daily aggregation + exact overall summary directly in PostgreSQL.
	cardioQuery := `
		WITH cardio_sets AS (
			SELECT
				ws.id AS session_id,
				TO_CHAR(COALESCE(ws.started_at, ws.completed_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date_key,
				COALESCE(s.duration_seconds, 0)::double precision AS dur_s,
				CASE
					WHEN COALESCE(s.distance_meters, 0) > 0 THEN s.distance_meters::double precision / 1000.0
					WHEN COALESCE(s.speed_kph, 0) > 0 AND COALESCE(s.duration_seconds, 0) > 0
						THEN s.speed_kph::double precision * (s.duration_seconds::double precision / 3600.0)
					ELSE 0
				END AS eff_dist_km,
				CASE
					WHEN COALESCE(s.speed_kph, 0) > 0 THEN s.speed_kph::double precision
					WHEN COALESCE(s.distance_meters, 0) > 0 AND COALESCE(s.duration_seconds, 0) > 0
						THEN (s.distance_meters::double precision / 1000.0) / (s.duration_seconds::double precision / 3600.0)
					ELSE 0
				END AS eff_speed_kph,
				s.incline_percent::double precision AS incline_pct,
				CASE
					WHEN (
						COALESCE(s.distance_meters, 0) > 0
						OR (COALESCE(s.speed_kph, 0) > 0 AND COALESCE(s.duration_seconds, 0) > 0)
					) AND COALESCE(s.duration_seconds, 0) > 0
						THEN true
					ELSE false
				END AS has_pace_pair
			FROM exercise_sets s
			JOIN workout_sessions ws ON ws.id = s.session_id
			JOIN exercises e ON e.id = s.exercise_id
			WHERE ws.user_id = $1
			  AND s.completed = true
			  AND ($2::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) >= $2)
			  AND ($3::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) <= $3)
			  AND ` + isCardioSQL("e") + `
			  AND ($4::text IS NULL OR e.name = $4)
		)
		SELECT
			date_key,
			COALESCE(SUM(eff_dist_km), 0) AS total_km,
			COALESCE(SUM(dur_s), 0) AS total_dur_s,
			COALESCE(SUM(CASE WHEN has_pace_pair THEN eff_dist_km ELSE 0 END), 0) AS paced_km,
			COALESCE(SUM(CASE WHEN has_pace_pair THEN dur_s ELSE 0 END), 0) AS paced_dur_s,
			COALESCE(SUM(CASE WHEN NOT has_pace_pair AND eff_speed_kph > 0 AND dur_s > 0 THEN eff_speed_kph * dur_s ELSE 0 END), 0) AS speed_weighted_sum,
			COALESCE(SUM(CASE WHEN NOT has_pace_pair AND eff_speed_kph > 0 AND dur_s > 0 THEN dur_s ELSE 0 END), 0) AS speed_dur_s,
			COALESCE(AVG(CASE WHEN NOT has_pace_pair AND eff_speed_kph > 0 THEN eff_speed_kph END), 0) AS speed_simple_avg,
			COALESCE(MAX(eff_speed_kph), 0) AS peak_speed_kph,
			AVG(incline_pct) AS avg_incline_pct,
			COUNT(DISTINCT session_id) AS sessions_count
		FROM cardio_sets
		WHERE eff_dist_km > 0 OR eff_speed_kph > 0 OR dur_s > 0
		GROUP BY date_key
		ORDER BY date_key ASC`

	cRows, err := h.Store.PG.Query(r.Context(), cardioQuery, uid, fromTime, toTime, cardioFilterPtr)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to aggregate cardio analytics")
		return
	}
	defer cRows.Close()

	cardioDays := []map[string]any{}
	var sumTotalKm, sumTotalDurS, sumPacedKm, sumPacedDurS, sumSpeedWeighted, sumSpeedDurS, peakSpeedAll float64
	var simpleSpeedDays []float64
	var cardioSessionsTotal int

	for cRows.Next() {
		var dateKey string
		var totalKm, totalDurS, pacedKm, pacedDurS, speedWeighted, speedDurS, speedSimpleAvg, peakSpd float64
		var avgIncline *float64
		var sessCnt int
		if err := cRows.Scan(&dateKey, &totalKm, &totalDurS, &pacedKm, &pacedDurS, &speedWeighted, &speedDurS, &speedSimpleAvg, &peakSpd, &avgIncline, &sessCnt); err == nil {
			avgSpd := 0.0
			if pacedKm > 0 && pacedDurS > 0 {
				avgSpd = pacedKm / (pacedDurS / 3600.0)
			} else if speedDurS > 0 {
				avgSpd = speedWeighted / speedDurS
			} else if speedSimpleAvg > 0 {
				avgSpd = speedSimpleAvg
			}
			var inclineOut *float64
			if avgIncline != nil {
				v := roundTo(*avgIncline, 1)
				inclineOut = &v
			}
			cardioDays = append(cardioDays, map[string]any{
				"dateKey":              dateKey,
				"distanceKm":           roundTo(totalKm, 2),
				"avgSpeedKmh":          roundTo(avgSpd, 1),
				"peakSpeedKmh":         roundTo(peakSpd, 1),
				"durationMinutes":      int(math.Round(totalDurS / 60.0)),
				"pacedDurationMinutes": int(math.Round(pacedDurS / 60.0)),
				"avgInclinePct":        inclineOut,
				"sessionsCount":        sessCnt,
			})
			sumTotalKm += totalKm
			sumTotalDurS += totalDurS
			sumPacedKm += pacedKm
			sumPacedDurS += pacedDurS
			sumSpeedWeighted += speedWeighted
			sumSpeedDurS += speedDurS
			if speedSimpleAvg > 0 {
				simpleSpeedDays = append(simpleSpeedDays, speedSimpleAvg)
			}
			if peakSpd > peakSpeedAll {
				peakSpeedAll = peakSpd
			}
			cardioSessionsTotal += sessCnt
		}
	}
	cRows.Close()

	overallAvgSpeed := 0.0
	if sumPacedKm > 0 && sumPacedDurS > 0 {
		overallAvgSpeed = sumPacedKm / (sumPacedDurS / 3600.0)
	} else if sumSpeedDurS > 0 {
		overallAvgSpeed = sumSpeedWeighted / sumSpeedDurS
	} else if len(simpleSpeedDays) > 0 {
		sum := 0.0
		for _, v := range simpleSpeedDays {
			sum += v
		}
		overallAvgSpeed = sum / float64(len(simpleSpeedDays))
	}

	// Exact distinct cardio session count across full range
	_ = h.Store.PG.QueryRow(r.Context(),
		`SELECT COUNT(DISTINCT ws.id)
		 FROM exercise_sets s
		 JOIN workout_sessions ws ON ws.id = s.session_id
		 JOIN exercises e ON e.id = s.exercise_id
		 WHERE ws.user_id = $1
		   AND s.completed = true
		   AND ($2::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) >= $2)
		   AND ($3::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) <= $3)
		   AND `+isCardioSQL("e")+`
		   AND ($4::text IS NULL OR e.name = $4)
		   AND (COALESCE(s.distance_meters, 0) > 0 OR COALESCE(s.speed_kph, 0) > 0 OR COALESCE(s.duration_seconds, 0) > 0)`,
		uid, fromTime, toTime, cardioFilterPtr,
	).Scan(&cardioSessionsTotal)

	// 3. Recent 20 cardio logs
	logRows, err := h.Store.PG.Query(r.Context(),
		`SELECT s.id,
		        TO_CHAR(COALESCE(ws.started_at, ws.completed_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date_key,
		        e.name,
		        COALESCE(s.distance_meters, 0)::double precision,
		        COALESCE(s.speed_kph, 0)::double precision,
		        COALESCE(s.duration_seconds, 0),
		        s.incline_percent::double precision
		 FROM exercise_sets s
		 JOIN workout_sessions ws ON ws.id = s.session_id
		 JOIN exercises e ON e.id = s.exercise_id
		 WHERE ws.user_id = $1
		   AND s.completed = true
		   AND ($2::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) >= $2)
		   AND ($3::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) <= $3)
		   AND `+isCardioSQL("e")+`
		   AND ($4::text IS NULL OR e.name = $4)
		   AND (COALESCE(s.distance_meters, 0) > 0 OR COALESCE(s.speed_kph, 0) > 0 OR COALESCE(s.duration_seconds, 0) > 0)
		 ORDER BY COALESCE(ws.started_at, ws.completed_at) DESC, s.created_at DESC
		 LIMIT 20`,
		uid, fromTime, toTime, cardioFilterPtr,
	)
	cardioLogs := []map[string]any{}
	if err == nil {
		for logRows.Next() {
			var id uuid.UUID
			var dateKey, exName string
			var distM, speedKph float64
			var durSec int
			var incline *float64
			if err := logRows.Scan(&id, &dateKey, &exName, &distM, &speedKph, &durSec, &incline); err == nil {
				distKm := distM / 1000.0
				durMin := float64(durSec) / 60.0
				if distKm == 0 && speedKph > 0 && durMin > 0 {
					distKm = speedKph * (durMin / 60.0)
				}
				if speedKph == 0 && distKm > 0 && durMin > 0 {
					speedKph = distKm / (durMin / 60.0)
				}
				cardioLogs = append(cardioLogs, map[string]any{
					"id":              id,
					"dateKey":         dateKey,
					"exerciseName":    exName,
					"distanceKm":      roundTo(distKm, 2),
					"speedKmh":        roundTo(speedKph, 1),
					"durationMinutes": roundTo(durMin, 1),
					"inclinePct":      incline,
				})
			}
		}
		logRows.Close()
	}

	// 4. Strength daily aggregation + exact overall summary directly in PostgreSQL.
	strengthDays := []map[string]any{}
	strengthSummary := map[string]any{
		"bestWeight":           0.0,
		"best1Rm":              0.0,
		"totalVolume":          0,
		"sessionsCount":        0,
		"activeDays":           0,
		"assistedSetsCount":    0,
		"assistedVolume":       0,
		"bestAssistedWeight":   nil,
		"bestAssistedSetLabel": "",
	}
	if strengthExercise != "" {
		sRows, err := h.Store.PG.Query(r.Context(),
			`WITH str_sets AS (
				SELECT
					ws.id AS session_id,
					TO_CHAR(COALESCE(ws.started_at, ws.completed_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date_key,
					COALESCE(s.weight_kg, 0)::double precision AS w,
					COALESCE(s.reps, 0) AS r,
					UPPER(COALESCE(s.set_type, 'WORKING')) AS stype
				FROM exercise_sets s
				JOIN workout_sessions ws ON ws.id = s.session_id
				JOIN exercises e ON e.id = s.exercise_id
				WHERE ws.user_id = $1
				  AND s.completed = true
				  AND e.name = $2
				  AND ($3::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) >= $3)
				  AND ($4::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) <= $4)
			)
			SELECT
				date_key,
				COALESCE(MAX(CASE WHEN stype NOT IN ('WARMUP', 'ASSISTED') THEN w END), 0) AS max_w,
				COALESCE(MAX(CASE WHEN stype NOT IN ('WARMUP', 'ASSISTED') AND w > 0 AND r > 0
					THEN CASE WHEN r = 1 THEN w ELSE w * (1 + r / 30.0) END END), 0) AS best_1rm,
				COALESCE(SUM(CASE WHEN stype NOT IN ('WARMUP', 'ASSISTED') THEN w * r ELSE 0 END), 0) AS vol_kg,
				COUNT(*) FILTER (WHERE stype NOT IN ('WARMUP', 'ASSISTED')) AS working_sets,
				COUNT(*) FILTER (WHERE stype = 'ASSISTED') AS assisted_sets,
				COALESCE(SUM(CASE WHEN stype = 'ASSISTED' THEN w * r ELSE 0 END), 0) AS assisted_vol,
				MIN(CASE WHEN stype = 'ASSISTED' AND r > 0 THEN w END) AS min_assist_w,
				COUNT(DISTINCT session_id) AS sessions_count,
				(SELECT r FROM str_sets ss2 WHERE ss2.date_key = str_sets.date_key AND ss2.stype NOT IN ('WARMUP', 'ASSISTED') ORDER BY ss2.w DESC, ss2.r DESC LIMIT 1) AS best_w_reps,
				(SELECT r FROM str_sets ss3 WHERE ss3.date_key = str_sets.date_key AND ss3.stype = 'ASSISTED' AND ss3.r > 0 ORDER BY ss3.w ASC, ss3.r DESC LIMIT 1) AS best_assist_reps
			FROM str_sets
			GROUP BY date_key
			ORDER BY date_key ASC`,
			uid, strengthExercise, fromTime, toTime,
		)
		if err == nil {
			defer sRows.Close()
			var bestWeight, best1Rm, totalVol, totalAssistedVol float64
			var totalAssistedSets int
			var bestAssistW *float64
			var bestAssistReps int
			var bestAssistLabel string

			for sRows.Next() {
				var dateKey string
				var maxW, day1Rm, dayVol, dayAssistVol float64
				var workingCnt, assistCnt, sessCnt int
				var minAssistW *float64
				var bestWReps, dayAssistReps *int
				if err := sRows.Scan(&dateKey, &maxW, &day1Rm, &dayVol, &workingCnt, &assistCnt, &dayAssistVol, &minAssistW, &sessCnt, &bestWReps, &dayAssistReps); err == nil {
					dayAssistLabel := ""
					if minAssistW != nil && dayAssistReps != nil {
						dayAssistLabel = strconv.FormatFloat(roundTo(*minAssistW, 1), 'f', -1, 64) + "kg assist × " + strconv.Itoa(*dayAssistReps)
					}
					bestSetLabel := "Warm-up only"
					if workingCnt > 0 && bestWReps != nil {
						bestSetLabel = strconv.FormatFloat(roundTo(maxW, 1), 'f', -1, 64) + "kg × " + strconv.Itoa(*bestWReps)
					} else if assistCnt > 0 {
						if dayAssistLabel != "" {
							bestSetLabel = dayAssistLabel
						} else {
							bestSetLabel = "Assisted only"
						}
					}
					var dayAssistOut *float64
					if minAssistW != nil {
						v := roundTo(*minAssistW, 1)
						dayAssistOut = &v
					}
					strengthDays = append(strengthDays, map[string]any{
						"dateKey":              dateKey,
						"maxWeightKg":          roundTo(maxW, 1),
						"est1RmKg":             roundTo(day1Rm, 1),
						"volumeKg":             int(math.Round(dayVol)),
						"bestSetLabel":         bestSetLabel,
						"workingSetsCount":     workingCnt,
						"assistedSetsCount":    assistCnt,
						"assistedBestWeightKg": dayAssistOut,
						"assistedBestSetLabel": dayAssistLabel,
						"sessionsCount":        sessCnt,
					})
					if maxW > bestWeight {
						bestWeight = maxW
					}
					if day1Rm > best1Rm {
						best1Rm = day1Rm
					}
					totalVol += dayVol
					totalAssistedSets += assistCnt
					totalAssistedVol += dayAssistVol
					if minAssistW != nil && dayAssistReps != nil {
						if bestAssistW == nil || *minAssistW < *bestAssistW || (*minAssistW == *bestAssistW && *dayAssistReps > bestAssistReps) {
							v := roundTo(*minAssistW, 1)
							bestAssistW = &v
							bestAssistReps = *dayAssistReps
							bestAssistLabel = dayAssistLabel
						}
					}
				}
			}

			var exactSessionsCount int
			_ = h.Store.PG.QueryRow(r.Context(),
				`SELECT COUNT(DISTINCT ws.id)
				 FROM exercise_sets s
				 JOIN workout_sessions ws ON ws.id = s.session_id
				 JOIN exercises e ON e.id = s.exercise_id
				 WHERE ws.user_id = $1
				   AND s.completed = true
				   AND e.name = $2
				   AND ($3::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) >= $3)
				   AND ($4::timestamptz IS NULL OR COALESCE(ws.started_at, ws.completed_at) <= $4)`,
				uid, strengthExercise, fromTime, toTime,
			).Scan(&exactSessionsCount)

			strengthSummary = map[string]any{
				"bestWeight":           roundTo(bestWeight, 1),
				"best1Rm":              roundTo(best1Rm, 1),
				"totalVolume":          int(math.Round(totalVol)),
				"sessionsCount":        exactSessionsCount,
				"activeDays":           len(strengthDays),
				"assistedSetsCount":    totalAssistedSets,
				"assistedVolume":       int(math.Round(totalAssistedVol)),
				"bestAssistedWeight":   bestAssistW,
				"bestAssistedSetLabel": bestAssistLabel,
			}
		}
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"cardioNames":      cardioNames,
		"strengthNames":    strengthNames,
		"strengthExercise": strengthExercise,
		"cardioDays":       cardioDays,
		"cardioSummary": map[string]any{
			"totalKm":       roundTo(sumTotalKm, 2),
			"totalMin":      int(math.Round(sumTotalDurS / 60.0)),
			"pacedMin":      int(math.Round(sumPacedDurS / 60.0)),
			"avgSpeedKmh":   roundTo(overallAvgSpeed, 1),
			"peakSpeedKmh":  roundTo(peakSpeedAll, 1),
			"sessionsCount": cardioSessionsTotal,
			"activeDays":    len(cardioDays),
		},
		"cardioLogs":      cardioLogs,
		"strengthDays":    strengthDays,
		"strengthSummary": strengthSummary,
	})
}

type exerciseRefPayload struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type sessionSetPayload struct {
	ID              *string             `json:"id"`
	Exercise        *exerciseRefPayload `json:"exercise"`
	SetNumber       int                 `json:"setNumber"`
	SetType         string              `json:"setType"`
	WeightKg        *float64            `json:"weightKg"`
	Reps            *int                `json:"reps"`
	RPE             *float64            `json:"rpe"`
	DurationSeconds *int                `json:"durationSeconds"`
	DistanceMeters  *float64            `json:"distanceMeters"`
	SpeedKph        *float64            `json:"speedKph"`
	InclinePercent  *float64            `json:"inclinePercent"`
	Notes           *string             `json:"notes"`
	Completed       *bool               `json:"completed"`
}

func validateSessionSet(s sessionSetPayload) string {
	if s.WeightKg != nil && *s.WeightKg < 0 {
		return "Set weight must be 0 or greater"
	}
	if s.Reps != nil && *s.Reps < 0 {
		return "Set reps must be 0 or greater"
	}
	if s.RPE != nil && *s.RPE < 0 {
		return "Set RPE must be 0 or greater"
	}
	if s.DurationSeconds != nil && *s.DurationSeconds < 0 {
		return "Set duration must be 0 or greater"
	}
	if s.DistanceMeters != nil && *s.DistanceMeters < 0 {
		return "Set distance must be 0 or greater"
	}
	if s.SpeedKph != nil && *s.SpeedKph < 0 {
		return "Set speed must be 0 or greater"
	}
	if s.InclinePercent != nil && *s.InclinePercent < 0 {
		return "Set incline must be 0 or greater"
	}
	if s.Exercise == nil || (strings.TrimSpace(s.Exercise.ID) == "" && strings.TrimSpace(s.Exercise.Name) == "") {
		return "Each set must include an exercise id or name"
	}
	return ""
}

func normalizeIdempotencyKey(raw string) *string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	if len(trimmed) > 128 {
		trimmed = trimmed[:128]
	}
	return &trimmed
}

func (h *WorkoutHandler) resolveExerciseIDTx(ctx context.Context, tx pgx.Tx, uid uuid.UUID, exObj *exerciseRefPayload) (uuid.UUID, string, error) {
	if exObj != nil && strings.TrimSpace(exObj.ID) != "" {
		if id, err := uuid.Parse(strings.TrimSpace(exObj.ID)); err == nil {
			var name string
			err := tx.QueryRow(ctx,
				`SELECT name FROM exercises WHERE id=$1 AND (is_custom = false OR created_by = $2)`,
				id, uid,
			).Scan(&name)
			if err == nil {
				return id, name, nil
			}
			return uuid.Nil, "", errors.New("exercise not found")
		}
	}
	name := ""
	if exObj != nil {
		name = strings.TrimSpace(exObj.Name)
	}
	if name == "" {
		return uuid.Nil, "", errors.New("exercise id or name is required")
	}
	var id uuid.UUID
	var foundName string
	err := tx.QueryRow(ctx,
		`SELECT id, name FROM exercises
		 WHERE LOWER(name) = LOWER($1) AND (is_custom = false OR created_by = $2)
		 ORDER BY is_custom ASC LIMIT 1`,
		name, uid,
	).Scan(&id, &foundName)
	if err == nil {
		return id, foundName, nil
	}
	id = uuid.New()
	_, err = tx.Exec(ctx,
		`INSERT INTO exercises (id, name, category, is_custom, created_by, created_at, updated_at)
		 VALUES ($1, $2, 'COMPOUND', true, $3, NOW(), NOW())`,
		id, name, uid,
	)
	return id, name, err
}

func (h *WorkoutHandler) loadSessionByID(ctx context.Context, uid, sessionID uuid.UUID) (map[string]any, error) {
	var id uuid.UUID
	var planID, dayID *uuid.UUID
	var name, notes *string
	var startedAt time.Time
	var completedAt *time.Time
	var duration, rating *int
	var volume *float64
	err := h.Store.PG.QueryRow(ctx,
		`SELECT id, plan_id, day_id, session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes
		 FROM workout_sessions WHERE id=$1 AND user_id=$2`,
		sessionID, uid,
	).Scan(&id, &planID, &dayID, &name, &startedAt, &completedAt, &duration, &volume, &rating, &notes)
	if err != nil {
		return nil, err
	}
	return map[string]any{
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
		"sets":            h.loadSessionSets(ctx, id),
	}, nil
}

func (h *WorkoutHandler) findSessionByIdempotencyKey(ctx context.Context, uid uuid.UUID, key string) (map[string]any, error) {
	var sessionID uuid.UUID
	err := h.Store.PG.QueryRow(ctx,
		`SELECT id FROM workout_sessions WHERE user_id=$1 AND idempotency_key=$2`,
		uid, key,
	).Scan(&sessionID)
	if err != nil {
		return nil, err
	}
	return h.loadSessionByID(ctx, uid, sessionID)
}

func (h *WorkoutHandler) CreateSession(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		PlanID          *string             `json:"planId"`
		DayID           *string             `json:"dayId"`
		SessionName     *string             `json:"sessionName"`
		StartedAt       *string             `json:"startedAt"`
		CompletedAt     *string             `json:"completedAt"`
		DurationMinutes *int                `json:"durationMinutes"`
		TotalVolumeKg   *float64            `json:"totalVolumeKg"`
		Rating          OptionalField[int]  `json:"rating"`
		Notes           *string             `json:"notes"`
		IdempotencyKey  *string             `json:"idempotencyKey"`
		Sets            []sessionSetPayload `json:"sets"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session payload")
		return
	}

	// Validate rating & every set before opening a write transaction.
	_, ratingVal, validRating := resolveSessionRating(body.Rating)
	if !validRating {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Rating must be between 1 and 5, 0, or null")
		return
	}
	for _, s := range body.Sets {
		if msg := validateSessionSet(s); msg != "" {
			middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", msg)
			return
		}
	}

	rawKey := r.Header.Get("Idempotency-Key")
	if strings.TrimSpace(rawKey) == "" && body.IdempotencyKey != nil {
		rawKey = *body.IdempotencyKey
	}
	idemKey := normalizeIdempotencyKey(rawKey)
	if idemKey != nil {
		if existing, err := h.findSessionByIdempotencyKey(r.Context(), uid, *idemKey); err == nil {
			middleware.WriteJSON(w, http.StatusOK, existing)
			return
		}
	}

	var planUUID, dayUUID *uuid.UUID
	if body.PlanID != nil && strings.TrimSpace(*body.PlanID) != "" {
		if parsed, err := uuid.Parse(strings.TrimSpace(*body.PlanID)); err == nil {
			planUUID = &parsed
		}
	}
	if body.DayID != nil && strings.TrimSpace(*body.DayID) != "" {
		if parsed, err := uuid.Parse(strings.TrimSpace(*body.DayID)); err == nil {
			dayUUID = &parsed
		}
	}
	startedAt := time.Now().UTC()
	if body.StartedAt != nil && strings.TrimSpace(*body.StartedAt) != "" {
		if parsed, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(*body.StartedAt)); err == nil {
			startedAt = parsed.UTC()
		}
	}
	var completedAt *time.Time
	if body.CompletedAt != nil && strings.TrimSpace(*body.CompletedAt) != "" {
		if parsed, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(*body.CompletedAt)); err == nil {
			u := parsed.UTC()
			completedAt = &u
		}
	}

	var volVal *float64
	if body.TotalVolumeKg != nil && *body.TotalVolumeKg >= 0 {
		volVal = body.TotalVolumeKg
	}

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not start transaction")
		return
	}
	defer tx.Rollback(r.Context())

	id := uuid.New()
	_, err = tx.Exec(r.Context(),
		`INSERT INTO workout_sessions (id, user_id, plan_id, day_id, session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes, idempotency_key, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())`,
		id, uid, planUUID, dayUUID, body.SessionName, startedAt, completedAt, body.DurationMinutes, volVal, ratingVal, body.Notes, idemKey,
	)
	if err != nil {
		if idemKey != nil && strings.Contains(err.Error(), "23505") {
			_ = tx.Rollback(r.Context())
			if existing, lookupErr := h.findSessionByIdempotencyKey(r.Context(), uid, *idemKey); lookupErr == nil {
				middleware.WriteJSON(w, http.StatusOK, existing)
				return
			}
		}
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create workout session")
		return
	}

	for idx, s := range body.Sets {
		exID, _, err := h.resolveExerciseIDTx(r.Context(), tx, uid, s.Exercise)
		if err != nil {
			middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Could not resolve exercise for set")
			return
		}
		setType := strings.ToUpper(strings.TrimSpace(s.SetType))
		if setType == "" {
			setType = "WORKING"
		}
		completed := true
		if s.Completed != nil {
			completed = *s.Completed
		}
		setNum := s.SetNumber
		if setNum <= 0 {
			setNum = idx + 1
		}
		_, err = tx.Exec(r.Context(),
			`INSERT INTO exercise_sets (id, session_id, exercise_id, set_number, set_type, weight_kg, reps, rpe, duration_seconds, distance_meters, speed_kph, incline_percent, notes, completed, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())`,
			uuid.New(), id, exID, setNum, setType, s.WeightKg, s.Reps, s.RPE, s.DurationSeconds, s.DistanceMeters, s.SpeedKph, s.InclinePercent, s.Notes, completed,
		)
		if err != nil {
			middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not save workout sets")
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit workout session")
		return
	}

	created, err := h.loadSessionByID(r.Context(), uid, id)
	if err != nil {
		middleware.WriteJSON(w, http.StatusCreated, map[string]any{"id": id})
		return
	}
	middleware.WriteJSON(w, http.StatusCreated, created)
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
		SessionName     *string                `json:"sessionName"`
		StartedAt       *string                `json:"startedAt"`
		CompletedAt     *string                `json:"completedAt"`
		DurationMinutes *int                   `json:"durationMinutes"`
		TotalVolumeKg   OptionalField[float64] `json:"totalVolumeKg"`
		Rating          OptionalField[int]     `json:"rating"`
		Notes           *string                `json:"notes"`
		Sets            *[]sessionSetPayload   `json:"sets"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid session payload")
		return
	}
	var startedAt, completedAt *time.Time
	if body.StartedAt != nil && strings.TrimSpace(*body.StartedAt) != "" {
		if parsed, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(*body.StartedAt)); err == nil {
			u := parsed.UTC()
			startedAt = &u
		}
	}
	if body.CompletedAt != nil && strings.TrimSpace(*body.CompletedAt) != "" {
		if parsed, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(*body.CompletedAt)); err == nil {
			u := parsed.UTC()
			completedAt = &u
		}
	}
	updateVolume, vol := resolveSessionVolume(body.TotalVolumeKg)
	updateRating, rating, validRating := resolveSessionRating(body.Rating)
	if !validRating {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Rating must be between 1 and 5, 0, or null")
		return
	}
	if body.Sets != nil {
		for _, s := range *body.Sets {
			if msg := validateSessionSet(s); msg != "" {
				middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", msg)
				return
			}
		}
	}

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not start transaction")
		return
	}
	defer tx.Rollback(r.Context())

	var savedName, savedNotes *string
	var savedStartedAt time.Time
	var savedCompletedAt *time.Time
	var savedDuration, savedRating *int
	var savedVolume *float64
	err = tx.QueryRow(r.Context(),
		`UPDATE workout_sessions
		 SET session_name = COALESCE($1, session_name),
		     started_at = COALESCE($2, started_at),
		     completed_at = COALESCE($3, completed_at),
		     duration_minutes = COALESCE($4, duration_minutes),
		     total_volume_kg = CASE WHEN $5::boolean THEN $6 ELSE total_volume_kg END,
		     rating = CASE WHEN $7::boolean THEN $8 ELSE rating END,
		     notes = COALESCE($9, notes),
		     updated_at = NOW()
		 WHERE id=$10 AND user_id=$11
		 RETURNING session_name, started_at, completed_at, duration_minutes, total_volume_kg, rating, notes`,
		body.SessionName, startedAt, completedAt, body.DurationMinutes,
		updateVolume, vol,
		updateRating, rating,
		body.Notes, sessionID, uid,
	).Scan(&savedName, &savedStartedAt, &savedCompletedAt, &savedDuration, &savedVolume, &savedRating, &savedNotes)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Workout session not found")
		return
	}

	if body.Sets != nil {
		// Load existing set IDs belonging to this session to prevent IDOR / cross-session writes.
		existingIDs := make(map[uuid.UUID]struct{})
		exRows, err := tx.Query(r.Context(), `SELECT id FROM exercise_sets WHERE session_id=$1`, sessionID)
		if err != nil {
			middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to load existing sets")
			return
		}
		for exRows.Next() {
			var sid uuid.UUID
			if err := exRows.Scan(&sid); err == nil {
				existingIDs[sid] = struct{}{}
			}
		}
		exRows.Close()

		retained := make(map[uuid.UUID]struct{})
		for idx, s := range *body.Sets {
			exID, _, err := h.resolveExerciseIDTx(r.Context(), tx, uid, s.Exercise)
			if err != nil {
				middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Could not resolve exercise for set")
				return
			}
			setType := strings.ToUpper(strings.TrimSpace(s.SetType))
			if setType == "" {
				setType = "WORKING"
			}
			completed := true
			if s.Completed != nil {
				completed = *s.Completed
			}
			setNum := s.SetNumber
			if setNum <= 0 {
				setNum = idx + 1
			}

			if s.ID != nil && strings.TrimSpace(*s.ID) != "" {
				parsedSetID, err := uuid.Parse(strings.TrimSpace(*s.ID))
				if err != nil {
					middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid set id")
					return
				}
				if _, ok := existingIDs[parsedSetID]; !ok {
					middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Set not found in session")
					return
				}
				_, err = tx.Exec(r.Context(),
					`UPDATE exercise_sets
					 SET exercise_id=$1, set_number=$2, set_type=$3, weight_kg=$4, reps=$5, rpe=$6,
					     duration_seconds=$7, distance_meters=$8, speed_kph=$9, incline_percent=$10,
					     notes=$11, completed=$12, updated_at=NOW()
					 WHERE id=$13 AND session_id=$14`,
					exID, setNum, setType, s.WeightKg, s.Reps, s.RPE,
					s.DurationSeconds, s.DistanceMeters, s.SpeedKph, s.InclinePercent,
					s.Notes, completed, parsedSetID, sessionID,
				)
				if err != nil {
					middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to update workout set")
					return
				}
				retained[parsedSetID] = struct{}{}
			} else {
				_, err = tx.Exec(r.Context(),
					`INSERT INTO exercise_sets (id, session_id, exercise_id, set_number, set_type, weight_kg, reps, rpe, duration_seconds, distance_meters, speed_kph, incline_percent, notes, completed, created_at, updated_at)
					 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())`,
					uuid.New(), sessionID, exID, setNum, setType, s.WeightKg, s.Reps, s.RPE, s.DurationSeconds, s.DistanceMeters, s.SpeedKph, s.InclinePercent, s.Notes, completed,
				)
				if err != nil {
					middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to insert workout set")
					return
				}
			}
		}

		// Delete any sets omitted from the updated list
		for oldID := range existingIDs {
			if _, keep := retained[oldID]; !keep {
				if _, err := tx.Exec(r.Context(), `DELETE FROM exercise_sets WHERE id=$1 AND session_id=$2`, oldID, sessionID); err != nil {
					middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to remove deleted workout set")
					return
				}
			}
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit session update")
		return
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":              sessionID,
		"sessionName":     savedName,
		"startedAt":       savedStartedAt,
		"completedAt":     savedCompletedAt,
		"durationMinutes": savedDuration,
		"totalVolumeKg":   savedVolume,
		"rating":          savedRating,
		"notes":           savedNotes,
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
		DistanceMeters  *float64 `json:"distanceMeters"`
		SpeedKph        *float64 `json:"speedKph"`
		InclinePercent  *float64 `json:"inclinePercent"`
		Notes           *string  `json:"notes"`
		Completed       *bool    `json:"completed"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid set payload")
		return
	}
	if (body.DistanceMeters != nil && *body.DistanceMeters < 0) ||
		(body.SpeedKph != nil && *body.SpeedKph < 0) ||
		(body.InclinePercent != nil && *body.InclinePercent < 0) ||
		(body.DurationSeconds != nil && *body.DurationSeconds < 0) {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Cardio metrics must be 0 or greater")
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
		`INSERT INTO exercise_sets (id, session_id, exercise_id, set_number, set_type, weight_kg, reps, rpe, duration_seconds, distance_meters, speed_kph, incline_percent, notes, completed, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())`,
		setID, sessionID, exID, setNum, setType, body.WeightKg, body.Reps, body.RPE, body.DurationSeconds, body.DistanceMeters, body.SpeedKph, body.InclinePercent, body.Notes, completed,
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
		"distanceMeters":  body.DistanceMeters,
		"speedKph":        body.SpeedKph,
		"inclinePercent":  body.InclinePercent,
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
		DistanceMeters  *float64 `json:"distanceMeters"`
		SpeedKph        *float64 `json:"speedKph"`
		InclinePercent  *float64 `json:"inclinePercent"`
		Notes           *string  `json:"notes"`
		Completed       *bool    `json:"completed"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid set payload")
		return
	}
	if (body.DistanceMeters != nil && *body.DistanceMeters < 0) ||
		(body.SpeedKph != nil && *body.SpeedKph < 0) ||
		(body.InclinePercent != nil && *body.InclinePercent < 0) ||
		(body.DurationSeconds != nil && *body.DurationSeconds < 0) {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Cardio metrics must be 0 or greater")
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
		     distance_meters = COALESCE($7, distance_meters),
		     speed_kph = COALESCE($8, speed_kph),
		     incline_percent = COALESCE($9, incline_percent),
		     notes = COALESCE($10, notes),
		     completed = COALESCE($11, completed),
		     updated_at = NOW()
		 WHERE id=$12 AND session_id=$13`,
		exIDPtr, setType, body.WeightKg, body.Reps, body.RPE, body.DurationSeconds, body.DistanceMeters, body.SpeedKph, body.InclinePercent, body.Notes, body.Completed, setID, sessionID,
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

func (h *WorkoutHandler) loadSetsForSessions(ctx context.Context, sessionIDs []uuid.UUID) (map[uuid.UUID][]map[string]any, error) {
	if len(sessionIDs) == 0 {
		return map[uuid.UUID][]map[string]any{}, nil
	}
	rows, err := h.Store.PG.Query(ctx,
		`SELECT s.session_id, s.id, s.set_number, s.set_type, s.weight_kg, s.reps, s.rpe,
		        s.duration_seconds, s.distance_meters, s.speed_kph, s.incline_percent,
		        s.notes, s.completed, e.id, e.name, e.category
		 FROM exercise_sets s
		 JOIN exercises e ON e.id = s.exercise_id
		 WHERE s.session_id = ANY($1)
		 ORDER BY s.session_id, s.created_at ASC, s.set_number ASC`,
		sessionIDs,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	collected := []setRow{}
	for rows.Next() {
		var r setRow
		if err := rows.Scan(
			&r.SessionID, &r.ID, &r.SetNumber, &r.SetType, &r.WeightKg, &r.Reps, &r.RPE,
			&r.DurationSeconds, &r.DistanceMeters, &r.SpeedKph, &r.InclinePercent,
			&r.Notes, &r.Completed, &r.ExerciseID, &r.ExerciseName, &r.ExerciseCat,
		); err == nil {
			collected = append(collected, r)
		}
	}
	return groupSetsBySession(collected), rows.Err()
}

func (h *WorkoutHandler) loadSessionSets(ctx context.Context, sessionID uuid.UUID) []map[string]any {
	grouped, err := h.loadSetsForSessions(ctx, []uuid.UUID{sessionID})
	if err != nil {
		return []map[string]any{}
	}
	if list, ok := grouped[sessionID]; ok {
		return list
	}
	return []map[string]any{}
}

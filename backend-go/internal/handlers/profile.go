package handlers

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/physiqo/backend-go/internal/middleware"
)

func (h *AuthHandler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}

	var body struct {
		DisplayName    *string  `json:"displayName"`
		Name           *string  `json:"name"`
		DateOfBirth    *string  `json:"dateOfBirth"`
		Gender         *string  `json:"gender"`
		HeightCm       *float64 `json:"heightCm"`
		ActivityLevel  *string  `json:"activityLevel"`
		FitnessGoal    *string  `json:"fitnessGoal"`
		UnitPreference *string  `json:"unitPreference"`
		Timezone       *string  `json:"timezone"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid profile payload")
		return
	}

	displayName := body.DisplayName
	if displayName == nil {
		displayName = body.Name
	}

	if body.HeightCm != nil && (*body.HeightCm < 50 || *body.HeightCm > 300) {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Height must be between 50 and 300 cm")
		return
	}

	var dobPtr *time.Time
	if body.DateOfBirth != nil && strings.TrimSpace(*body.DateOfBirth) != "" {
		parsed, err := time.Parse("2006-01-02", strings.TrimSpace(*body.DateOfBirth))
		if err != nil {
			middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "dateOfBirth must be YYYY-MM-DD")
			return
		}
		dobPtr = &parsed
	}

	var gender, activity, goal, unitPref *string
	if body.Gender != nil && strings.TrimSpace(*body.Gender) != "" {
		v := strings.ToUpper(strings.TrimSpace(*body.Gender))
		gender = &v
	}
	if body.ActivityLevel != nil && strings.TrimSpace(*body.ActivityLevel) != "" {
		v := strings.ToUpper(strings.TrimSpace(*body.ActivityLevel))
		activity = &v
	}
	if body.FitnessGoal != nil && strings.TrimSpace(*body.FitnessGoal) != "" {
		v := strings.ToUpper(strings.TrimSpace(*body.FitnessGoal))
		goal = &v
	}
	if body.UnitPreference != nil && strings.TrimSpace(*body.UnitPreference) != "" {
		v := strings.ToUpper(strings.TrimSpace(*body.UnitPreference))
		unitPref = &v
	}

	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO user_profiles (id, user_id, display_name, date_of_birth, gender, height_cm, activity_level, fitness_goal, unit_preference, timezone, created_at, updated_at)
		 VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, COALESCE($8, 'METRIC'), COALESCE($9, 'UTC'), NOW(), NOW())
		 ON CONFLICT (user_id) DO UPDATE SET
		   display_name = COALESCE($2, user_profiles.display_name),
		   date_of_birth = COALESCE($3, user_profiles.date_of_birth),
		   gender = COALESCE($4, user_profiles.gender),
		   height_cm = COALESCE($5, user_profiles.height_cm),
		   activity_level = COALESCE($6, user_profiles.activity_level),
		   fitness_goal = COALESCE($7, user_profiles.fitness_goal),
		   unit_preference = COALESCE($8, user_profiles.unit_preference),
		   timezone = COALESCE($9, user_profiles.timezone),
		   updated_at = NOW()`,
		uid, displayName, dobPtr, gender, body.HeightCm, activity, goal, unitPref, body.Timezone,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to update profile")
		return
	}

	h.GetProfile(w, r)
}

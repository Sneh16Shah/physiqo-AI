package handlers

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/physiqo/backend-go/internal/auth"
	"github.com/physiqo/backend-go/internal/config"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
	"golang.org/x/crypto/bcrypt"
)

const (
	refreshCookieName = "physiqo_refresh_token"
	refreshTTL        = 7 * 24 * time.Hour
	maxLoginFailures  = 5
	lockoutTTL        = 15 * time.Minute
)

type AuthHandler struct {
	Store  *db.Store
	Tokens *auth.TokenManager
	Cfg    *config.Config
}

type registerReq struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type loginReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type refreshReq struct {
	RefreshToken string `json:"refreshToken"`
}

func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
	var req registerReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid JSON payload")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	name := strings.TrimSpace(req.Name)
	if !strings.Contains(email, "@") || len(req.Password) < 8 || len(name) < 2 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Valid name, email, and 8+ char password are required")
		return
	}

	var exists bool
	if err := h.Store.PG.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM users WHERE email=$1)`, email).Scan(&exists); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Database error")
		return
	}
	if exists {
		middleware.WriteError(w, http.StatusConflict, "AUTH_EMAIL_EXISTS", "Email address is already registered")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Password hashing failed")
		return
	}

	userID := uuid.New()
	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Transaction start failed")
		return
	}
	defer func() { _ = tx.Rollback(r.Context()) }()

	_, err = tx.Exec(r.Context(),
		`INSERT INTO users (id, email, password_hash, role, enabled, email_verified, created_at, updated_at)
		 VALUES ($1, $2, $3, 'USER', true, false, NOW(), NOW())`,
		userID, email, string(hash),
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create user")
		return
	}
	_, err = tx.Exec(r.Context(),
		`INSERT INTO user_profiles (id, user_id, display_name, created_at, updated_at)
		 VALUES ($1, $2, $3, NOW(), NOW())`,
		uuid.New(), userID, name,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create user profile")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Commit failed")
		return
	}

	accessToken, refreshToken, err := h.issueTokens(r, userID, email, "USER")
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Token generation failed")
		return
	}
	h.writeAuthResponse(w, r, http.StatusCreated, userID, email, name, "USER", accessToken, refreshToken)
}

func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid JSON payload")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if email == "" || req.Password == "" {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Email and password are required")
		return
	}

	lockKey := "login_lock:" + email
	if locked, _ := h.Store.Redis.Exists(r.Context(), lockKey).Result(); locked > 0 {
		middleware.WriteError(w, http.StatusTooManyRequests, "LOGIN_LOCKED", "Too many failed login attempts. Try again later.")
		return
	}

	var userID uuid.UUID
	var passwordHash, role string
	var enabled bool
	var name *string
	err := h.Store.PG.QueryRow(r.Context(),
		`SELECT u.id, u.password_hash, u.role, u.enabled, p.display_name
		 FROM users u
		 LEFT JOIN user_profiles p ON p.user_id = u.id
		 WHERE u.email=$1 AND u.deleted_at IS NULL`,
		email,
	).Scan(&userID, &passwordHash, &role, &enabled, &name)

	if err != nil && err != pgx.ErrNoRows {
		log.Printf("login query error for %s: %v", email, err)
	}

	if err != nil || !enabled || bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(req.Password)) != nil {
		failKey := "login_fail:" + email
		if count, err := h.Store.Redis.Incr(r.Context(), failKey).Result(); err == nil {
			if count == 1 {
				_ = h.Store.Redis.Expire(r.Context(), failKey, lockoutTTL).Err()
			}
			if count >= maxLoginFailures {
				_ = h.Store.Redis.Set(r.Context(), lockKey, "1", lockoutTTL).Err()
				_ = h.Store.Redis.Del(r.Context(), failKey).Err()
			}
		}
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_INVALID_CREDENTIALS", "Invalid email or password")
		return
	}

	_ = h.Store.Redis.Del(r.Context(), "login_fail:"+email, lockKey).Err()

	accessToken, refreshToken, err := h.issueTokens(r, userID, email, role)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Token generation failed")
		return
	}
	displayName := email
	if name != nil && *name != "" {
		displayName = *name
	}
	h.writeAuthResponse(w, r, http.StatusOK, userID, email, displayName, role, accessToken, refreshToken)
}

func (h *AuthHandler) Refresh(w http.ResponseWriter, r *http.Request) {
	rawToken := h.extractRefreshToken(r)
	if rawToken == "" {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_TOKEN_INVALID", "Refresh token missing")
		return
	}

	hash := sha256Hex(rawToken)
	key := "refresh_token:" + hash
	userIDStr, err := h.Store.Redis.Get(r.Context(), key).Result()
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_TOKEN_INVALID", "Invalid or expired refresh token")
		return
	}
	_ = h.Store.Redis.Del(r.Context(), key).Err()

	uid, err := uuid.Parse(userIDStr)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_TOKEN_INVALID", "Invalid refresh token subject")
		return
	}

	var email, role string
	var enabled bool
	var name *string
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT u.email, u.role, u.enabled, p.display_name
		 FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
		 WHERE u.id=$1 AND u.deleted_at IS NULL`,
		uid,
	).Scan(&email, &role, &enabled, &name)
	if err != nil || !enabled {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_ACCOUNT_DISABLED", "Account unavailable")
		return
	}

	accessToken, newRefresh, err := h.issueTokens(r, uid, email, role)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Token generation failed")
		return
	}
	displayName := email
	if name != nil && *name != "" {
		displayName = *name
	}
	h.writeAuthResponse(w, r, http.StatusOK, uid, email, displayName, role, accessToken, newRefresh)
}

func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	if raw := h.extractRefreshToken(r); raw != "" {
		_ = h.Store.Redis.Del(r.Context(), "refresh_token:"+sha256Hex(raw)).Err()
	}
	http.SetCookie(w, &http.Cookie{
		Name:     refreshCookieName,
		Value:    "",
		Path:     "/api/v1/auth",
		HttpOnly: true,
		Secure:   h.Cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
	w.WriteHeader(http.StatusNoContent)
}

func (h *AuthHandler) GetProfile(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var email, role string
	var displayName, dob, gender, activityLevel, fitnessGoal, unitPref, tz *string
	var heightCm *float64
	err := h.Store.PG.QueryRow(r.Context(),
		`SELECT u.email, u.role, p.display_name, p.date_of_birth::text, p.gender, p.height_cm, p.activity_level, p.fitness_goal, p.unit_preference, p.timezone
		 FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
		 WHERE u.id=$1`,
		uid,
	).Scan(&email, &role, &displayName, &dob, &gender, &heightCm, &activityLevel, &fitnessGoal, &unitPref, &tz)
	if err == pgx.ErrNoRows {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Profile not found")
		return
	} else if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Database error")
		return
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":             uid,
		"email":          email,
		"role":           role,
		"name":           displayName,
		"displayName":    displayName,
		"dateOfBirth":    dob,
		"gender":         gender,
		"heightCm":       heightCm,
		"activityLevel":  activityLevel,
		"fitnessGoal":    fitnessGoal,
		"unitPreference": unitPref,
		"timezone":       tz,
	})
}

func (h *AuthHandler) issueTokens(r *http.Request, userID uuid.UUID, email, role string) (string, string, error) {
	accessToken, err := h.Tokens.Generate(userID, email, role)
	if err != nil {
		return "", "", err
	}
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", err
	}
	refreshToken := base64.RawURLEncoding.EncodeToString(buf)
	key := "refresh_token:" + sha256Hex(refreshToken)
	if err := h.Store.Redis.Set(r.Context(), key, userID.String(), refreshTTL).Err(); err != nil {
		return "", "", fmt.Errorf("store refresh token: %w", err)
	}
	return accessToken, refreshToken, nil
}

func (h *AuthHandler) writeAuthResponse(
	w http.ResponseWriter,
	r *http.Request,
	status int,
	userID uuid.UUID,
	email, name, role, accessToken, refreshToken string,
) {
	http.SetCookie(w, &http.Cookie{
		Name:     refreshCookieName,
		Value:    refreshToken,
		Path:     "/api/v1/auth",
		HttpOnly: true,
		Secure:   h.Cfg.CookieSecure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(refreshTTL.Seconds()),
	})

	resp := map[string]any{
		"accessToken": accessToken,
		"tokenType":   "Bearer",
		"expiresIn":   900,
		"user": map[string]any{
			"id":    userID,
			"email": email,
			"name":  name,
			"role":  role,
		},
	}
	if strings.EqualFold(r.Header.Get("X-Client-Type"), "mobile") {
		resp["refreshToken"] = refreshToken
	}
	middleware.WriteJSON(w, status, resp)
}

func (h *AuthHandler) extractRefreshToken(r *http.Request) string {
	if c, err := r.Cookie(refreshCookieName); err == nil && strings.TrimSpace(c.Value) != "" {
		return strings.TrimSpace(c.Value)
	}
	var req refreshReq
	if err := json.NewDecoder(r.Body).Decode(&req); err == nil {
		return strings.TrimSpace(req.RefreshToken)
	}
	return ""
}

func sha256Hex(v string) string {
	sum := sha256.Sum256([]byte(v))
	return hex.EncodeToString(sum[:])
}

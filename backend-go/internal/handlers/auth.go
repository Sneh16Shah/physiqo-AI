package handlers

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"net/url"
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
	resetTokenTTL     = 30 * time.Minute
	maxLoginFailures  = 5
	lockoutTTL        = 15 * time.Minute
	maxAuthBodyBytes  = 8192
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

func decodeLimitedJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxAuthBodyBytes)
	dec := json.NewDecoder(r.Body)
	return dec.Decode(dst)
}

func validPassword(pw string) bool {
	l := len([]byte(pw))
	return l >= 8 && l <= 72
}

func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
	var req registerReq
	if err := decodeLimitedJSON(w, r, &req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid JSON payload")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	name := strings.TrimSpace(req.Name)
	if !strings.Contains(email, "@") || len(email) > 254 || !validPassword(req.Password) || len(name) < 2 || len(name) > 100 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Valid name, email, and 8-72 byte password are required")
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
	if err := decodeLimitedJSON(w, r, &req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid JSON payload")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if email == "" || req.Password == "" || len([]byte(req.Password)) > 72 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Email and valid password are required")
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
		log.Printf("login query error: %v", err)
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Database error")
		return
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
	userIDStr, err := h.Store.Redis.GetDel(r.Context(), key).Result()
	if err != nil || userIDStr == "" {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_TOKEN_INVALID", "Invalid or expired refresh token")
		return
	}
	_ = h.Store.Redis.SRem(r.Context(), "user_refresh:"+userIDStr, hash).Err()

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
		hash := sha256Hex(raw)
		if uidStr, err := h.Store.Redis.GetDel(r.Context(), "refresh_token:"+hash).Result(); err == nil && uidStr != "" {
			_ = h.Store.Redis.SRem(r.Context(), "user_refresh:"+uidStr, hash).Err()
		}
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

func (h *AuthHandler) GetMe(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var email, role string
	var emailVerified bool
	var name *string
	err := h.Store.PG.QueryRow(r.Context(),
		`SELECT u.email, u.role, u.email_verified, p.display_name
		 FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
		 WHERE u.id=$1 AND u.deleted_at IS NULL`,
		uid,
	).Scan(&email, &role, &emailVerified, &name)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "User not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":            uid,
		"email":         email,
		"role":          role,
		"name":          name,
		"emailVerified": emailVerified,
	})
}

func (h *AuthHandler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var req struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := decodeLimitedJSON(w, r, &req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid JSON payload")
		return
	}
	if !validPassword(req.NewPassword) {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "New password must be between 8 and 72 bytes")
		return
	}

	var currentHash string
	var enabled bool
	err := h.Store.PG.QueryRow(r.Context(),
		`SELECT password_hash, enabled FROM users WHERE id=$1 AND deleted_at IS NULL`,
		uid,
	).Scan(&currentHash, &enabled)
	if err != nil || !enabled {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_ACCOUNT_DISABLED", "Account unavailable")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(currentHash), []byte(req.CurrentPassword)) != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_INVALID_CREDENTIALS", "Current password does not match")
		return
	}

	newHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Password hashing failed")
		return
	}
	if _, err := h.Store.PG.Exec(r.Context(), `UPDATE users SET password_hash=$1, updated_at=NOW() WHERE id=$2`, string(newHash), uid); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not update password")
		return
	}
	h.revokeAllUserRefreshTokens(r.Context(), uid.String())
	w.WriteHeader(http.StatusNoContent)
}

func (h *AuthHandler) ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := decodeLimitedJSON(w, r, &req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid JSON payload")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if !strings.Contains(email, "@") || len(email) > 254 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Please provide a valid email address")
		return
	}

	// Always return the same generic message to prevent email enumeration
	genericResp := map[string]any{
		"message": "If an account exists for that email, a password reset link has been sent.",
	}

	var userID uuid.UUID
	var enabled bool
	err := h.Store.PG.QueryRow(r.Context(),
		`SELECT id, enabled FROM users WHERE email=$1 AND deleted_at IS NULL`,
		email,
	).Scan(&userID, &enabled)
	if err != nil || !enabled {
		middleware.WriteJSON(w, http.StatusOK, genericResp)
		return
	}

	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		middleware.WriteJSON(w, http.StatusOK, genericResp)
		return
	}
	rawToken := base64.RawURLEncoding.EncodeToString(buf)
	tokenHash := sha256Hex(rawToken)
	if err := h.Store.Redis.Set(r.Context(), "pwd_reset:"+tokenHash, userID.String(), resetTokenTTL).Err(); err != nil {
		log.Printf("failed to store reset token in redis: %v", err)
		middleware.WriteJSON(w, http.StatusOK, genericResp)
		return
	}

	if h.Cfg.ResendAPIKey != "" {
		resetLink := fmt.Sprintf("%s/login?resetToken=%s", h.Cfg.FrontendURL, url.QueryEscape(rawToken))
		if err := h.sendResetEmail(r.Context(), email, resetLink, rawToken); err != nil {
			log.Printf("failed to send password reset email: %v", err)
		}
	} else if h.Cfg.Profile == "dev" {
		log.Printf("[DEV ONLY] Password reset token for %s: %s", email, rawToken)
	} else {
		log.Printf("password reset requested for user %s, but RESEND_API_KEY is not configured", userID)
	}

	middleware.WriteJSON(w, http.StatusOK, genericResp)
}

func (h *AuthHandler) ResetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token       string `json:"token"`
		NewPassword string `json:"newPassword"`
	}
	if err := decodeLimitedJSON(w, r, &req); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid JSON payload")
		return
	}
	rawToken := strings.TrimSpace(req.Token)
	if len(rawToken) < 20 || len(rawToken) > 128 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid reset token format")
		return
	}
	if !validPassword(req.NewPassword) {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "New password must be between 8 and 72 bytes")
		return
	}

	tokenHash := sha256Hex(rawToken)
	userIDStr, err := h.Store.Redis.GetDel(r.Context(), "pwd_reset:"+tokenHash).Result()
	if err != nil || userIDStr == "" {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_TOKEN_INVALID", "Invalid or expired password reset token")
		return
	}

	uid, err := uuid.Parse(userIDStr)
	if err != nil {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_TOKEN_INVALID", "Invalid password reset token")
		return
	}

	var email string
	var enabled bool
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT email, enabled FROM users WHERE id=$1 AND deleted_at IS NULL`,
		uid,
	).Scan(&email, &enabled)
	if err != nil || !enabled {
		middleware.WriteError(w, http.StatusUnauthorized, "AUTH_ACCOUNT_DISABLED", "Account is unavailable")
		return
	}

	newHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Password hashing failed")
		return
	}

	if _, err := h.Store.PG.Exec(r.Context(), `UPDATE users SET password_hash=$1, updated_at=NOW() WHERE id=$2`, string(newHash), uid); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to reset password")
		return
	}

	_ = h.Store.Redis.Del(r.Context(), "login_fail:"+email, "login_lock:"+email).Err()
	h.revokeAllUserRefreshTokens(r.Context(), uid.String())

	middleware.WriteJSON(w, http.StatusOK, map[string]any{"message": "Password reset successfully."})
}

func (h *AuthHandler) sendResetEmail(ctx context.Context, toEmail, resetLink, rawToken string) error {
	escapedLink := html.EscapeString(resetLink)
	escapedToken := html.EscapeString(rawToken)
	body := map[string]any{
		"from":    h.Cfg.EmailFrom,
		"to":      []string{toEmail},
		"subject": "Reset your PhysiqLab password",
		"html": fmt.Sprintf(
			`<div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:24px;">
				<h2 style="margin:0 0 12px;">Reset your PhysiqLab password</h2>
				<p>Click the button below to choose a new password. This link expires in 30 minutes and can only be used once.</p>
				<p style="margin:24px 0;"><a href="%s" style="background:#059669;color:#ffffff;padding:12px 20px;text-decoration:none;border-radius:8px;font-weight:bold;">Reset Password</a></p>
				<p style="font-size:12px;color:#555;">Or paste this single-use token in the app:</p>
				<pre style="background:#f3f4f6;padding:10px;border-radius:6px;font-size:12px;overflow-x:auto;">%s</pre>
				<p style="font-size:12px;color:#888;">If you didn't request this, you can safely ignore this email.</p>
			</div>`,
			escapedLink, escapedToken,
		),
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.resend.com/emails", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+h.Cfg.ResendAPIKey)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("resend returned status %d", resp.StatusCode)
	}
	return nil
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
	hash := sha256Hex(refreshToken)
	key := "refresh_token:" + hash
	if err := h.Store.Redis.Set(r.Context(), key, userID.String(), refreshTTL).Err(); err != nil {
		return "", "", fmt.Errorf("store refresh token: %w", err)
	}
	userSetKey := "user_refresh:" + userID.String()
	_ = h.Store.Redis.SAdd(r.Context(), userSetKey, hash).Err()
	_ = h.Store.Redis.Expire(r.Context(), userSetKey, refreshTTL).Err()
	return accessToken, refreshToken, nil
}

func (h *AuthHandler) revokeAllUserRefreshTokens(ctx context.Context, userIDStr string) {
	userSetKey := "user_refresh:" + userIDStr
	hashes, err := h.Store.Redis.SMembers(ctx, userSetKey).Result()
	if err == nil {
		for _, hVal := range hashes {
			_ = h.Store.Redis.Del(ctx, "refresh_token:"+hVal).Err()
		}
	}
	_ = h.Store.Redis.Del(ctx, userSetKey).Err()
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
	if err := json.NewDecoder(io.LimitReader(r.Body, maxAuthBodyBytes)).Decode(&req); err == nil {
		return strings.TrimSpace(req.RefreshToken)
	}
	return ""
}

func sha256Hex(v string) string {
	sum := sha256.Sum256([]byte(v))
	return hex.EncodeToString(sum[:])
}

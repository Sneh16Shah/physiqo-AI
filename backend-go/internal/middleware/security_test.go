package middleware

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/physiqo/backend-go/internal/config"
)

func TestClientIPPrefersCFConnectingIPAndIgnoresSpoofedXFF(t *testing.T) {
	r := httptest.NewRequest(http.MethodGet, "/api/v1/profile", nil)
	r.RemoteAddr = "10.0.0.5:4321"
	r.Header.Set("X-Forwarded-For", "1.2.3.4, 5.6.7.8")
	r.Header.Set("CF-Connecting-IP", "203.0.113.10")

	if got := clientIP(r); got != "203.0.113.10" {
		t.Fatalf("got %q, want 203.0.113.10", got)
	}

	// Without CF-Connecting-IP, ignore spoofed X-Forwarded-For and use RemoteAddr
	r2 := httptest.NewRequest(http.MethodGet, "/api/v1/profile", nil)
	r2.RemoteAddr = "198.51.100.7:1234"
	r2.Header.Set("X-Forwarded-For", "1.2.3.4")
	if got := clientIP(r2); got != "198.51.100.7" {
		t.Fatalf("got %q, want 198.51.100.7", got)
	}

	// Invalid CF-Connecting-IP falls back safely to RemoteAddr
	r3 := httptest.NewRequest(http.MethodGet, "/api/v1/profile", nil)
	r3.RemoteAddr = "198.51.100.9:1234"
	r3.Header.Set("CF-Connecting-IP", "not-an-ip")
	if got := clientIP(r3); got != "198.51.100.9" {
		t.Fatalf("got %q, want 198.51.100.9", got)
	}
}

func TestRequireAdmin(t *testing.T) {
	handler := RequireAdmin(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	reqUser := httptest.NewRequest(http.MethodPost, "/api/v1/products", nil)
	reqUser = reqUser.WithContext(context.WithValue(reqUser.Context(), roleKey, "USER"))
	recUser := httptest.NewRecorder()
	handler(recUser, reqUser)
	if recUser.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for USER, got %d", recUser.Code)
	}

	reqAdmin := httptest.NewRequest(http.MethodPost, "/api/v1/products", nil)
	reqAdmin = reqAdmin.WithContext(context.WithValue(reqAdmin.Context(), roleKey, "ADMIN"))
	recAdmin := httptest.NewRecorder()
	handler(recAdmin, reqAdmin)
	if recAdmin.Code != http.StatusOK {
		t.Fatalf("expected 200 for ADMIN, got %d", recAdmin.Code)
	}
}

func TestSecurityHeadersInProd(t *testing.T) {
	cfg := &config.Config{
		CORSAllowedOrigins: []string{"https://physiqlab.snehdev.workers.dev"},
		CookieSecure:       true,
	}
	h := SecurityAndCORS(cfg, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatal("missing nosniff header")
	}
	if rec.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatal("missing X-Frame-Options DENY")
	}
	if rec.Header().Get("Content-Security-Policy") == "" {
		t.Fatal("missing CSP header")
	}
	if rec.Header().Get("Strict-Transport-Security") == "" {
		t.Fatal("missing HSTS header in secure mode")
	}
}

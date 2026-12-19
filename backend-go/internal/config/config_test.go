package config

import "testing"

func TestLoadRejectsProdDefaults(t *testing.T) {
	t.Setenv("SPRING_PROFILES_ACTIVE", "prod")
	t.Setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/db")
	t.Setenv("JWT_SECRET", "dev-jwt-secret-change-in-production-must-be-at-least-256-bits-long")
	t.Setenv("AI_SERVICE_KEY", "a-real-production-service-key-123456")

	if _, err := Load(); err == nil {
		t.Fatal("expected error for default JWT_SECRET in prod")
	}

	t.Setenv("JWT_SECRET", "a-very-strong-production-jwt-secret-value-123456")
	t.Setenv("AI_SERVICE_KEY", "dev-service-key")
	if _, err := Load(); err == nil {
		t.Fatal("expected error for default AI_SERVICE_KEY in prod")
	}
}

func TestLoadRejectsShortJWTSecret(t *testing.T) {
	t.Setenv("SPRING_PROFILES_ACTIVE", "dev")
	t.Setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/db")
	t.Setenv("JWT_SECRET", "too-short")
	if _, err := Load(); err == nil {
		t.Fatal("expected error for short JWT_SECRET")
	}
}

func TestLoadNormalizesRenderAIServiceURL(t *testing.T) {
	t.Setenv("SPRING_PROFILES_ACTIVE", "prod")
	t.Setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/db")
	t.Setenv("JWT_SECRET", "a-very-strong-production-jwt-secret-value-123456")
	t.Setenv("AI_SERVICE_KEY", "a-real-production-service-key-123456")
	t.Setenv("AI_SERVICE_URL", "physiqlab-ai.onrender.com/")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.AIServiceURL != "https://physiqlab-ai.onrender.com" {
		t.Fatalf("got AIServiceURL=%q, want https://physiqlab-ai.onrender.com", cfg.AIServiceURL)
	}
	if !cfg.CookieSecure {
		t.Fatal("expected CookieSecure=true in prod")
	}
}

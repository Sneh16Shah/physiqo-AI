package config

import (
	"fmt"
	"os"
	"strings"
)

type Config struct {
	Port               string
	Profile            string
	DatabaseURL        string
	RedisHost          string
	RedisPort          string
	RedisPassword      string
	RedisSSL           bool
	JWTSecret          string
	CORSAllowedOrigins []string
	CookieSecure       bool
	AIServiceURL       string
	AIServiceKey       string
	FrontendURL        string
	ResendAPIKey       string
	EmailFrom          string
}

var knownDevSecrets = map[string]bool{
	"dev-jwt-secret-change-in-production":                              true,
	"dev-jwt-secret-change-in-production-must-be-at-least-256-bits-long": true,
}

func Load() (*Config, error) {
	port := getEnv("PORT", "8080")
	profile := strings.ToLower(getEnv("SPRING_PROFILES_ACTIVE", getEnv("APP_ENV", "dev")))
	jwtSecret := getEnv("JWT_SECRET", "dev-jwt-secret-change-in-production-must-be-at-least-256-bits-long")

	if len([]byte(jwtSecret)) < 32 {
		return nil, fmt.Errorf("JWT_SECRET must be at least 32 bytes")
	}
	if profile == "prod" && knownDevSecrets[strings.TrimSpace(jwtSecret)] {
		return nil, fmt.Errorf("default development JWT_SECRET is forbidden in prod profile")
	}

	dbURL := buildPostgresURL()
	if dbURL == "" {
		return nil, fmt.Errorf("DATABASE_URL or SPRING_DATASOURCE_URL must be configured")
	}

	originsRaw := getEnv("CORS_ALLOWED_ORIGINS", "http://localhost:5173")
	var origins []string
	for _, o := range strings.Split(originsRaw, ",") {
		if trimmed := strings.TrimSpace(o); trimmed != "" {
			origins = append(origins, trimmed)
		}
	}

	aiURL := strings.TrimSpace(getEnv("AI_SERVICE_URL", "http://ai-service:8000"))
	aiURL = strings.TrimSuffix(aiURL, "/")
	if !strings.HasPrefix(aiURL, "http://") && !strings.HasPrefix(aiURL, "https://") {
		if strings.HasSuffix(aiURL, ".onrender.com") {
			aiURL = "https://" + aiURL
		} else {
			aiURL = "http://" + aiURL
		}
	}
	aiURL = strings.TrimSuffix(strings.TrimSuffix(aiURL, "/"), "/api/v1")

	aiServiceKey := getEnv("AI_SERVICE_KEY", "dev-service-key")
	if profile == "prod" && (aiServiceKey == "" || aiServiceKey == "dev-service-key") {
		return nil, fmt.Errorf("default development AI_SERVICE_KEY is forbidden in prod profile")
	}

	return &Config{
		Port:               port,
		Profile:            profile,
		DatabaseURL:        dbURL,
		RedisHost:          getEnv("REDIS_HOST", "localhost"),
		RedisPort:          getEnv("REDIS_PORT", "6379"),
		RedisPassword:      os.Getenv("REDIS_PASSWORD"),
		RedisSSL:           strings.EqualFold(getEnv("REDIS_SSL", "false"), "true"),
		JWTSecret:          jwtSecret,
		CORSAllowedOrigins: origins,
		CookieSecure:       strings.EqualFold(getEnv("COOKIE_SECURE", "false"), "true") || profile == "prod",
		AIServiceURL:       aiURL,
		AIServiceKey:       aiServiceKey,
		FrontendURL:        strings.TrimSuffix(getEnv("FRONTEND_URL", "https://physiqlab.snehdev.workers.dev"), "/"),
		ResendAPIKey:       strings.TrimSpace(os.Getenv("RESEND_API_KEY")),
		EmailFrom:          getEnv("EMAIL_FROM", "PhysiqLab <onboarding@resend.dev>"),
	}, nil
}

func buildPostgresURL() string {
	if raw := strings.TrimSpace(os.Getenv("DATABASE_URL")); raw != "" {
		return raw
	}
	springURL := strings.TrimSpace(os.Getenv("SPRING_DATASOURCE_URL"))
	if springURL == "" {
		return ""
	}
	clean := strings.TrimPrefix(springURL, "jdbc:")
	user := os.Getenv("POSTGRES_USER")
	pass := os.Getenv("POSTGRES_PASSWORD")
	if user != "" && strings.HasPrefix(clean, "postgresql://") && !strings.Contains(clean, "@") {
		rest := strings.TrimPrefix(clean, "postgresql://")
		return fmt.Sprintf("postgresql://%s:%s@%s", user, pass, rest)
	}
	return clean
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

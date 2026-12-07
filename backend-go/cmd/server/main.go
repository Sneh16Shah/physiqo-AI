package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/physiqo/backend-go/internal/auth"
	"github.com/physiqo/backend-go/internal/config"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/handlers"
	"github.com/physiqo/backend-go/internal/middleware"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config error: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	store, err := db.Connect(ctx, cfg)
	cancel()
	if err != nil {
		log.Fatalf("db connect error: %v", err)
	}
	defer store.Close()

	tm := auth.NewTokenManager(cfg.JWTSecret)
	healthH := &handlers.HealthHandler{Store: store}
	authH := &handlers.AuthHandler{Store: store, Tokens: tm, Cfg: cfg}
	workoutH := &handlers.WorkoutHandler{Store: store}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", healthH.Health)
	mux.HandleFunc("GET /actuator/health", healthH.Health)

	mux.HandleFunc("POST /api/v1/auth/register", authH.Register)
	mux.HandleFunc("POST /api/v1/auth/login", authH.Login)
	mux.HandleFunc("POST /api/v1/auth/refresh", authH.Refresh)
	mux.HandleFunc("POST /api/v1/auth/logout", authH.Logout)

	mux.HandleFunc("GET /api/v1/profile", middleware.RequireAuth(tm, authH.GetProfile))

	mux.HandleFunc("GET /api/v1/exercises", middleware.RequireAuth(tm, workoutH.ListExercises))
	mux.HandleFunc("GET /api/v1/workout-plans", middleware.RequireAuth(tm, workoutH.ListPlans))
	mux.HandleFunc("POST /api/v1/workout-plans", middleware.RequireAuth(tm, workoutH.CreatePlan))
	mux.HandleFunc("DELETE /api/v1/workout-plans/{id}", middleware.RequireAuth(tm, workoutH.DeletePlan))
	mux.HandleFunc("GET /api/v1/workout-sessions", middleware.RequireAuth(tm, workoutH.ListSessions))
	mux.HandleFunc("DELETE /api/v1/workout-sessions/{id}", middleware.RequireAuth(tm, workoutH.DeleteSession))

	handler := middleware.SecurityAndCORS(cfg, middleware.RateLimit(store.Redis, mux))

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
	}

	go func() {
		log.Printf("PhysiqLab Go backend listening on :%s (profile=%s)", cfg.Port, cfg.Profile)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	_ = srv.Shutdown(shutdownCtx)
}

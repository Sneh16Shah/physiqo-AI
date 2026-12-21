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
	aiClient := handlers.NewAIClient(cfg)

	healthH := &handlers.HealthHandler{Store: store}
	authH := &handlers.AuthHandler{Store: store, Tokens: tm, Cfg: cfg}
	workoutH := &handlers.WorkoutHandler{Store: store}
	bodyCompH := &handlers.BodyCompHandler{Store: store, AI: aiClient}
	aiH := &handlers.AIHandler{Store: store, AI: aiClient}
	nutritionH := &handlers.NutritionHandler{Store: store}
	productH := &handlers.ProductHandler{Store: store}
	notifH := &handlers.NotificationHandler{Store: store}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", healthH.Health)
	mux.HandleFunc("GET /api/v1/health", healthH.Health)
	mux.HandleFunc("GET /actuator/health", healthH.Health)

	// Auth & Profile
	mux.HandleFunc("POST /api/v1/auth/register", authH.Register)
	mux.HandleFunc("POST /api/v1/auth/login", authH.Login)
	mux.HandleFunc("POST /api/v1/auth/refresh", authH.Refresh)
	mux.HandleFunc("POST /api/v1/auth/logout", authH.Logout)
	mux.HandleFunc("GET /api/v1/auth/me", middleware.RequireAuth(tm, authH.GetMe))
	mux.HandleFunc("POST /api/v1/auth/change-password", middleware.RequireAuth(tm, authH.ChangePassword))
	mux.HandleFunc("POST /api/v1/auth/forgot-password", authH.ForgotPassword)
	mux.HandleFunc("POST /api/v1/auth/reset-password", authH.ResetPassword)
	mux.HandleFunc("GET /api/v1/profile", middleware.RequireAuth(tm, authH.GetProfile))
	mux.HandleFunc("PUT /api/v1/profile", middleware.RequireAuth(tm, authH.UpdateProfile))

	// Muscles, Exercises, Workout Plans & Sessions
	mux.HandleFunc("GET /api/v1/muscles", middleware.RequireAuth(tm, workoutH.ListMuscles))
	mux.HandleFunc("GET /api/v1/exercises", middleware.RequireAuth(tm, workoutH.ListExercises))
	mux.HandleFunc("GET /api/v1/exercises/{id}", middleware.RequireAuth(tm, workoutH.GetExercise))
	mux.HandleFunc("POST /api/v1/exercises", middleware.RequireAuth(tm, workoutH.CreateExercise))
	mux.HandleFunc("PUT /api/v1/exercises/{id}", middleware.RequireAuth(tm, workoutH.UpdateExercise))
	mux.HandleFunc("DELETE /api/v1/exercises/{id}", middleware.RequireAuth(tm, workoutH.DeleteExercise))

	mux.HandleFunc("GET /api/v1/workout-plans", middleware.RequireAuth(tm, workoutH.ListPlans))
	mux.HandleFunc("GET /api/v1/workout-plans/{id}", middleware.RequireAuth(tm, workoutH.GetPlan))
	mux.HandleFunc("POST /api/v1/workout-plans", middleware.RequireAuth(tm, workoutH.CreatePlan))
	mux.HandleFunc("PUT /api/v1/workout-plans/{id}", middleware.RequireAuth(tm, workoutH.UpdatePlan))
	mux.HandleFunc("DELETE /api/v1/workout-plans/{id}", middleware.RequireAuth(tm, workoutH.DeletePlan))

	mux.HandleFunc("GET /api/v1/workout-sessions", middleware.RequireAuth(tm, workoutH.ListSessions))
	mux.HandleFunc("GET /api/v1/workout-sessions/analytics", middleware.RequireAuth(tm, workoutH.GetWorkoutAnalytics))
	mux.HandleFunc("POST /api/v1/workout-sessions", middleware.RequireAuth(tm, workoutH.CreateSession))
	mux.HandleFunc("PUT /api/v1/workout-sessions/{id}", middleware.RequireAuth(tm, workoutH.UpdateSession))
	mux.HandleFunc("DELETE /api/v1/workout-sessions/{id}", middleware.RequireAuth(tm, workoutH.DeleteSession))
	mux.HandleFunc("POST /api/v1/workout-sessions/{sessionId}/sets", middleware.RequireAuth(tm, workoutH.LogSet))
	mux.HandleFunc("PUT /api/v1/workout-sessions/{sessionId}/sets/{setId}", middleware.RequireAuth(tm, workoutH.UpdateSet))
	mux.HandleFunc("DELETE /api/v1/workout-sessions/{sessionId}/sets/{setId}", middleware.RequireAuth(tm, workoutH.DeleteSet))

	// Body Composition & Tape Measurements
	mux.HandleFunc("POST /api/v1/body-composition/reports", middleware.RequireAuth(tm, bodyCompH.CreateReport))
	mux.HandleFunc("POST /api/v1/body-composition/reports/upload", middleware.RequireAuth(tm, bodyCompH.UploadAndExtractReport))
	mux.HandleFunc("GET /api/v1/body-composition/reports", middleware.RequireAuth(tm, bodyCompH.ListReports))
	mux.HandleFunc("GET /api/v1/body-composition/reports/{id}", middleware.RequireAuth(tm, bodyCompH.GetReport))
	mux.HandleFunc("PUT /api/v1/body-composition/reports/{id}/confirm", middleware.RequireAuth(tm, bodyCompH.ConfirmReport))
	mux.HandleFunc("DELETE /api/v1/body-composition/reports/{id}", middleware.RequireAuth(tm, bodyCompH.DeleteReport))
	mux.HandleFunc("GET /api/v1/body-composition/trends", middleware.RequireAuth(tm, bodyCompH.GetTrends))
	mux.HandleFunc("GET /api/v1/body-composition/ocr-quality", middleware.RequireAuth(tm, bodyCompH.GetOCRQualityMetrics))

	mux.HandleFunc("POST /api/v1/body-measurements", middleware.RequireAuth(tm, bodyCompH.CreateBodyMeasurement))
	mux.HandleFunc("GET /api/v1/body-measurements", middleware.RequireAuth(tm, bodyCompH.ListBodyMeasurements))
	mux.HandleFunc("GET /api/v1/body-measurements/{id}", middleware.RequireAuth(tm, bodyCompH.GetBodyMeasurement))
	mux.HandleFunc("PUT /api/v1/body-measurements/{id}", middleware.RequireAuth(tm, bodyCompH.UpdateBodyMeasurement))
	mux.HandleFunc("DELETE /api/v1/body-measurements/{id}", middleware.RequireAuth(tm, bodyCompH.DeleteBodyMeasurement))

	// AI Orchestration
	mux.HandleFunc("POST /api/v1/ai/analyze-progress", middleware.RequireAuth(tm, aiH.AnalyzeProgress))
	mux.HandleFunc("POST /api/v1/ai/estimate-meal", middleware.RequireAuth(tm, aiH.EstimateMeal))
	mux.HandleFunc("GET /api/v1/ai/insights", middleware.RequireAuth(tm, aiH.GetInsights))
	mux.HandleFunc("PUT /api/v1/ai/insights/{id}/dismiss", middleware.RequireAuth(tm, aiH.DismissInsight))

	// Nutrition
	mux.HandleFunc("GET /api/v1/foods", middleware.RequireAuth(tm, nutritionH.ListFoods))
	mux.HandleFunc("GET /api/v1/foods/{id}", middleware.RequireAuth(tm, nutritionH.GetFood))
	mux.HandleFunc("POST /api/v1/foods", middleware.RequireAuth(tm, nutritionH.CreateFood))
	mux.HandleFunc("GET /api/v1/meals", middleware.RequireAuth(tm, nutritionH.ListMeals))
	mux.HandleFunc("GET /api/v1/meals/daily-summary", middleware.RequireAuth(tm, nutritionH.GetDailySummary))
	mux.HandleFunc("GET /api/v1/meals/{id}", middleware.RequireAuth(tm, nutritionH.GetMeal))
	mux.HandleFunc("POST /api/v1/meals", middleware.RequireAuth(tm, nutritionH.CreateMeal))
	mux.HandleFunc("PUT /api/v1/meals/{id}", middleware.RequireAuth(tm, nutritionH.UpdateMeal))
	mux.HandleFunc("DELETE /api/v1/meals/{id}", middleware.RequireAuth(tm, nutritionH.DeleteMeal))
	mux.HandleFunc("DELETE /api/v1/meals/{mealId}/items/{itemId}", middleware.RequireAuth(tm, nutritionH.DeleteMealItem))
	mux.HandleFunc("GET /api/v1/nutrition-goals/current", middleware.RequireAuth(tm, nutritionH.GetCurrentGoal))
	mux.HandleFunc("POST /api/v1/nutrition-goals", middleware.RequireAuth(tm, nutritionH.SetGoal))

	// Products & Price Alerts
	mux.HandleFunc("GET /api/v1/products", middleware.RequireAuth(tm, productH.ListProducts))
	mux.HandleFunc("GET /api/v1/products/compare", middleware.RequireAuth(tm, productH.CompareProducts))
	mux.HandleFunc("GET /api/v1/products/{id}", middleware.RequireAuth(tm, productH.GetProduct))
	mux.HandleFunc("POST /api/v1/products", middleware.RequireAuth(tm, middleware.RequireAdmin(productH.CreateProduct)))
	mux.HandleFunc("PUT /api/v1/products/{id}", middleware.RequireAuth(tm, middleware.RequireAdmin(productH.UpdateProduct)))
	mux.HandleFunc("GET /api/v1/products/{id}/prices", middleware.RequireAuth(tm, productH.GetPrices))
	mux.HandleFunc("POST /api/v1/products/{id}/prices", middleware.RequireAuth(tm, middleware.RequireAdmin(productH.AddPrice)))
	mux.HandleFunc("POST /api/v1/products/{id}/verify", middleware.RequireAuth(tm, middleware.RequireAdmin(productH.VerifyProduct)))
	mux.HandleFunc("GET /api/v1/price-alerts", middleware.RequireAuth(tm, productH.ListAlerts))
	mux.HandleFunc("POST /api/v1/price-alerts", middleware.RequireAuth(tm, productH.CreateAlert))
	mux.HandleFunc("PUT /api/v1/price-alerts/{id}", middleware.RequireAuth(tm, productH.UpdateAlert))
	mux.HandleFunc("DELETE /api/v1/price-alerts/{id}", middleware.RequireAuth(tm, productH.DeleteAlert))

	// Notifications
	mux.HandleFunc("GET /api/v1/notifications", middleware.RequireAuth(tm, notifH.List))
	mux.HandleFunc("PUT /api/v1/notifications/{id}/read", middleware.RequireAuth(tm, notifH.MarkRead))
	mux.HandleFunc("PUT /api/v1/notifications/read-all", middleware.RequireAuth(tm, notifH.MarkAllRead))

	handler := middleware.SecurityAndCORS(cfg, middleware.RateLimit(store.Redis, mux))

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      180 * time.Second,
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

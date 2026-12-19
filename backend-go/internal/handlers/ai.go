package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type AIHandler struct {
	Store *db.Store
	AI    *AIClient
}

func (h *AIHandler) AnalyzeProgress(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}

	var input map[string]any
	_ = json.NewDecoder(r.Body).Decode(&input)
	if input == nil {
		input = map[string]any{}
	}

	timeframeDays := 30
	if tf, ok := input["timeframeDays"].(float64); ok && tf > 0 {
		timeframeDays = int(tf)
	}

	var metrics []map[string]any
	if provided, ok := input["metrics"].([]any); ok {
		for _, item := range provided {
			if m, ok := item.(map[string]any); ok {
				metrics = append(metrics, m)
			}
		}
	}

	if len(metrics) == 0 {
		cutoff := time.Now().UTC().AddDate(0, 0, -timeframeDays).Format("2006-01-02")

		// Body composition metrics
		bcRows, err := h.Store.PG.Query(r.Context(),
			`SELECT r.report_date::text, m.metric_name, m.metric_value, m.metric_unit
			 FROM body_composition_reports r
			 JOIN body_composition_measurements m ON m.report_id = r.id
			 WHERE r.user_id=$1 AND r.report_date >= $2::date
			 ORDER BY r.report_date ASC`,
			uid, cutoff,
		)
		if err == nil {
			for bcRows.Next() {
				var d, name, unit string
				var val float64
				if bcRows.Scan(&d, &name, &val, &unit) == nil {
					metrics = append(metrics, map[string]any{
						"date":   d,
						"metric": name,
						"value":  val,
						"unit":   unit,
					})
				}
			}
			bcRows.Close()
		}

		// Recent workout sessions
		wRows, err := h.Store.PG.Query(r.Context(),
			`SELECT started_at::date::text, COALESCE(total_volume_kg, 0), COALESCE(duration_minutes, 0)
			 FROM workout_sessions
			 WHERE user_id=$1 AND started_at >= $2::date
			 ORDER BY started_at ASC
			 LIMIT 50`,
			uid, cutoff,
		)
		if err == nil {
			for wRows.Next() {
				var d string
				var vol float64
				var dur int
				if wRows.Scan(&d, &vol, &dur) == nil {
					metrics = append(metrics, map[string]any{
						"date":   d,
						"metric": "workout_volume_kg",
						"value":  vol,
						"unit":   "kg",
					})
					metrics = append(metrics, map[string]any{
						"date":   d,
						"metric": "workout_duration_min",
						"value":  dur,
						"unit":   "min",
					})
				}
			}
			wRows.Close()
		}
	}

	if len(metrics) == 0 {
		middleware.WriteError(w, http.StatusUnprocessableEntity, "AI_INSUFFICIENT_DATA", "Log at least one workout, meal, or body composition report before generating AI insights.")
		return
	}

	reqID := uuid.New()
	aiRes, _, err := h.AI.PostJSON(r.Context(), "/api/v1/analysis/progress", reqID, map[string]any{
		"user_id":        uid.String(),
		"metrics":        metrics,
		"timeframe_days": timeframeDays,
	})
	if err != nil {
		middleware.WriteError(w, http.StatusBadGateway, "AI_SERVICE_UNAVAILABLE", "AI progress analysis service failed: "+err.Error())
		return
	}

	conf := 0.8
	if c, ok := aiRes["confidence_score"].(float64); ok && c > 0 {
		conf = c
	} else if c, ok := aiRes["confidence"].(float64); ok && c > 0 {
		conf = c
	}

	sourceMap := aiRes
	if dataMap, ok := aiRes["data"].(map[string]any); ok {
		sourceMap = dataMap
	}

	if insights, ok := sourceMap["insights"].([]any); ok {
		for _, item := range insights {
			var content, insightType string
			insightType = "PROGRESS"
			switch v := item.(type) {
			case string:
				content = v
			case map[string]any:
				if t, ok := v["insight_type"].(string); ok && t != "" {
					insightType = strings.ToUpper(t)
				} else if t, ok := v["type"].(string); ok && t != "" {
					insightType = strings.ToUpper(t)
				} else if t, ok := v["category"].(string); ok && t != "" {
					insightType = strings.ToUpper(t)
				}
				if c, ok := v["content"].(string); ok && c != "" {
					content = c
				} else if c, ok := v["message"].(string); ok && c != "" {
					content = c
				} else if c, ok := v["summary"].(string); ok && c != "" {
					content = c
				} else if c, ok := v["description"].(string); ok && c != "" {
					content = c
				} else if c, ok := v["text"].(string); ok && c != "" {
					content = c
				}
			}
			content = strings.TrimSpace(content)
			if content == "" {
				continue
			}
			if len(content) > 990 {
				content = content[:990]
			}
			_, _ = h.Store.PG.Exec(r.Context(),
				`INSERT INTO ai_insights (id, user_id, insight_type, content, confidence, is_dismissed, source_data_ref, created_at, updated_at)
				 VALUES ($1, $2, $3, $4, $5, false, $6, NOW(), NOW())`,
				uuid.New(), uid, insightType, content, conf, fmt.Sprintf("progress_%dd", timeframeDays),
			)
		}
	}

	middleware.WriteJSON(w, http.StatusOK, aiRes)
}

func (h *AIHandler) EstimateMeal(w http.ResponseWriter, r *http.Request) {
	if _, ok := middleware.UserIDFromContext(r.Context()); !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid multipart upload")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Please upload a non-empty meal photo")
		return
	}
	defer file.Close()

	fileBytes, err := io.ReadAll(io.LimitReader(file, 16<<20))
	if err != nil || len(fileBytes) == 0 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Uploaded meal photo is empty")
		return
	}
	contentType := header.Header.Get("Content-Type")
	if contentType == "" {
		contentType = http.DetectContentType(fileBytes)
	}
	if !strings.HasPrefix(contentType, "image/") {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Meal estimation requires an image file")
		return
	}

	reqID := uuid.New()
	aiRes, _, err := h.AI.PostMultipartFile(r.Context(), "/api/v1/estimation/meal", reqID, header.Filename, contentType, fileBytes)
	if err != nil {
		middleware.WriteError(w, http.StatusBadGateway, "AI_SERVICE_UNAVAILABLE", "AI meal estimation failed: "+err.Error())
		return
	}

	middleware.WriteJSON(w, http.StatusOK, aiRes)
}

func (h *AIHandler) GetInsights(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, insight_type, content, confidence, is_dismissed, source_data_ref, created_at
		 FROM ai_insights
		 WHERE user_id=$1 AND is_dismissed=false
		 ORDER BY created_at DESC
		 LIMIT 50`,
		uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch AI insights")
		return
	}
	defer rows.Close()

	list := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var iType, content string
		var conf float64
		var dismissed bool
		var ref *string
		var createdAt time.Time
		if err := rows.Scan(&id, &iType, &content, &conf, &dismissed, &ref, &createdAt); err == nil {
			list = append(list, map[string]any{
				"id":            id,
				"insightType":   iType,
				"content":       content,
				"confidence":    conf,
				"dismissed":     dismissed,
				"sourceDataRef": ref,
				"createdAt":     createdAt,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, list)
}

func (h *AIHandler) DismissInsight(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid insight id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE ai_insights SET is_dismissed=true, updated_at=NOW() WHERE id=$1 AND user_id=$2`,
		id, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Insight not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

package handlers

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type BodyCompHandler struct {
	Store *db.Store
	AI    *AIClient
}

type measurementInput struct {
	MetricName  string   `json:"metricName"`
	MetricValue float64  `json:"metricValue"`
	MetricUnit  string   `json:"metricUnit"`
	Confidence  *float64 `json:"confidence"`
}

func resolveMetricUnit(metricKey string) string {
	k := strings.ToLower(metricKey)
	if strings.Contains(k, "pct") || strings.Contains(k, "percent") {
		return "%"
	}
	if k == "bmi" {
		return "kg/m²"
	}
	if strings.Contains(k, "bmr") {
		return "kcal"
	}
	if strings.Contains(k, "visceral") {
		return "level"
	}
	if strings.Contains(k, "score") {
		return "score"
	}
	if strings.Contains(k, "ratio") || strings.Contains(k, "rate") {
		return "ratio"
	}
	if strings.Contains(k, "height") {
		return "cm"
	}
	return "kg"
}

func (h *BodyCompHandler) loadReportMeasurements(ctx context.Context, reportID uuid.UUID) []map[string]any {
	rows, err := h.Store.PG.Query(ctx,
		`SELECT id, metric_name, metric_value, metric_unit, confidence, user_corrected
		 FROM body_composition_measurements
		 WHERE report_id=$1
		 ORDER BY created_at ASC`,
		reportID,
	)
	if err != nil {
		return []map[string]any{}
	}
	defer rows.Close()

	list := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var name, unit string
		var val float64
		var conf *float64
		var corrected bool
		if err := rows.Scan(&id, &name, &val, &unit, &conf, &corrected); err == nil {
			list = append(list, map[string]any{
				"id":            id,
				"metricName":    name,
				"metricValue":   val,
				"metricUnit":    unit,
				"confidence":    conf,
				"userCorrected": corrected,
			})
		}
	}
	return list
}

func (h *BodyCompHandler) CreateReport(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		ReportDate   *string            `json:"reportDate"`
		ReportType   string             `json:"reportType"`
		Notes        *string            `json:"notes"`
		Measurements []measurementInput `json:"measurements"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid report payload")
		return
	}

	reportDate := time.Now().UTC().Format("2006-01-02")
	if body.ReportDate != nil && strings.TrimSpace(*body.ReportDate) != "" {
		reportDate = strings.TrimSpace(*body.ReportDate)
	}
	reportType := strings.ToUpper(strings.TrimSpace(body.ReportType))
	if reportType == "" {
		reportType = "MANUAL"
	}

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create report")
		return
	}
	defer tx.Rollback(r.Context())

	reportID := uuid.New()
	_, err = tx.Exec(r.Context(),
		`INSERT INTO body_composition_reports (id, user_id, report_date, report_type, source, user_reviewed, notes, created_at, updated_at)
		 VALUES ($1, $2, $3::date, $4, 'MANUAL', true, $5, NOW(), NOW())`,
		reportID, uid, reportDate, reportType, body.Notes,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to save report")
		return
	}

	for _, m := range body.Measurements {
		if strings.TrimSpace(m.MetricName) == "" {
			continue
		}
		unit := strings.TrimSpace(m.MetricUnit)
		if unit == "" {
			unit = resolveMetricUnit(m.MetricName)
		}
		_, err = tx.Exec(r.Context(),
			`INSERT INTO body_composition_measurements (id, report_id, metric_name, metric_value, metric_unit, confidence, user_corrected, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, $5, 1.0, false, NOW(), NOW())`,
			uuid.New(), reportID, strings.TrimSpace(m.MetricName), m.MetricValue, unit,
		)
		if err != nil {
			middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to save measurement")
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit report")
		return
	}

	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id":           reportID,
		"userId":       uid,
		"reportDate":   reportDate,
		"reportType":   reportType,
		"source":       "MANUAL",
		"userReviewed": true,
		"notes":        body.Notes,
		"measurements": h.loadReportMeasurements(r.Context(), reportID),
	})
}

func (h *BodyCompHandler) UploadAndExtractReport(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid multipart upload")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Please upload a non-empty scan image")
		return
	}
	defer file.Close()

	fileBytes, err := io.ReadAll(io.LimitReader(file, 16<<20))
	if err != nil || len(fileBytes) == 0 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Uploaded scan image has no content")
		return
	}

	contentType := header.Header.Get("Content-Type")
	if contentType == "" {
		contentType = http.DetectContentType(fileBytes)
	}
	if !strings.HasPrefix(contentType, "image/") {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Only image scans (JPEG, PNG, WEBP) are supported")
		return
	}

	reportType := strings.ToUpper(strings.TrimSpace(r.FormValue("reportType")))
	if reportType == "" {
		reportType = "INBODY"
	}

	var heightCm *float64
	_ = h.Store.PG.QueryRow(r.Context(), `SELECT height_cm FROM user_profiles WHERE user_id=$1`, uid).Scan(&heightCm)

	reqID := uuid.New()
	aiPayload := map[string]any{
		"image_base64": base64.StdEncoding.EncodeToString(fileBytes),
		"mime_type":    contentType,
	}
	if heightCm != nil {
		aiPayload["height_cm"] = *heightCm
	}

	aiRes, _, err := h.AI.PostJSON(r.Context(), "/api/v1/ocr/scan", reqID, aiPayload)
	if err != nil {
		middleware.WriteError(w, http.StatusBadGateway, "AI_SERVICE_UNAVAILABLE", "AI OCR service failed: "+err.Error())
		return
	}

	conf := 0.85
	if c, ok := aiRes["confidence"].(float64); ok && c > 0 {
		conf = c
	}

	measurementsMap, _ := aiRes["measurements"].(map[string]any)
	if len(measurementsMap) == 0 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "AI Vision extraction yielded 0 metrics")
		return
	}

	rawJSON, _ := json.Marshal(aiRes)
	reportDate := time.Now().UTC().Format("2006-01-02")
	reportID := uuid.New()

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not save OCR report")
		return
	}
	defer tx.Rollback(r.Context())

	_, err = tx.Exec(r.Context(),
		`INSERT INTO body_composition_reports (id, user_id, report_date, report_type, source, ai_confidence, user_reviewed, ai_raw_response, created_at, updated_at)
		 VALUES ($1, $2, $3::date, $4, 'OCR', $5, false, $6::jsonb, NOW(), NOW())`,
		reportID, uid, reportDate, reportType, conf, string(rawJSON),
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to save OCR report")
		return
	}

	insertedCount := 0
	for k, v := range measurementsMap {
		var numVal float64
		var hasVal bool
		unit := ""
		switch typed := v.(type) {
		case float64:
			numVal = typed
			hasVal = true
		case map[string]any:
			if fv, ok := typed["value"].(float64); ok {
				numVal = fv
				hasVal = true
			}
			if u, ok := typed["unit"].(string); ok {
				unit = u
			}
		}
		if !hasVal {
			continue
		}
		if unit == "" {
			unit = resolveMetricUnit(k)
		}
		_, err = tx.Exec(r.Context(),
			`INSERT INTO body_composition_measurements (id, report_id, metric_name, metric_value, metric_unit, confidence, user_corrected, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, $5, $6, false, NOW(), NOW())`,
			uuid.New(), reportID, k, numVal, unit, conf,
		)
		if err == nil {
			insertedCount++
		}
	}

	if insertedCount == 0 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "AI Vision extraction yielded 0 numeric metrics")
		return
	}

	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit OCR report")
		return
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":               reportID,
		"userId":           uid,
		"reportDate":       reportDate,
		"reportType":       reportType,
		"source":           "OCR",
		"aiConfidence":     conf,
		"userReviewed":     false,
		"measurements":     h.loadReportMeasurements(r.Context(), reportID),
		"derivedFields":    aiRes["derivedFields"],
		"missingMandatory": aiRes["missingMandatory"],
	})
}

func (h *BodyCompHandler) ConfirmReport(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	reportID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid report id")
		return
	}
	var body struct {
		ReportDate   *string            `json:"reportDate"`
		ReportType   *string            `json:"reportType"`
		Notes        *string            `json:"notes"`
		Measurements []measurementInput `json:"measurements"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid confirmation payload")
		return
	}

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not confirm report")
		return
	}
	defer tx.Rollback(r.Context())

	tag, err := tx.Exec(r.Context(),
		`UPDATE body_composition_reports
		 SET user_reviewed = true,
		     report_date = COALESCE(NULLIF(TRIM($1), '')::date, report_date),
		     report_type = COALESCE(NULLIF(UPPER(TRIM($2)), ''), report_type),
		     notes = COALESCE($3, notes),
		     updated_at = NOW()
		 WHERE id=$4 AND user_id=$5`,
		body.ReportDate, body.ReportType, body.Notes, reportID, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Body composition report not found")
		return
	}

	if body.Measurements != nil {
		_, _ = tx.Exec(r.Context(), `DELETE FROM body_composition_measurements WHERE report_id=$1`, reportID)
		for _, m := range body.Measurements {
			if strings.TrimSpace(m.MetricName) == "" {
				continue
			}
			unit := strings.TrimSpace(m.MetricUnit)
			if unit == "" {
				unit = resolveMetricUnit(m.MetricName)
			}
			conf := 1.0
			if m.Confidence != nil {
				conf = *m.Confidence
			}
			_, err = tx.Exec(r.Context(),
				`INSERT INTO body_composition_measurements (id, report_id, metric_name, metric_value, metric_unit, confidence, user_corrected, created_at, updated_at)
				 VALUES ($1, $2, $3, $4, $5, $6, true, NOW(), NOW())`,
				uuid.New(), reportID, strings.TrimSpace(m.MetricName), m.MetricValue, unit, conf,
			)
			if err != nil {
				middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to save confirmed measurements")
				return
			}
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit report confirmation")
		return
	}

	r.SetPathValue("id", reportID.String())
	h.GetReport(w, r)
}

func (h *BodyCompHandler) ListReports(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	q := r.URL.Query()
	var fromDate, toDate *string
	if f := strings.TrimSpace(q.Get("from")); f != "" {
		fromDate = &f
	}
	if t := strings.TrimSpace(q.Get("to")); t != "" {
		toDate = &t
	}
	limit := 100
	if sz, err := strconv.Atoi(q.Get("size")); err == nil && sz > 0 && sz <= 500 {
		limit = sz
	}

	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, report_date::text, report_type, source, file_id, ai_confidence, user_reviewed, notes, created_at, updated_at
		 FROM body_composition_reports
		 WHERE user_id=$1
		   AND ($2::date IS NULL OR report_date >= $2::date)
		   AND ($3::date IS NULL OR report_date <= $3::date)
		 ORDER BY report_date DESC, created_at DESC
		 LIMIT $4`,
		uid, fromDate, toDate, limit,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch reports")
		return
	}
	defer rows.Close()

	reports := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var reportDate, reportType, source string
		var fileID *uuid.UUID
		var aiConf *float64
		var reviewed bool
		var notes *string
		var createdAt, updatedAt time.Time
		if err := rows.Scan(&id, &reportDate, &reportType, &source, &fileID, &aiConf, &reviewed, &notes, &createdAt, &updatedAt); err == nil {
			reports = append(reports, map[string]any{
				"id":           id,
				"userId":       uid,
				"reportDate":   reportDate,
				"reportType":   reportType,
				"source":       source,
				"fileId":       fileID,
				"aiConfidence": aiConf,
				"userReviewed": reviewed,
				"notes":        notes,
				"createdAt":    createdAt,
				"updatedAt":    updatedAt,
				"measurements": []map[string]any{},
			})
		}
	}
	for i, rep := range reports {
		reports[i]["measurements"] = h.loadReportMeasurements(r.Context(), rep["id"].(uuid.UUID))
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": reports})
}

func (h *BodyCompHandler) GetReport(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	reportID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid report id")
		return
	}
	var reportDate, reportType, source string
	var fileID *uuid.UUID
	var aiConf *float64
	var reviewed bool
	var notes *string
	var createdAt, updatedAt time.Time
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT report_date::text, report_type, source, file_id, ai_confidence, user_reviewed, notes, created_at, updated_at
		 FROM body_composition_reports WHERE id=$1 AND user_id=$2`,
		reportID, uid,
	).Scan(&reportDate, &reportType, &source, &fileID, &aiConf, &reviewed, &notes, &createdAt, &updatedAt)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Body composition report not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id":           reportID,
		"userId":       uid,
		"reportDate":   reportDate,
		"reportType":   reportType,
		"source":       source,
		"fileId":       fileID,
		"aiConfidence": aiConf,
		"userReviewed": reviewed,
		"notes":        notes,
		"createdAt":    createdAt,
		"updatedAt":    updatedAt,
		"measurements": h.loadReportMeasurements(r.Context(), reportID),
	})
}

func (h *BodyCompHandler) DeleteReport(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	reportID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid report id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(), `DELETE FROM body_composition_reports WHERE id=$1 AND user_id=$2`, reportID, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Body composition report not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *BodyCompHandler) GetTrends(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	metric := strings.TrimSpace(r.URL.Query().Get("metric"))
	if metric == "" {
		metric = "weight"
	}
	fromDate := strings.TrimSpace(r.URL.Query().Get("from"))
	if fromDate == "" {
		fromDate = time.Now().UTC().AddDate(0, -6, 0).Format("2006-01-02")
	}
	toDate := strings.TrimSpace(r.URL.Query().Get("to"))
	if toDate == "" {
		toDate = time.Now().UTC().Format("2006-01-02")
	}

	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT r.report_date::text, m.metric_value
		 FROM body_composition_reports r
		 JOIN body_composition_measurements m ON m.report_id = r.id
		 WHERE r.user_id=$1
		   AND r.report_date >= $2::date
		   AND r.report_date <= $3::date
		   AND LOWER(m.metric_name) = LOWER($4)
		 ORDER BY r.report_date ASC`,
		uid, fromDate, toDate, metric,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to compute trends")
		return
	}
	defer rows.Close()

	points := []map[string]any{}
	var vals []float64
	for rows.Next() {
		var d string
		var v float64
		if err := rows.Scan(&d, &v); err == nil {
			points = append(points, map[string]any{"date": d, "value": v})
			vals = append(vals, v)
		}
	}

	direction := "STABLE"
	changePct := 0.0
	if len(vals) >= 2 {
		first, last := vals[0], vals[len(vals)-1]
		if last > first {
			direction = "UP"
		} else if last < first {
			direction = "DOWN"
		}
		if first != 0 {
			changePct = math.Round(((last-first)/first)*10000) / 100
		}
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"metric":     metric,
		"dataPoints": points,
		"trend": map[string]any{
			"direction":     direction,
			"changePercent": changePct,
		},
	})
}

type bodyMeasurementPayload struct {
	MeasuredAt     *string  `json:"measuredAt"`
	WeightKg       *float64 `json:"weightKg"`
	NeckCm         *float64 `json:"neckCm"`
	ChestCm        *float64 `json:"chestCm"`
	WaistCm        *float64 `json:"waistCm"`
	BellyCm        *float64 `json:"bellyCm"`
	HipsCm         *float64 `json:"hipsCm"`
	LeftBicepCm    *float64 `json:"leftBicepCm"`
	RightBicepCm   *float64 `json:"rightBicepCm"`
	LeftForearmCm  *float64 `json:"leftForearmCm"`
	RightForearmCm *float64 `json:"rightForearmCm"`
	LeftThighCm    *float64 `json:"leftThighCm"`
	RightThighCm   *float64 `json:"rightThighCm"`
	LeftCalfCm     *float64 `json:"leftCalfCm"`
	RightCalfCm    *float64 `json:"rightCalfCm"`
	Notes          *string  `json:"notes"`
}

func (h *BodyCompHandler) CreateBodyMeasurement(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var b bodyMeasurementPayload
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid body measurement payload")
		return
	}
	measuredAt := time.Now().UTC()
	if b.MeasuredAt != nil && strings.TrimSpace(*b.MeasuredAt) != "" {
		if t, err := time.Parse(time.RFC3339, *b.MeasuredAt); err == nil {
			measuredAt = t
		} else if t, err := time.Parse("2006-01-02", *b.MeasuredAt); err == nil {
			measuredAt = t
		}
	}
	id := uuid.New()
	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO body_measurements (id, user_id, measured_at, weight_kg, neck_cm, chest_cm, waist_cm, belly_cm, hips_cm, left_bicep_cm, right_bicep_cm, left_forearm_cm, right_forearm_cm, left_thigh_cm, right_thigh_cm, left_calf_cm, right_calf_cm, notes, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, NOW(), NOW())`,
		id, uid, measuredAt, b.WeightKg, b.NeckCm, b.ChestCm, b.WaistCm, b.BellyCm, b.HipsCm,
		b.LeftBicepCm, b.RightBicepCm, b.LeftForearmCm, b.RightForearmCm, b.LeftThighCm, b.RightThighCm,
		b.LeftCalfCm, b.RightCalfCm, b.Notes,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to save body measurement")
		return
	}
	r.SetPathValue("id", id.String())
	h.GetBodyMeasurement(w, r)
}

func (h *BodyCompHandler) ListBodyMeasurements(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, measured_at, weight_kg, neck_cm, chest_cm, waist_cm, belly_cm, hips_cm,
		        left_bicep_cm, right_bicep_cm, left_forearm_cm, right_forearm_cm,
		        left_thigh_cm, right_thigh_cm, left_calf_cm, right_calf_cm, notes, created_at
		 FROM body_measurements
		 WHERE user_id=$1
		 ORDER BY measured_at DESC
		 LIMIT 100`,
		uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch body measurements")
		return
	}
	defer rows.Close()

	list := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var measuredAt, createdAt time.Time
		var wKg, neck, chest, waist, belly, hips, lb, rb, lf, rf, lt, rt, lc, rc *float64
		var notes *string
		if err := rows.Scan(&id, &measuredAt, &wKg, &neck, &chest, &waist, &belly, &hips, &lb, &rb, &lf, &rf, &lt, &rt, &lc, &rc, &notes, &createdAt); err == nil {
			list = append(list, map[string]any{
				"id": id, "userId": uid, "measuredAt": measuredAt, "weightKg": wKg,
				"neckCm": neck, "chestCm": chest, "waistCm": waist, "bellyCm": belly, "hipsCm": hips,
				"leftBicepCm": lb, "rightBicepCm": rb, "leftForearmCm": lf, "rightForearmCm": rf,
				"leftThighCm": lt, "rightThighCm": rt, "leftCalfCm": lc, "rightCalfCm": rc,
				"notes": notes, "createdAt": createdAt,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": list})
}

func (h *BodyCompHandler) GetBodyMeasurement(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid measurement id")
		return
	}
	var measuredAt, createdAt time.Time
	var wKg, neck, chest, waist, belly, hips, lb, rb, lf, rf, lt, rt, lc, rc *float64
	var notes *string
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT measured_at, weight_kg, neck_cm, chest_cm, waist_cm, belly_cm, hips_cm,
		        left_bicep_cm, right_bicep_cm, left_forearm_cm, right_forearm_cm,
		        left_thigh_cm, right_thigh_cm, left_calf_cm, right_calf_cm, notes, created_at
		 FROM body_measurements WHERE id=$1 AND user_id=$2`,
		id, uid,
	).Scan(&measuredAt, &wKg, &neck, &chest, &waist, &belly, &hips, &lb, &rb, &lf, &rf, &lt, &rt, &lc, &rc, &notes, &createdAt)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Measurement not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id": id, "userId": uid, "measuredAt": measuredAt, "weightKg": wKg,
		"neckCm": neck, "chestCm": chest, "waistCm": waist, "bellyCm": belly, "hipsCm": hips,
		"leftBicepCm": lb, "rightBicepCm": rb, "leftForearmCm": lf, "rightForearmCm": rf,
		"leftThighCm": lt, "rightThighCm": rt, "leftCalfCm": lc, "rightCalfCm": rc,
		"notes": notes, "createdAt": createdAt,
	})
}

func (h *BodyCompHandler) UpdateBodyMeasurement(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid measurement id")
		return
	}
	var b bodyMeasurementPayload
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid body measurement payload")
		return
	}
	var measuredAt *time.Time
	if b.MeasuredAt != nil && strings.TrimSpace(*b.MeasuredAt) != "" {
		if t, err := time.Parse(time.RFC3339, *b.MeasuredAt); err == nil {
			measuredAt = &t
		}
	}
	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE body_measurements
		 SET measured_at = COALESCE($1, measured_at),
		     weight_kg = COALESCE($2, weight_kg),
		     neck_cm = COALESCE($3, neck_cm),
		     chest_cm = COALESCE($4, chest_cm),
		     waist_cm = COALESCE($5, waist_cm),
		     belly_cm = COALESCE($6, belly_cm),
		     hips_cm = COALESCE($7, hips_cm),
		     left_bicep_cm = COALESCE($8, left_bicep_cm),
		     right_bicep_cm = COALESCE($9, right_bicep_cm),
		     left_forearm_cm = COALESCE($10, left_forearm_cm),
		     right_forearm_cm = COALESCE($11, right_forearm_cm),
		     left_thigh_cm = COALESCE($12, left_thigh_cm),
		     right_thigh_cm = COALESCE($13, right_thigh_cm),
		     left_calf_cm = COALESCE($14, left_calf_cm),
		     right_calf_cm = COALESCE($15, right_calf_cm),
		     notes = COALESCE($16, notes),
		     updated_at = NOW()
		 WHERE id=$17 AND user_id=$18`,
		measuredAt, b.WeightKg, b.NeckCm, b.ChestCm, b.WaistCm, b.BellyCm, b.HipsCm,
		b.LeftBicepCm, b.RightBicepCm, b.LeftForearmCm, b.RightForearmCm, b.LeftThighCm, b.RightThighCm,
		b.LeftCalfCm, b.RightCalfCm, b.Notes, id, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Measurement not found")
		return
	}
	r.SetPathValue("id", id.String())
	h.GetBodyMeasurement(w, r)
}

func (h *BodyCompHandler) DeleteBodyMeasurement(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid measurement id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(), `DELETE FROM body_measurements WHERE id=$1 AND user_id=$2`, id, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Measurement not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

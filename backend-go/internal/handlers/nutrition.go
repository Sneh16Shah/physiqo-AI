package handlers

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type NutritionHandler struct {
	Store *db.Store
}

func (h *NutritionHandler) ListFoods(w http.ResponseWriter, r *http.Request) {
	uid, _ := middleware.UserIDFromContext(r.Context())
	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("search"))
	customParam := strings.TrimSpace(q.Get("custom"))
	dietaryType := strings.TrimSpace(q.Get("dietaryType"))

	var searchPattern, dt *string
	if search != "" {
		p := "%" + strings.ToLower(search) + "%"
		searchPattern = &p
	}
	if dietaryType != "" {
		v := strings.ToUpper(dietaryType)
		dt = &v
	}
	var customFilter *bool
	if customParam != "" {
		b := strings.EqualFold(customParam, "true")
		customFilter = &b
	}
	limit := 200
	if sz, err := strconv.Atoi(q.Get("size")); err == nil && sz > 0 && sz <= 500 {
		limit = sz
	}

	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, name, brand,
		        COALESCE(serving_size_g, serving_size, 100),
		        COALESCE(serving_label, serving_unit, 'g'),
		        COALESCE(calories_kcal, calories, 0),
		        protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg,
		        COALESCE(is_custom, false),
		        COALESCE(verified, is_verified, false),
		        dietary_type
		 FROM foods
		 WHERE ($1::text IS NULL OR LOWER(name) LIKE $1 OR LOWER(COALESCE(brand, '')) LIKE $1)
		   AND ($2::boolean IS NULL OR COALESCE(is_custom, false) = $2)
		   AND ($3::text IS NULL OR UPPER(COALESCE(dietary_type, '')) = $3)
		   AND (COALESCE(is_custom, false) = false OR created_by = $4)
		 ORDER BY name ASC
		 LIMIT $5`,
		searchPattern, customFilter, dt, uid, limit,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch foods")
		return
	}
	defer rows.Close()

	list := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var name, sLabel string
		var brand, diet *string
		var sSize, cal, pro, carb, fat float64
		var fiber, sugar, sodium *float64
		var isCustom, verified bool
		if err := rows.Scan(&id, &name, &brand, &sSize, &sLabel, &cal, &pro, &carb, &fat, &fiber, &sugar, &sodium, &isCustom, &verified, &diet); err == nil {
			list = append(list, map[string]any{
				"id":           id,
				"name":         name,
				"brand":        brand,
				"servingSizeG": sSize,
				"servingLabel": sLabel,
				"caloriesKcal": cal,
				"proteinG":     pro,
				"carbsG":       carb,
				"fatG":         fat,
				"fiberG":       fiber,
				"sugarG":       sugar,
				"sodiumMg":     sodium,
				"custom":       isCustom,
				"verified":     verified,
				"dietaryType":  diet,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": list})
}

func (h *NutritionHandler) GetFood(w http.ResponseWriter, r *http.Request) {
	uid, _ := middleware.UserIDFromContext(r.Context())
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid food id")
		return
	}
	var name, sLabel string
	var brand, diet *string
	var sSize, cal, pro, carb, fat float64
	var fiber, sugar, sodium *float64
	var isCustom, verified bool
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT name, brand,
		        COALESCE(serving_size_g, serving_size, 100),
		        COALESCE(serving_label, serving_unit, 'g'),
		        COALESCE(calories_kcal, calories, 0),
		        protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg,
		        COALESCE(is_custom, false), COALESCE(verified, is_verified, false), dietary_type
		 FROM foods WHERE id=$1 AND (COALESCE(is_custom, false)=false OR created_by=$2)`,
		id, uid,
	).Scan(&name, &brand, &sSize, &sLabel, &cal, &pro, &carb, &fat, &fiber, &sugar, &sodium, &isCustom, &verified, &diet)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Food not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id": id, "name": name, "brand": brand,
		"servingSizeG": sSize, "servingLabel": sLabel, "caloriesKcal": cal,
		"proteinG": pro, "carbsG": carb, "fatG": fat, "fiberG": fiber,
		"sugarG": sugar, "sodiumMg": sodium, "custom": isCustom, "verified": verified, "dietaryType": diet,
	})
}

func (h *NutritionHandler) CreateFood(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		Name         string   `json:"name"`
		Brand        *string  `json:"brand"`
		ServingSizeG *float64 `json:"servingSizeG"`
		ServingLabel *string  `json:"servingLabel"`
		CaloriesKcal *float64 `json:"caloriesKcal"`
		ProteinG     *float64 `json:"proteinG"`
		CarbsG       *float64 `json:"carbsG"`
		FatG         *float64 `json:"fatG"`
		FiberG       *float64 `json:"fiberG"`
		SugarG       *float64 `json:"sugarG"`
		SodiumMg     *float64 `json:"sodiumMg"`
		DietaryType  *string  `json:"dietaryType"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Food name is required")
		return
	}
	sSize := 100.0
	if body.ServingSizeG != nil && *body.ServingSizeG > 0 {
		sSize = *body.ServingSizeG
	}
	sLabel := "g"
	if body.ServingLabel != nil && strings.TrimSpace(*body.ServingLabel) != "" {
		sLabel = strings.TrimSpace(*body.ServingLabel)
	}
	cal, pro, carb, fat := 0.0, 0.0, 0.0, 0.0
	if body.CaloriesKcal != nil {
		cal = *body.CaloriesKcal
	}
	if body.ProteinG != nil {
		pro = *body.ProteinG
	}
	if body.CarbsG != nil {
		carb = *body.CarbsG
	}
	if body.FatG != nil {
		fat = *body.FatG
	}

	id := uuid.New()
	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO foods (id, name, brand, serving_size, serving_unit, calories, serving_size_g, serving_label, calories_kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sodium_mg, is_custom, is_verified, verified, dietary_type, created_by, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $4, $5, $6, $7, $8, $9, $10, $11, $12, true, false, false, $13, $14, NOW(), NOW())`,
		id, strings.TrimSpace(body.Name), body.Brand, sSize, sLabel, cal, pro, carb, fat, body.FiberG, body.SugarG, body.SodiumMg, body.DietaryType, uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to create custom food")
		return
	}
	r.SetPathValue("id", id.String())
	h.GetFood(w, r)
}

func (h *NutritionHandler) loadMealDTO(ctx context.Context, mealID uuid.UUID, uid uuid.UUID) (map[string]any, error) {
	var mType, mDate string
	var mTime, notes *string
	err := h.Store.PG.QueryRow(ctx,
		`SELECT meal_type, meal_date::text, meal_time::text, notes
		 FROM meals WHERE id=$1 AND user_id=$2`,
		mealID, uid,
	).Scan(&mType, &mDate, &mTime, &notes)
	if err != nil {
		return nil, err
	}

	rows, err := h.Store.PG.Query(ctx,
		`SELECT mi.id, COALESCE(mi.quantity, mi.servings, 1.0),
		        f.id, f.name, f.brand,
		        COALESCE(f.serving_size_g, f.serving_size, 100),
		        COALESCE(f.serving_label, f.serving_unit, 'g'),
		        COALESCE(f.calories_kcal, f.calories, 0), f.protein_g, f.carbs_g, f.fat_g,
		        COALESCE(f.dietary_type, 'VEG')
		 FROM meal_items mi
		 JOIN foods f ON f.id = mi.food_id
		 WHERE mi.meal_id=$1
		 ORDER BY mi.created_at ASC`,
		mealID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []map[string]any{}
	var totCal, totPro, totCarb, totFat float64
	for rows.Next() {
		var itemID, foodID uuid.UUID
		var qty, sSize, cal, pro, carb, fat float64
		var fName, sLabel, dietType string
		var brand *string
		if err := rows.Scan(&itemID, &qty, &foodID, &fName, &brand, &sSize, &sLabel, &cal, &pro, &carb, &fat, &dietType); err == nil {
			iCal := math.Round(cal*qty*10) / 10
			iPro := math.Round(pro*qty*10) / 10
			iCarb := math.Round(carb*qty*10) / 10
			iFat := math.Round(fat*qty*10) / 10
			totCal += iCal
			totPro += iPro
			totCarb += iCarb
			totFat += iFat
			items = append(items, map[string]any{
				"id":           itemID,
				"foodId":       foodID,
				"foodName":     fName,
				"brand":        brand,
				"servingSizeG": sSize,
				"servingLabel": sLabel,
				"quantity":     qty,
				"caloriesKcal": iCal,
				"proteinG":     iPro,
				"carbsG":       iCarb,
				"fatG":         iFat,
				"dietaryType":  dietType,
			})
		}
	}

	return map[string]any{
		"id":       mealID,
		"userId":   uid,
		"mealType": mType,
		"mealDate": mDate,
		"mealTime": mTime,
		"notes":    notes,
		"items":    items,
		"totals": map[string]any{
			"calories": math.Round(totCal*10) / 10,
			"protein":  math.Round(totPro*10) / 10,
			"carbs":    math.Round(totCarb*10) / 10,
			"fat":      math.Round(totFat*10) / 10,
		},
	}, nil
}

func (h *NutritionHandler) CreateMeal(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		MealType string  `json:"mealType"`
		MealDate string  `json:"mealDate"`
		MealTime *string `json:"mealTime"`
		Notes    *string `json:"notes"`
		Items    []struct {
			FoodID   string  `json:"foodId"`
			Quantity float64 `json:"quantity"`
		} `json:"items"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.MealType) == "" {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "mealType is required")
		return
	}
	mType := strings.ToUpper(strings.TrimSpace(body.MealType))
	mDate := strings.TrimSpace(body.MealDate)
	if mDate == "" {
		mDate = time.Now().UTC().Format("2006-01-02")
	}

	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not create meal")
		return
	}
	defer tx.Rollback(r.Context())

	var mealID uuid.UUID
	err = tx.QueryRow(r.Context(),
		`SELECT id FROM meals WHERE user_id=$1 AND meal_type=$2 AND meal_date=$3::date`,
		uid, mType, mDate,
	).Scan(&mealID)
	if err != nil {
		mealID = uuid.New()
		_, err = tx.Exec(r.Context(),
			`INSERT INTO meals (id, user_id, meal_type, meal_date, meal_time, notes, created_at, updated_at)
			 VALUES ($1, $2, $3, $4::date, COALESCE(NULLIF($5, '')::time, CURRENT_TIME), $6, NOW(), NOW())`,
			mealID, uid, mType, mDate, body.MealTime, body.Notes,
		)
		if err != nil {
			middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to save meal")
			return
		}
	}

	for _, it := range body.Items {
		fUUID, err := uuid.Parse(it.FoodID)
		if err != nil {
			continue
		}
		qty := it.Quantity
		if qty <= 0 {
			qty = 1
		}
		_, err = tx.Exec(r.Context(),
			`INSERT INTO meal_items (id, meal_id, food_id, servings, quantity, created_at, updated_at)
			 VALUES ($1, $2, $3, $4, $4, NOW(), NOW())`,
			uuid.New(), mealID, fUUID, qty,
		)
		if err != nil {
			middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid food item in meal")
			return
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not commit meal")
		return
	}
	dto, _ := h.loadMealDTO(r.Context(), mealID, uid)
	middleware.WriteJSON(w, http.StatusCreated, dto)
}

func (h *NutritionHandler) ListMeals(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	q := r.URL.Query()
	var datePtr, fromPtr, toPtr *string
	if d := strings.TrimSpace(q.Get("date")); d != "" {
		datePtr = &d
	}
	if f := strings.TrimSpace(q.Get("from")); f != "" {
		fromPtr = &f
	}
	if t := strings.TrimSpace(q.Get("to")); t != "" {
		toPtr = &t
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id FROM meals
		 WHERE user_id=$1
		   AND ($2::date IS NULL OR meal_date = $2::date)
		   AND ($3::date IS NULL OR meal_date >= $3::date)
		   AND ($4::date IS NULL OR meal_date <= $4::date)
		 ORDER BY meal_date DESC, meal_time ASC
		 LIMIT 100`,
		uid, datePtr, fromPtr, toPtr,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch meals")
		return
	}
	defer rows.Close()

	var mealIDs []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if rows.Scan(&id) == nil {
			mealIDs = append(mealIDs, id)
		}
	}
	rows.Close()

	list := []map[string]any{}
	for _, id := range mealIDs {
		if dto, err := h.loadMealDTO(r.Context(), id, uid); err == nil {
			list = append(list, dto)
		}
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"content": list})
}

func (h *NutritionHandler) GetMeal(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid meal id")
		return
	}
	dto, err := h.loadMealDTO(r.Context(), id, uid)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Meal not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, dto)
}

func (h *NutritionHandler) UpdateMeal(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	mealID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid meal id")
		return
	}
	var body struct {
		Notes *string `json:"notes"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE meals SET notes=COALESCE($1, notes), updated_at=NOW() WHERE id=$2 AND user_id=$3`,
		body.Notes, mealID, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Meal not found")
		return
	}
	dto, _ := h.loadMealDTO(r.Context(), mealID, uid)
	middleware.WriteJSON(w, http.StatusOK, dto)
}

func (h *NutritionHandler) DeleteMeal(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	mealID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid meal id")
		return
	}
	tx, err := h.Store.PG.Begin(r.Context())
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Could not delete meal")
		return
	}
	defer tx.Rollback(r.Context())
	_, _ = tx.Exec(r.Context(), `DELETE FROM meal_items WHERE meal_id=$1 AND meal_id IN (SELECT id FROM meals WHERE user_id=$2)`, mealID, uid)
	tag, err := tx.Exec(r.Context(), `DELETE FROM meals WHERE id=$1 AND user_id=$2`, mealID, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Meal not found")
		return
	}
	_ = tx.Commit(r.Context())
	w.WriteHeader(http.StatusNoContent)
}

func (h *NutritionHandler) DeleteMealItem(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	mealID, err := uuid.Parse(r.PathValue("mealId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid meal id")
		return
	}
	itemID, err := uuid.Parse(r.PathValue("itemId"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid item id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(),
		`DELETE FROM meal_items WHERE id=$1 AND meal_id=$2 AND meal_id IN (SELECT id FROM meals WHERE user_id=$3)`,
		itemID, mealID, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Meal item not found")
		return
	}
	var count int
	_ = h.Store.PG.QueryRow(r.Context(), `SELECT COUNT(*) FROM meal_items WHERE meal_id=$1`, mealID).Scan(&count)
	if count == 0 {
		_, _ = h.Store.PG.Exec(r.Context(), `DELETE FROM meals WHERE id=$1 AND user_id=$2`, mealID, uid)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	dto, _ := h.loadMealDTO(r.Context(), mealID, uid)
	middleware.WriteJSON(w, http.StatusOK, dto)
}

func (h *NutritionHandler) GetDailySummary(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	qDate := strings.TrimSpace(r.URL.Query().Get("date"))
	if qDate == "" {
		qDate = time.Now().UTC().Format("2006-01-02")
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id FROM meals WHERE user_id=$1 AND meal_date=$2::date ORDER BY meal_time ASC`,
		uid, qDate,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to compute daily summary")
		return
	}
	var mealIDs []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if rows.Scan(&id) == nil {
			mealIDs = append(mealIDs, id)
		}
	}
	rows.Close()

	var totCal, totPro, totCarb, totFat float64
	mealBreakdown := map[string]map[string]float64{}
	for _, id := range mealIDs {
		dto, err := h.loadMealDTO(r.Context(), id, uid)
		if err != nil {
			continue
		}
		mt := dto["mealType"].(string)
		totals := dto["totals"].(map[string]any)
		c := totals["calories"].(float64)
		p := totals["protein"].(float64)
		cb := totals["carbs"].(float64)
		f := totals["fat"].(float64)
		totCal += c
		totPro += p
		totCarb += cb
		totFat += f
		cur := mealBreakdown[mt]
		if cur == nil {
			cur = map[string]float64{}
		}
		cur["calories"] += c
		cur["protein"] += p
		cur["carbs"] += cb
		cur["fat"] += f
		mealBreakdown[mt] = cur
	}

	var goalMap map[string]any
	var gID uuid.UUID
	var gCal, gPro, gCarb, gFat float64
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT id, COALESCE(calories_kcal, target_calories, 2000),
		        COALESCE(protein_g, target_protein_g, 150),
		        COALESCE(carbs_g, target_carbs_g, 200),
		        COALESCE(fat_g, target_fat_g, 65)
		 FROM nutrition_goals
		 WHERE user_id=$1
		 ORDER BY effective_from DESC, created_at DESC LIMIT 1`,
		uid,
	).Scan(&gID, &gCal, &gPro, &gCarb, &gFat)
	if err == nil {
		goalMap = map[string]any{
			"id": gID, "caloriesKcal": gCal, "proteinG": gPro, "carbsG": gCarb, "fatG": gFat,
		}
	}

	mealSummaries := []map[string]any{}
	for mt, vals := range mealBreakdown {
		mealSummaries = append(mealSummaries, map[string]any{
			"mealType": mt,
			"calories": math.Round(vals["calories"]*10) / 10,
			"protein":  math.Round(vals["protein"]*10) / 10,
			"carbs":    math.Round(vals["carbs"]*10) / 10,
			"fat":      math.Round(vals["fat"]*10) / 10,
		})
	}

	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"date":          qDate,
		"totalCalories": math.Round(totCal*10) / 10,
		"totalProtein":  math.Round(totPro*10) / 10,
		"totalCarbs":    math.Round(totCarb*10) / 10,
		"totalFat":      math.Round(totFat*10) / 10,
		"goal":          goalMap,
		"meals":         mealSummaries,
	})
}

func (h *NutritionHandler) GetCurrentGoal(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var id uuid.UUID
	var cal, pro, carb, fat float64
	var effFrom string
	err := h.Store.PG.QueryRow(r.Context(),
		`SELECT id, COALESCE(calories_kcal, target_calories, 2000),
		        COALESCE(protein_g, target_protein_g, 150),
		        COALESCE(carbs_g, target_carbs_g, 200),
		        COALESCE(fat_g, target_fat_g, 65),
		        effective_from::text
		 FROM nutrition_goals WHERE user_id=$1
		 ORDER BY effective_from DESC, created_at DESC LIMIT 1`,
		uid,
	).Scan(&id, &cal, &pro, &carb, &fat, &effFrom)
	if err != nil {
		middleware.WriteJSON(w, http.StatusOK, nil)
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id": id, "caloriesKcal": cal, "proteinG": pro, "carbsG": carb, "fatG": fat, "effectiveFrom": effFrom,
	})
}

func (h *NutritionHandler) SetGoal(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		CaloriesKcal float64 `json:"caloriesKcal"`
		ProteinG     float64 `json:"proteinG"`
		CarbsG       float64 `json:"carbsG"`
		FatG         float64 `json:"fatG"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid goal payload")
		return
	}
	id := uuid.New()
	today := time.Now().UTC().Format("2006-01-02")
	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO nutrition_goals (id, user_id, target_calories, target_protein_g, target_carbs_g, target_fat_g, calories_kcal, protein_g, carbs_g, fat_g, effective_from, is_active, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $3, $4, $5, $6, $7::date, true, NOW(), NOW())`,
		id, uid, int(math.Round(body.CaloriesKcal)), int(math.Round(body.ProteinG)), int(math.Round(body.CarbsG)), int(math.Round(body.FatG)), today,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to save nutrition goal")
		return
	}
	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id": id, "caloriesKcal": body.CaloriesKcal, "proteinG": body.ProteinG, "carbsG": body.CarbsG, "fatG": body.FatG, "effectiveFrom": today,
	})
}

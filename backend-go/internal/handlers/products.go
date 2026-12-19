package handlers

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/physiqo/backend-go/internal/db"
	"github.com/physiqo/backend-go/internal/middleware"
)

type ProductHandler struct {
	Store *db.Store
}

func (h *ProductHandler) ListProducts(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("query"))
	category := strings.TrimSpace(q.Get("category"))
	brand := strings.TrimSpace(q.Get("brand"))
	isVer := strings.TrimSpace(q.Get("isVerified"))

	var sPtr, cPtr, bPtr *string
	if search != "" {
		p := "%" + strings.ToLower(search) + "%"
		sPtr = &p
	}
	if category != "" {
		v := strings.ToUpper(category)
		cPtr = &v
	}
	if brand != "" {
		v := "%" + strings.ToLower(brand) + "%"
		bPtr = &v
	}
	var verPtr *bool
	if isVer != "" {
		b := strings.EqualFold(isVer, "true")
		verPtr = &b
	}

	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT p.id, p.name, p.brand, p.category, p.description, p.is_verified, p.image_url,
		        pn.serving_size, pn.calories, pn.protein_g, pn.carbs_g, pn.fat_g,
		        (SELECT MIN(pp.price) FROM product_prices pp WHERE pp.product_id=p.id AND COALESCE(pp.is_available, true)=true)
		 FROM products p
		 LEFT JOIN product_nutrition pn ON pn.product_id = p.id
		 WHERE ($1::text IS NULL OR LOWER(p.name) LIKE $1 OR LOWER(COALESCE(p.brand, '')) LIKE $1)
		   AND ($2::text IS NULL OR UPPER(COALESCE(p.category, '')) = $2)
		   AND ($3::text IS NULL OR LOWER(COALESCE(p.brand, '')) LIKE $3)
		   AND ($4::boolean IS NULL OR p.is_verified = $4)
		 ORDER BY p.name ASC
		 LIMIT 200`,
		sPtr, cPtr, bPtr, verPtr,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch products")
		return
	}
	defer rows.Close()

	list := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var name string
		var br, cat, desc, img *string
		var verified bool
		var sSize, cal, pro, carb, fat, lowPrice *float64
		if err := rows.Scan(&id, &name, &br, &cat, &desc, &verified, &img, &sSize, &cal, &pro, &carb, &fat, &lowPrice); err == nil {
			list = append(list, map[string]any{
				"id": id, "name": name, "brand": br, "category": cat, "description": desc,
				"isVerified": verified, "imageUrl": img, "servingSize": sSize,
				"caloriesPerServing": cal, "proteinPerServing": pro, "carbsPerServing": carb,
				"fatPerServing": fat, "currentLowestPrice": lowPrice,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, list)
}

func (h *ProductHandler) GetProduct(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid product id")
		return
	}
	var name string
	var br, cat, desc, img *string
	var verified bool
	var sSize, cal, pro, carb, fat, lowPrice *float64
	err = h.Store.PG.QueryRow(r.Context(),
		`SELECT p.name, p.brand, p.category, p.description, p.is_verified, p.image_url,
		        pn.serving_size, pn.calories, pn.protein_g, pn.carbs_g, pn.fat_g,
		        (SELECT MIN(pp.price) FROM product_prices pp WHERE pp.product_id=p.id AND COALESCE(pp.is_available, true)=true)
		 FROM products p LEFT JOIN product_nutrition pn ON pn.product_id = p.id
		 WHERE p.id=$1`,
		id,
	).Scan(&name, &br, &cat, &desc, &verified, &img, &sSize, &cal, &pro, &carb, &fat, &lowPrice)
	if err != nil {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Product not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{
		"id": id, "name": name, "brand": br, "category": cat, "description": desc,
		"isVerified": verified, "imageUrl": img, "servingSize": sSize,
		"caloriesPerServing": cal, "proteinPerServing": pro, "carbsPerServing": carb,
		"fatPerServing": fat, "currentLowestPrice": lowPrice,
	})
}

func (h *ProductHandler) CreateProduct(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name        string  `json:"name"`
		Brand       *string `json:"brand"`
		Category    *string `json:"category"`
		Description *string `json:"description"`
		ImageUrl    *string `json:"imageUrl"`
		Barcode     *string `json:"barcode"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Product name is required")
		return
	}
	id := uuid.New()
	_, err := h.Store.PG.Exec(r.Context(),
		`INSERT INTO products (id, name, brand, category, description, image_url, barcode, is_verified, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, false, NOW(), NOW())`,
		id, strings.TrimSpace(body.Name), body.Brand, body.Category, body.Description, body.ImageUrl, body.Barcode,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to create product")
		return
	}
	r.SetPathValue("id", id.String())
	h.GetProduct(w, r)
}

func (h *ProductHandler) UpdateProduct(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid product id")
		return
	}
	var body struct {
		Name        *string `json:"name"`
		Brand       *string `json:"brand"`
		Category    *string `json:"category"`
		Description *string `json:"description"`
		ImageUrl    *string `json:"imageUrl"`
		Barcode     *string `json:"barcode"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid payload")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE products SET name=COALESCE($1, name), brand=COALESCE($2, brand), category=COALESCE($3, category),
		 description=COALESCE($4, description), image_url=COALESCE($5, image_url), barcode=COALESCE($6, barcode), updated_at=NOW()
		 WHERE id=$7`,
		body.Name, body.Brand, body.Category, body.Description, body.ImageUrl, body.Barcode, id,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Product not found")
		return
	}
	r.SetPathValue("id", id.String())
	h.GetProduct(w, r)
}

func (h *ProductHandler) AddPrice(w http.ResponseWriter, r *http.Request) {
	prodID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid product id")
		return
	}
	var body struct {
		StoreName   string  `json:"storeName"`
		Price       float64 `json:"price"`
		Currency    *string `json:"currency"`
		Url         *string `json:"url"`
		IsAvailable *bool   `json:"isAvailable"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.StoreName) == "" || body.Price <= 0 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "storeName and positive price are required")
		return
	}
	curr := "INR"
	if body.Currency != nil && strings.TrimSpace(*body.Currency) != "" {
		curr = strings.TrimSpace(*body.Currency)
	}
	avail := true
	if body.IsAvailable != nil {
		avail = *body.IsAvailable
	}
	id := uuid.New()
	_, err = h.Store.PG.Exec(r.Context(),
		`INSERT INTO product_prices (id, product_id, store_name, price, currency, url, is_available, last_checked_at, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW(), NOW())`,
		id, prodID, strings.TrimSpace(body.StoreName), body.Price, curr, body.Url, avail,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to add product price")
		return
	}
	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id": id, "storeName": body.StoreName, "price": body.Price, "currency": curr, "url": body.Url, "isAvailable": avail,
	})
}

func (h *ProductHandler) GetPrices(w http.ResponseWriter, r *http.Request) {
	prodID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid product id")
		return
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT id, store_name, price, currency, url, COALESCE(is_available, true), last_checked_at
		 FROM product_prices WHERE product_id=$1 ORDER BY last_checked_at DESC`,
		prodID,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch price history")
		return
	}
	defer rows.Close()
	list := []map[string]any{}
	for rows.Next() {
		var id uuid.UUID
		var store, curr string
		var price float64
		var url *string
		var avail bool
		var checked time.Time
		if rows.Scan(&id, &store, &price, &curr, &url, &avail, &checked) == nil {
			list = append(list, map[string]any{
				"id": id, "storeName": store, "price": price, "currency": curr, "url": url, "isAvailable": avail, "lastCheckedAt": checked,
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, list)
}

func (h *ProductHandler) VerifyProduct(w http.ResponseWriter, r *http.Request) {
	uid, _ := middleware.UserIDFromContext(r.Context())
	prodID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid product id")
		return
	}
	var body struct {
		Status  string  `json:"status"`
		Remarks *string `json:"remarks"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	status := strings.ToUpper(strings.TrimSpace(body.Status))
	if status == "" {
		status = "VERIFIED"
	}
	isVer := status == "VERIFIED"
	id := uuid.New()
	_, _ = h.Store.PG.Exec(r.Context(),
		`INSERT INTO product_verifications (id, product_id, verified_by, is_verified, status, remarks, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())`,
		id, prodID, uid, isVer, status, body.Remarks,
	)
	_, _ = h.Store.PG.Exec(r.Context(), `UPDATE products SET is_verified=$1, updated_at=NOW() WHERE id=$2`, isVer, prodID)
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"id": id, "status": status, "remarks": body.Remarks})
}

func (h *ProductHandler) CompareProducts(w http.ResponseWriter, r *http.Request) {
	idsRaw := strings.TrimSpace(r.URL.Query().Get("ids"))
	if idsRaw == "" {
		middleware.WriteJSON(w, http.StatusOK, []any{})
		return
	}
	var uuids []uuid.UUID
	for _, s := range strings.Split(idsRaw, ",") {
		if id, err := uuid.Parse(strings.TrimSpace(s)); err == nil {
			uuids = append(uuids, id)
		}
	}
	out := []map[string]any{}
	for _, id := range uuids {
		var name string
		var br, cat, desc, img *string
		var verified bool
		var sSize, cal, pro, carb, fat *float64
		err := h.Store.PG.QueryRow(r.Context(),
			`SELECT p.name, p.brand, p.category, p.description, p.is_verified, p.image_url,
			        pn.serving_size, pn.calories, pn.protein_g, pn.carbs_g, pn.fat_g
			 FROM products p LEFT JOIN product_nutrition pn ON pn.product_id=p.id WHERE p.id=$1`,
			id,
		).Scan(&name, &br, &cat, &desc, &verified, &img, &sSize, &cal, &pro, &carb, &fat)
		if err != nil {
			continue
		}
		pRows, _ := h.Store.PG.Query(r.Context(),
			`SELECT id, store_name, price, currency, COALESCE(is_available, true) FROM product_prices WHERE product_id=$1`,
			id,
		)
		prices := []map[string]any{}
		if pRows != nil {
			for pRows.Next() {
				var pid uuid.UUID
				var st, cur string
				var pr float64
				var av bool
				if pRows.Scan(&pid, &st, &pr, &cur, &av) == nil {
					prices = append(prices, map[string]any{"id": pid, "storeName": st, "price": pr, "currency": cur, "isAvailable": av})
				}
			}
			pRows.Close()
		}
		out = append(out, map[string]any{
			"product": map[string]any{
				"id": id, "name": name, "brand": br, "category": cat, "description": desc, "isVerified": verified, "imageUrl": img,
			},
			"nutrition": map[string]any{
				"servingSize": sSize, "calories": cal, "protein": pro, "carbs": carb, "fat": fat,
			},
			"prices": prices,
		})
	}
	middleware.WriteJSON(w, http.StatusOK, out)
}

func (h *ProductHandler) ListAlerts(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	rows, err := h.Store.PG.Query(r.Context(),
		`SELECT pa.id, pa.product_id, pa.target_price, pa.is_active, p.name, p.brand, p.category
		 FROM price_alerts pa JOIN products p ON p.id=pa.product_id
		 WHERE pa.user_id=$1 ORDER BY pa.created_at DESC`,
		uid,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch price alerts")
		return
	}
	defer rows.Close()
	list := []map[string]any{}
	for rows.Next() {
		var id, pid uuid.UUID
		var tp float64
		var act bool
		var pName string
		var pBrand, pCat *string
		if rows.Scan(&id, &pid, &tp, &act, &pName, &pBrand, &pCat) == nil {
			list = append(list, map[string]any{
				"id": id, "productId": pid, "targetPrice": tp, "isActive": act,
				"product": map[string]any{"id": pid, "name": pName, "brand": pBrand, "category": pCat},
			})
		}
	}
	middleware.WriteJSON(w, http.StatusOK, list)
}

func (h *ProductHandler) CreateAlert(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	var body struct {
		ProductID   string  `json:"productId"`
		TargetPrice float64 `json:"targetPrice"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.TargetPrice <= 0 {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "productId and positive targetPrice are required")
		return
	}
	pid, err := uuid.Parse(body.ProductID)
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid productId")
		return
	}
	id := uuid.New()
	_, err = h.Store.PG.Exec(r.Context(),
		`INSERT INTO price_alerts (id, user_id, product_id, target_price, is_active, created_at, updated_at)
		 VALUES ($1, $2, $3, $4, true, NOW(), NOW())`,
		id, uid, pid, body.TargetPrice,
	)
	if err != nil {
		middleware.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to create price alert")
		return
	}
	middleware.WriteJSON(w, http.StatusCreated, map[string]any{
		"id": id, "productId": pid, "targetPrice": body.TargetPrice, "isActive": true,
	})
}

func (h *ProductHandler) UpdateAlert(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid alert id")
		return
	}
	var body struct {
		TargetPrice *float64 `json:"targetPrice"`
		IsActive    *bool    `json:"isActive"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	tag, err := h.Store.PG.Exec(r.Context(),
		`UPDATE price_alerts SET target_price=COALESCE($1, target_price), is_active=COALESCE($2, is_active), updated_at=NOW()
		 WHERE id=$3 AND user_id=$4`,
		body.TargetPrice, body.IsActive, id, uid,
	)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Price alert not found")
		return
	}
	middleware.WriteJSON(w, http.StatusOK, map[string]any{"id": id, "targetPrice": body.TargetPrice, "isActive": body.IsActive})
}

func (h *ProductHandler) DeleteAlert(w http.ResponseWriter, r *http.Request) {
	uid, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		middleware.WriteError(w, http.StatusUnauthorized, "UNAUTHORIZED", "Missing user context")
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		middleware.WriteError(w, http.StatusBadRequest, "VALIDATION_ERROR", "Invalid alert id")
		return
	}
	tag, err := h.Store.PG.Exec(r.Context(), `DELETE FROM price_alerts WHERE id=$1 AND user_id=$2`, id, uid)
	if err != nil || tag.RowsAffected() == 0 {
		middleware.WriteError(w, http.StatusNotFound, "NOT_FOUND", "Price alert not found")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

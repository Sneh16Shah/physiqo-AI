-- V21: Align nutrition, notifications, products, and exercises schemas with JPA entities.

-- ── 1. meals ──────────────────────────────────────────────────────────────────
ALTER TABLE meals ADD COLUMN IF NOT EXISTS meal_time TIME;
ALTER TABLE meals ADD COLUMN IF NOT EXISTS notes     TEXT;

-- ── 2. nutrition_goals ────────────────────────────────────────────────────────
ALTER TABLE nutrition_goals ADD COLUMN IF NOT EXISTS calories_kcal  DECIMAL(8,2);
ALTER TABLE nutrition_goals ADD COLUMN IF NOT EXISTS protein_g      DECIMAL(8,2);
ALTER TABLE nutrition_goals ADD COLUMN IF NOT EXISTS carbs_g        DECIMAL(8,2);
ALTER TABLE nutrition_goals ADD COLUMN IF NOT EXISTS fat_g          DECIMAL(8,2);
ALTER TABLE nutrition_goals ADD COLUMN IF NOT EXISTS effective_from DATE;
ALTER TABLE nutrition_goals ADD COLUMN IF NOT EXISTS effective_to   DATE;

UPDATE nutrition_goals SET calories_kcal = target_calories WHERE calories_kcal IS NULL AND target_calories IS NOT NULL;
UPDATE nutrition_goals SET protein_g     = target_protein_g WHERE protein_g IS NULL AND target_protein_g IS NOT NULL;
UPDATE nutrition_goals SET carbs_g       = target_carbs_g   WHERE carbs_g IS NULL AND target_carbs_g IS NOT NULL;
UPDATE nutrition_goals SET fat_g         = target_fat_g     WHERE fat_g IS NULL AND target_fat_g IS NOT NULL;
UPDATE nutrition_goals SET effective_from = COALESCE(created_at::date, CURRENT_DATE) WHERE effective_from IS NULL;
ALTER TABLE nutrition_goals ALTER COLUMN effective_from SET NOT NULL;

-- ── 3. notifications ──────────────────────────────────────────────────────────
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS action_url VARCHAR(500);

-- ── 4. products, product_prices, product_verifications ────────────────────────
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url   VARCHAR(1000);
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE product_prices ADD COLUMN IF NOT EXISTS is_available BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE product_prices ALTER COLUMN last_checked_at SET DEFAULT NOW();

ALTER TABLE product_verifications ADD COLUMN IF NOT EXISTS status  VARCHAR(50);
ALTER TABLE product_verifications ADD COLUMN IF NOT EXISTS remarks TEXT;

-- ── 5. exercises: allow per-user custom names while keeping system names unique
ALTER TABLE exercises DROP CONSTRAINT IF EXISTS exercises_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_exercises_system_name
    ON exercises (LOWER(name)) WHERE is_custom = FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS uq_exercises_user_custom_name
    ON exercises (created_by, LOWER(name)) WHERE is_custom = TRUE AND created_by IS NOT NULL;

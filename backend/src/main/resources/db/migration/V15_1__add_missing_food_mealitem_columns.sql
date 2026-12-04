-- V15.1: Add columns required by the Food and MealItem JPA entities before V16 seeds them.
--
-- Root cause: V6 created foods/meal_items with legacy column names.
-- The JPA entities were updated to use new column names, and V16 seeds data using those
-- new columns, but V17 (which should have added them) runs AFTER V16 — causing V16 to fail.
-- This migration bridges the gap so V16 can safely insert seed data.

-- ── foods: new columns used by Food entity and V16 seed ───────────────────────
ALTER TABLE foods ADD COLUMN IF NOT EXISTS serving_size_g  DECIMAL(8,2);
ALTER TABLE foods ADD COLUMN IF NOT EXISTS serving_label   VARCHAR(100);
ALTER TABLE foods ADD COLUMN IF NOT EXISTS calories_kcal   DECIMAL(8,2);
ALTER TABLE foods ADD COLUMN IF NOT EXISTS is_custom       BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE foods ADD COLUMN IF NOT EXISTS verified        BOOLEAN NOT NULL DEFAULT FALSE;

-- ── meal_items: new column used by MealItem entity and V17 backfill ───────────
ALTER TABLE meal_items ADD COLUMN IF NOT EXISTS quantity DECIMAL(6,2);

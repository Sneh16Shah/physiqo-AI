-- Fix uploaded_files schema: align table columns with the UploadedFile JPA entity.
--
-- V2 originally created: file_name (NOT NULL), s3_key (NOT NULL), file_size, uploaded_by
-- JPA entity now maps to: original_filename, object_key, size_bytes, user_id, category
--
-- Strategy:
--   1. Add the entity columns if they do not already exist (safe on fresh DB and legacy DB)
--   2. Backfill the new columns from the old columns for any pre-existing rows
--   3. Drop NOT NULL from the now-unmapped legacy columns so JPA inserts don't violate them

-- ── 1. Add new columns ────────────────────────────────────────────────────────
ALTER TABLE uploaded_files ADD COLUMN IF NOT EXISTS user_id            UUID REFERENCES users(id);
ALTER TABLE uploaded_files ADD COLUMN IF NOT EXISTS object_key         VARCHAR(500);
ALTER TABLE uploaded_files ADD COLUMN IF NOT EXISTS original_filename  VARCHAR(255);
ALTER TABLE uploaded_files ADD COLUMN IF NOT EXISTS size_bytes         BIGINT;
ALTER TABLE uploaded_files ADD COLUMN IF NOT EXISTS category           VARCHAR(100);

-- ── 2. Backfill new columns from legacy columns (no-op on empty table) ────────
UPDATE uploaded_files
SET original_filename = file_name
WHERE original_filename IS NULL AND file_name IS NOT NULL;

UPDATE uploaded_files
SET object_key = s3_key
WHERE object_key IS NULL AND s3_key IS NOT NULL;

UPDATE uploaded_files
SET size_bytes = file_size
WHERE size_bytes IS NULL AND file_size IS NOT NULL;

UPDATE uploaded_files
SET user_id = uploaded_by
WHERE user_id IS NULL AND uploaded_by IS NOT NULL;

-- ── 3. Relax NOT NULL on legacy columns (no longer written by JPA) ────────────
ALTER TABLE uploaded_files ALTER COLUMN file_name DROP NOT NULL;
ALTER TABLE uploaded_files ALTER COLUMN s3_key    DROP NOT NULL;

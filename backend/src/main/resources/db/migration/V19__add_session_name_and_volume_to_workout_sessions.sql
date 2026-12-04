-- V19: Add session_name and total_volume_kg to workout_sessions
-- so custom session titles and logged volume persist across reloads and edits.
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS session_name VARCHAR(255);
ALTER TABLE workout_sessions ADD COLUMN IF NOT EXISTS total_volume_kg DECIMAL(10, 2);

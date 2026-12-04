-- V20: Persist target_frequency_days on workout_plans
ALTER TABLE workout_plans ADD COLUMN IF NOT EXISTS target_frequency_days INT DEFAULT 4;

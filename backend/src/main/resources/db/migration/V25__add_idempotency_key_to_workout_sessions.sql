-- V25: Add idempotency_key to workout_sessions to support safe retryable
-- transactional workout session creation.
ALTER TABLE workout_sessions
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS uq_workout_sessions_user_idempotency_key
    ON workout_sessions (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

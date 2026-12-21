-- V26: Move structured cardio measurements out of free-text notes into dedicated
-- columns on exercise_sets, backfill existing records, clean metric tokens out
-- of notes while preserving user-written text, and add indexes for cursor
-- pagination and batched set loading.

-- 1. Dedicated structured cardio columns (duration_seconds already exists)
ALTER TABLE exercise_sets
    ADD COLUMN IF NOT EXISTS distance_meters NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS speed_kph NUMERIC(6, 2),
    ADD COLUMN IF NOT EXISTS incline_percent NUMERIC(5, 2);

-- 2. Backfill existing records from legacy notes strings
UPDATE exercise_sets
SET distance_meters = ROUND((substring(notes FROM '(?i)Distance:\s*([0-9]+(?:\.[0-9]+)?)\s*km'))::NUMERIC * 1000, 2)
WHERE distance_meters IS NULL
  AND notes ~* 'Distance:\s*[0-9]+(?:\.[0-9]+)?\s*km';

UPDATE exercise_sets
SET speed_kph = (substring(notes FROM '(?i)Speed:\s*([0-9]+(?:\.[0-9]+)?)\s*km/h'))::NUMERIC
WHERE speed_kph IS NULL
  AND notes ~* 'Speed:\s*[0-9]+(?:\.[0-9]+)?\s*km/h';

UPDATE exercise_sets
SET incline_percent = (substring(notes FROM '(?i)Incline:\s*([0-9]+(?:\.[0-9]+)?)\s*%'))::NUMERIC
WHERE incline_percent IS NULL
  AND notes ~* 'Incline:\s*[0-9]+(?:\.[0-9]+)?\s*%';

UPDATE exercise_sets
SET duration_seconds = ROUND((substring(notes FROM '(?i)Time:\s*([0-9]+(?:\.[0-9]+)?)\s*min'))::NUMERIC * 60)::INT
WHERE duration_seconds IS NULL
  AND notes ~* 'Time:\s*[0-9]+(?:\.[0-9]+)?\s*min';

-- 3. Strip only the backfilled structured metric tokens from notes, keeping any
--    user-written notes intact (sets notes to NULL if nothing else remains).
UPDATE exercise_sets
SET notes = NULLIF(
    TRIM(
        BOTH ' |,' FROM regexp_replace(
            regexp_replace(
                regexp_replace(
                    regexp_replace(
                        regexp_replace(notes, '(?i)Distance:\s*[0-9]+(?:\.[0-9]+)?\s*km', '', 'g'),
                        '(?i)Speed:\s*[0-9]+(?:\.[0-9]+)?\s*km/h', '', 'g'
                    ),
                    '(?i)Incline:\s*[0-9]+(?:\.[0-9]+)?\s*%', '', 'g'
                ),
                '(?i)Time:\s*[0-9]+(?:\.[0-9]+)?\s*min', '', 'g'
            ),
            '(\s*[|,]\s*){2,}', ' | ', 'g'
        )
    ),
    ''
)
WHERE notes IS NOT NULL
  AND (
      notes ~* 'Distance:\s*[0-9]+(?:\.[0-9]+)?\s*km'
      OR notes ~* 'Speed:\s*[0-9]+(?:\.[0-9]+)?\s*km/h'
      OR notes ~* 'Incline:\s*[0-9]+(?:\.[0-9]+)?\s*%'
      OR notes ~* 'Time:\s*[0-9]+(?:\.[0-9]+)?\s*min'
  );

-- 4. Indexes for cursor pagination and batched IN / ANY(...) set lookups
CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_started_id
    ON workout_sessions (user_id, started_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_exercise_sets_session_id
    ON exercise_sets (session_id);

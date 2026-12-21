-- V27: Add OCR telemetry columns and preserve original AI-extracted values
-- so human correction frequency, latency, estimated cost, and confidence
-- calibration can be measured accurately without extra runtime overhead.

ALTER TABLE body_composition_reports
    ADD COLUMN IF NOT EXISTS extraction_latency_ms INTEGER,
    ADD COLUMN IF NOT EXISTS estimated_cost_usd NUMERIC(10, 6),
    ADD COLUMN IF NOT EXISTS ai_provider VARCHAR(50),
    ADD COLUMN IF NOT EXISTS ai_model VARCHAR(100),
    ADD COLUMN IF NOT EXISTS orientation_attempts INTEGER,
    ADD COLUMN IF NOT EXISTS prompt_tokens INTEGER,
    ADD COLUMN IF NOT EXISTS completion_tokens INTEGER;

ALTER TABLE body_composition_measurements
    ADD COLUMN IF NOT EXISTS original_ai_value DECIMAL(10, 2);

-- Backfill original_ai_value on existing unreviewed OCR reports where possible
-- so confirming an older pending report still diffs accurately against AI output.
UPDATE body_composition_measurements m
SET original_ai_value = m.metric_value
FROM body_composition_reports r
WHERE m.report_id = r.id
  AND r.source = 'OCR'
  AND r.user_reviewed = FALSE
  AND m.original_ai_value IS NULL;

CREATE INDEX IF NOT EXISTS idx_body_comp_reports_source_reviewed
    ON body_composition_reports (user_id, source, user_reviewed, created_at DESC);

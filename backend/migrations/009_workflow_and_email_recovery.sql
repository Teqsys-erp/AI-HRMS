ALTER TABLE ai_recruitment_email_deliveries
    ADD COLUMN IF NOT EXISTS provider_response TEXT;

CREATE TABLE IF NOT EXISTS ai_recruitment_email_attempts (
    id UUID PRIMARY KEY,
    delivery_id UUID NOT NULL
        REFERENCES ai_recruitment_email_deliveries(id) ON DELETE CASCADE,
    attempt_number SMALLINT NOT NULL CHECK (attempt_number > 0),
    status TEXT NOT NULL CHECK (status IN ('sending', 'accepted', 'failed')),
    provider_reference TEXT,
    provider_status TEXT CHECK (
        provider_status IS NULL
        OR provider_status IN ('accepted', 'delivered', 'failed')
    ),
    provider_response TEXT,
    error_code TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    UNIQUE (delivery_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS ai_recruitment_email_attempts_delivery_idx
    ON ai_recruitment_email_attempts (delivery_id, attempt_number);

UPDATE ai_recruitment_workflows
SET status = 'failed',
    screening_status = CASE
        WHEN resume_score IS NULL THEN 'needs_hr_review'
        ELSE screening_status
    END,
    recruitment_stage = CASE
        WHEN resume_score IS NULL THEN 'HR Review'
        ELSE recruitment_stage
    END,
    error_code = COALESCE(error_code, 'workflow_retry_limit_exhausted'),
    screening_reasons = CASE
        WHEN resume_score IS NULL AND screening_reasons = '[]'::jsonb
            THEN jsonb_build_array(
                'Automated screening retries were exhausted; HR review is required.'
            )
        ELSE screening_reasons
    END,
    updated_at = now()
WHERE status = 'processing'
  AND retry_count >= 3
  AND updated_at < now() - interval '6 minutes';

UPDATE ai_recruitment_workflows
SET screening_status = 'needs_hr_review',
    recruitment_stage = CASE
        WHEN resume_score IS NULL THEN 'HR Review'
        ELSE recruitment_stage
    END,
    error_code = COALESCE(error_code, 'workflow_failed'),
    screening_reasons = CASE
        WHEN resume_score IS NULL AND screening_reasons = '[]'::jsonb
            THEN jsonb_build_array(
                'Automated screening failed; HR review is required.'
            )
        ELSE screening_reasons
    END,
    updated_at = now()
WHERE status = 'failed'
  AND screening_status IS NULL;

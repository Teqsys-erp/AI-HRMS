ALTER TABLE ai_recruitment_email_deliveries
    ADD COLUMN IF NOT EXISTS retry_count SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE ai_recruitment_email_deliveries
    DROP CONSTRAINT IF EXISTS ai_recruitment_email_deliveries_retry_count_check;
ALTER TABLE ai_recruitment_email_deliveries
    ADD CONSTRAINT ai_recruitment_email_deliveries_retry_count_check
        CHECK (retry_count BETWEEN 0 AND 2);

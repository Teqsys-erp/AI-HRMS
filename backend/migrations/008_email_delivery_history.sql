ALTER TABLE ai_recruitment_email_deliveries
    ADD COLUMN IF NOT EXISTS recipient_email TEXT;

ALTER TABLE ai_recruitment_email_deliveries
    ADD COLUMN IF NOT EXISTS subject TEXT;

ALTER TABLE ai_recruitment_email_deliveries
    ADD COLUMN IF NOT EXISTS provider_status TEXT;

ALTER TABLE ai_recruitment_email_deliveries
    DROP CONSTRAINT IF EXISTS ai_recruitment_email_deliveries_provider_status_check;

ALTER TABLE ai_recruitment_email_deliveries
    ADD CONSTRAINT ai_recruitment_email_deliveries_provider_status_check
        CHECK (
            provider_status IS NULL
            OR provider_status IN ('accepted', 'delivered', 'failed')
        );

UPDATE ai_recruitment_email_deliveries
SET provider_status = 'accepted'
WHERE status = 'sent' AND provider_status IS NULL;

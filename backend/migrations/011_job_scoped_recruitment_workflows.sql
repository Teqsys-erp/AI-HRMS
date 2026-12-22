ALTER TABLE ai_recruitment_workflows
    ADD COLUMN IF NOT EXISTS resume_file_url TEXT,
    ADD COLUMN IF NOT EXISTS last_error_detail TEXT,
    ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE ai_recruitment_workflows
    DROP CONSTRAINT IF EXISTS ai_recruitment_workflows_application_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS ai_recruitment_workflows_application_job_key
    ON ai_recruitment_workflows (application_id, job_id);

CREATE INDEX IF NOT EXISTS ai_recruitment_workflows_retry_idx
    ON ai_recruitment_workflows (status, next_attempt_at, created_at);

UPDATE ai_recruitment_email_deliveries AS delivery
SET workflow_id = workflow.id
FROM ai_recruitment_workflows AS workflow
WHERE delivery.workflow_id IS NULL
  AND delivery.application_id = workflow.application_id;

ALTER TABLE ai_recruitment_email_deliveries
    DROP CONSTRAINT IF EXISTS
        ai_recruitment_email_deliveries_application_id_email_type_key;

CREATE UNIQUE INDEX IF NOT EXISTS ai_recruitment_email_workflow_type_key
    ON ai_recruitment_email_deliveries (workflow_id, email_type)
    WHERE workflow_id IS NOT NULL;

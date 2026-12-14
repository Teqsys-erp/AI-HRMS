ALTER TABLE ai_recruitment_workflows
    ADD COLUMN IF NOT EXISTS screening_status TEXT;

ALTER TABLE ai_recruitment_workflows
    ADD COLUMN IF NOT EXISTS screening_completed_at TIMESTAMPTZ;

ALTER TABLE ai_recruitment_workflows
    DROP CONSTRAINT IF EXISTS ai_recruitment_workflows_screening_status_check;

ALTER TABLE ai_recruitment_workflows
    ADD CONSTRAINT ai_recruitment_workflows_screening_status_check
        CHECK (
            screening_status IS NULL
            OR screening_status IN (
                'pending',
                'shortlisted',
                'rejected',
                'needs_hr_review',
                'failed'
            )
        );

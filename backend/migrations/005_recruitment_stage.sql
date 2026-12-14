ALTER TABLE ai_recruitment_workflows
    ADD COLUMN IF NOT EXISTS recruitment_stage TEXT NOT NULL DEFAULT 'Applied'
        CHECK (
            recruitment_stage IN (
                'Applied', 'Shortlisted', 'Interviewed', 'Offer', 'Rejected'
            )
        );

ALTER TABLE ai_recruitment_workflows
    DROP CONSTRAINT IF EXISTS ai_recruitment_workflows_recruitment_stage_check;
ALTER TABLE ai_recruitment_workflows
    ADD CONSTRAINT ai_recruitment_workflows_recruitment_stage_check
        CHECK (
            recruitment_stage IN (
                'Applied', 'Shortlisted', 'Interviewed', 'Offer', 'Rejected'
            )
        );

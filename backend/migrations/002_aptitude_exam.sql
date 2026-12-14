ALTER TABLE ai_job_criteria
    ADD COLUMN IF NOT EXISTS aptitude_passing_percentage SMALLINT
        NOT NULL DEFAULT 60
        CHECK (aptitude_passing_percentage BETWEEN 0 AND 100);

ALTER TABLE ai_recruitment_workflows
    DROP CONSTRAINT IF EXISTS ai_recruitment_workflows_status_check;
ALTER TABLE ai_recruitment_workflows
    ADD CONSTRAINT ai_recruitment_workflows_status_check
        CHECK (status IN (
            'pending', 'processing', 'needs_hr_review', 'failed',
            'aptitude_pending_invitation', 'aptitude_invited',
            'aptitude_in_progress', 'aptitude_passed', 'aptitude_failed',
            'invited', 'in_progress', 'completed'
        ));

CREATE TABLE IF NOT EXISTS ai_aptitude_sessions (
    id UUID PRIMARY KEY,
    workflow_id UUID NOT NULL UNIQUE
        REFERENCES ai_recruitment_workflows(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (
        status IN (
            'pending_invitation', 'invited', 'in_progress',
            'completed', 'expired', 'failed'
        )
    ),
    questions JSONB NOT NULL,
    duration_seconds INTEGER NOT NULL DEFAULT 1800
        CHECK (duration_seconds > 0),
    expires_at TIMESTAMPTZ NOT NULL,
    started_at TIMESTAMPTZ,
    submitted_at TIMESTAMPTZ,
    score SMALLINT CHECK (score BETWEEN 0 AND 15),
    percentage NUMERIC(5, 2) CHECK (percentage BETWEEN 0 AND 100),
    passed BOOLEAN,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_aptitude_sessions_status_idx
    ON ai_aptitude_sessions (status, expires_at);

CREATE TABLE IF NOT EXISTS ai_aptitude_answers (
    id UUID PRIMARY KEY,
    session_id UUID NOT NULL
        REFERENCES ai_aptitude_sessions(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    selected_option SMALLINT NOT NULL CHECK (selected_option BETWEEN 0 AND 3),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (session_id, question_id)
);

CREATE TABLE IF NOT EXISTS ai_recruitment_email_deliveries (
    id UUID PRIMARY KEY,
    application_id TEXT NOT NULL,
    workflow_id UUID
        REFERENCES ai_recruitment_workflows(id) ON DELETE SET NULL,
    email_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (
        status IN ('pending', 'sending', 'sent', 'failed')
    ),
    provider_reference TEXT,
    error_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ,
    UNIQUE (application_id, email_type)
);

CREATE TABLE IF NOT EXISTS ai_recruitment_decisions (
    workflow_id UUID PRIMARY KEY
        REFERENCES ai_recruitment_workflows(id) ON DELETE CASCADE,
    application_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('accepted', 'rejected')),
    decision_maker TEXT NOT NULL,
    remarks TEXT NOT NULL DEFAULT '',
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_recruitment_decisions_application_idx
    ON ai_recruitment_decisions (application_id, decided_at DESC);

CREATE TABLE IF NOT EXISTS ai_recruitment_audit (
    id UUID PRIMARY KEY,
    workflow_id UUID NOT NULL
        REFERENCES ai_recruitment_workflows(id) ON DELETE CASCADE,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_recruitment_audit_workflow_idx
    ON ai_recruitment_audit (workflow_id, created_at DESC);

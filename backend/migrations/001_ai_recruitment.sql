CREATE TABLE IF NOT EXISTS ai_job_criteria (
    job_id TEXT PRIMARY KEY,
    required_skills JSONB NOT NULL,
    minimum_experience_years NUMERIC(5, 2),
    required_education TEXT,
    resume_score_threshold SMALLINT NOT NULL
        CHECK (resume_score_threshold BETWEEN 0 AND 100),
    final_recommendation_thresholds JSONB NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_recruitment_workflows (
    id UUID PRIMARY KEY,
    application_id TEXT NOT NULL UNIQUE,
    job_id TEXT NOT NULL,
    job_snapshot JSONB NOT NULL,
    status TEXT NOT NULL CHECK (
        status IN (
            'pending', 'processing', 'needs_hr_review', 'invited',
            'in_progress', 'completed', 'failed'
        )
    ),
    resume_score SMALLINT CHECK (resume_score BETWEEN 0 AND 100),
    matched_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
    missing_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
    screening_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
    screening_evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
    final_score SMALLINT CHECK (final_score BETWEEN 0 AND 100),
    recommendation TEXT,
    evaluation JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_code TEXT,
    retry_count SMALLINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ai_recruitment_workflows_status_created_idx
    ON ai_recruitment_workflows (status, created_at);
CREATE INDEX IF NOT EXISTS ai_recruitment_workflows_job_idx
    ON ai_recruitment_workflows (job_id, status);

CREATE TABLE IF NOT EXISTS ai_interview_sessions (
    id UUID PRIMARY KEY,
    workflow_id UUID NOT NULL UNIQUE
        REFERENCES ai_recruitment_workflows(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK (
        status IN ('invited', 'in_progress', 'completed', 'failed', 'expired')
    ),
    questions JSONB NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    interview_score SMALLINT CHECK (interview_score BETWEEN 0 AND 100),
    evaluation JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_interview_answers (
    id UUID PRIMARY KEY,
    session_id UUID NOT NULL
        REFERENCES ai_interview_sessions(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    question TEXT NOT NULL,
    category TEXT NOT NULL,
    answer TEXT NOT NULL,
    score SMALLINT CHECK (score BETWEEN 0 AND 100),
    evaluation TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (session_id, question_id)
);

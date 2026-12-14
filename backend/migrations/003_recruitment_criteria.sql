ALTER TABLE ai_job_criteria
    ALTER COLUMN resume_score_threshold SET DEFAULT 85,
    ALTER COLUMN aptitude_passing_percentage SET DEFAULT 70,
    ADD COLUMN IF NOT EXISTS interview_passing_percentage SMALLINT
        NOT NULL DEFAULT 70
        CHECK (interview_passing_percentage BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS mcq_question_count SMALLINT
        NOT NULL DEFAULT 20
        CHECK (mcq_question_count BETWEEN 1 AND 50),
    ADD COLUMN IF NOT EXISTS coding_question_count SMALLINT
        NOT NULL DEFAULT 2
        CHECK (coding_question_count BETWEEN 1 AND 10),
    ADD COLUMN IF NOT EXISTS coding_language TEXT
        NOT NULL DEFAULT 'Python'
        CHECK (coding_language = 'Python'),
    ADD COLUMN IF NOT EXISTS enable_resume_based_interview BOOLEAN
        NOT NULL DEFAULT TRUE;

ALTER TABLE ai_aptitude_sessions
    ADD COLUMN IF NOT EXISTS coding_questions JSONB
        NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS total_score NUMERIC(5, 2)
        CHECK (total_score BETWEEN 0 AND 100),
    ADD COLUMN IF NOT EXISTS total_passed BOOLEAN;

ALTER TABLE ai_aptitude_sessions
    DROP CONSTRAINT IF EXISTS ai_aptitude_sessions_status_check;
ALTER TABLE ai_aptitude_sessions
    ADD CONSTRAINT ai_aptitude_sessions_status_check
        CHECK (status IN (
            'pending_invitation', 'invited', 'in_progress',
            'awaiting_code_scoring', 'completed', 'expired', 'failed'
        ));

ALTER TABLE ai_aptitude_sessions
    DROP CONSTRAINT IF EXISTS ai_aptitude_sessions_score_check;
ALTER TABLE ai_aptitude_sessions
    ADD CONSTRAINT ai_aptitude_sessions_score_check
        CHECK (score BETWEEN 0 AND 50);

ALTER TABLE ai_recruitment_workflows
    DROP CONSTRAINT IF EXISTS ai_recruitment_workflows_status_check;
ALTER TABLE ai_recruitment_workflows
    ADD CONSTRAINT ai_recruitment_workflows_status_check
        CHECK (status IN (
            'pending', 'processing', 'needs_hr_review', 'failed',
            'aptitude_pending_invitation', 'aptitude_invited',
            'aptitude_in_progress', 'aptitude_passed', 'aptitude_failed',
            'assessment_pending_scoring', 'assessment_failed',
            'invited', 'in_progress', 'completed'
        ));

CREATE TABLE IF NOT EXISTS ai_coding_submissions (
    id UUID PRIMARY KEY,
    session_id UUID NOT NULL
        REFERENCES ai_aptitude_sessions(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    language TEXT NOT NULL CHECK (language = 'Python'),
    source_code TEXT NOT NULL CHECK (length(source_code) BETWEEN 1 AND 100000),
    status TEXT NOT NULL DEFAULT 'pending_execution'
        CHECK (status IN ('pending_execution', 'scored', 'failed')),
    score SMALLINT CHECK (score BETWEEN 0 AND 100),
    evaluation JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (session_id, question_id)
);

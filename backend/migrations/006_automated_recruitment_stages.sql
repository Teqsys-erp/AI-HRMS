ALTER TABLE ai_recruitment_workflows
    DROP CONSTRAINT IF EXISTS ai_recruitment_workflows_recruitment_stage_check;

ALTER TABLE ai_recruitment_workflows
    ADD CONSTRAINT ai_recruitment_workflows_recruitment_stage_check
        CHECK (
            recruitment_stage IN (
                'Applied',
                'Resume Screening',
                'Shortlisted',
                'Shortlisted for Aptitude',
                'Not Qualified for Aptitude',
                'Aptitude In Progress',
                'Aptitude Passed',
                'Aptitude Failed',
                'Shortlisted for AI Interview',
                'AI Interview Completed',
                'HR Review',
                'Interviewed',
                'Offer',
                'Accepted',
                'Rejected'
            )
        );

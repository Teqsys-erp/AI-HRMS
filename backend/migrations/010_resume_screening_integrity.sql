UPDATE ai_recruitment_workflows
SET status = 'needs_hr_review',
    screening_status = 'needs_hr_review',
    recruitment_stage = 'HR Review',
    resume_score = NULL,
    screening_completed_at = NULL,
    error_code = 'screening_evidence_incomplete',
    screening_reasons = jsonb_build_array(
        'Resume screening produced no verifiable job-related skill evidence; HR review is required.'
    ),
    screening_evidence = jsonb_set(
        jsonb_set(
            jsonb_set(
                screening_evidence,
                '{eligible_for_assessment}',
                'false'::jsonb,
                true
            ),
            '{screening_status}',
            '"needs_hr_review"'::jsonb,
            true
        ),
        '{screening_recommendation}',
        '"needs_hr_review"'::jsonb,
        true
    ),
    updated_at = now()
WHERE screening_status = 'rejected'
  AND resume_score IS NOT NULL
  AND COALESCE(
        jsonb_array_length(screening_evidence->'verified_skills'),
        0
      ) = 0
  AND COALESCE(
        jsonb_array_length(screening_evidence->'projects'),
        0
      ) = 0
  AND COALESCE(
        jsonb_array_length(screening_evidence->'certifications'),
        0
      ) = 0;

UPDATE ai_recruitment_workflows
SET status = 'completed',
    recruitment_stage = 'Not Qualified for Aptitude',
    updated_at = now()
WHERE screening_status = 'rejected'
  AND resume_score IS NOT NULL;

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AIRecruitmentApiError,
  fetchAIInterviewOverview,
  fetchJobCriteria,
  saveJobCriteria,
  startAIInterview,
} from './aiRecruitment'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AI recruitment API', () => {
  it('loads job criteria through the HR-protected BFF route with credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          job_id: 'JOB-TEST',
          required_skills: ['Python'],
          minimum_experience_years: null,
          required_education: null,
          resume_score_threshold: 85,
          final_recommendation_thresholds: {
            strongly_recommended: 90,
            recommended: 75,
            further_assessment: 60,
          },
          enabled: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const criteria = await fetchJobCriteria('JOB-TEST')

    expect(fetchMock).toHaveBeenCalledWith(
      '/bff/api/portal/recruitment/job-openings/JOB-TEST/ai-criteria',
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    )
    expect(criteria).toMatchObject({
      job_id: 'JOB-TEST',
      required_skills: ['Python'],
      resume_score_threshold: 85,
      aptitude_passing_percentage: 70,
      interview_passing_percentage: 70,
      mcq_question_count: 20,
      coding_question_count: 2,
      coding_language: 'Python',
      enable_resume_based_interview: true,
      enabled: true,
    })
  })

  it('rejects invalid assessment configuration returned by the backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            job_id: 'JOB-TEST',
            required_skills: ['Python'],
            minimum_experience_years: null,
            required_education: null,
            resume_score_threshold: 85,
            mcq_question_count: 0,
            final_recommendation_thresholds: {
              strongly_recommended: 90,
              recommended: 75,
              further_assessment: 60,
            },
            enabled: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    await expect(fetchJobCriteria('JOB-TEST')).rejects.toThrow(
      'AI recruitment service returned invalid criteria.',
    )
  })

  it('surfaces the backend authorization response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'An authorized HR role is required.' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    await expect(fetchJobCriteria('JOB-TEST')).rejects.toMatchObject({
      name: AIRecruitmentApiError.name,
      status: 403,
      message: 'An authorized HR role is required.',
    })
  })

  it('saves the full per-job assessment configuration through the BFF', async () => {
    const config = {
      required_skills: ['Python'],
      minimum_experience_years: 2,
      required_education: 'Computer Science',
      resume_score_threshold: 85,
      aptitude_passing_percentage: 70,
      interview_passing_percentage: 70,
      mcq_question_count: 20,
      coding_question_count: 2,
      coding_language: 'Python' as const,
      enable_resume_based_interview: true,
      final_recommendation_thresholds: {
        strongly_recommended: 90,
        recommended: 75,
        further_assessment: 60,
      },
    }
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          job_id: 'JOB-DRAFT-1',
          ...config,
          enabled: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await saveJobCriteria('JOB-DRAFT-1', config)

    expect(fetchMock).toHaveBeenCalledWith(
      '/bff/api/portal/recruitment/job-openings/JOB-DRAFT-1/ai-criteria',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify(config),
        credentials: 'include',
      }),
    )
  })

  it('loads real interview counts and eligible candidates from the backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            counts: {
              eligible_candidates: 0,
              pending_interviews: 0,
              completed_interviews: 0,
              passed_interviews: 0,
              failed_interviews: 0,
            },
            eligible_candidates: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    await expect(fetchAIInterviewOverview()).resolves.toEqual({
      counts: {
        eligible_candidates: 0,
        pending_interviews: 0,
        completed_interviews: 0,
        passed_interviews: 0,
        failed_interviews: 0,
      },
      eligible_candidates: [],
    })
  })

  it('starts an interview through the HR-protected backend endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          workflow_id: 'workflow-1',
          status: 'invited',
          email_status: 'sent',
          message: 'The candidate interview invitation was sent.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(startAIInterview('workflow-1')).resolves.toMatchObject({
      status: 'invited',
      email_status: 'sent',
    })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/hr/ai-recruitment/workflows/workflow-1/interview/start',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    )
  })
})

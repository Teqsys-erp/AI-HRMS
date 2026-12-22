import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fetchHRDashboardData,
  fetchHRApplications,
  fetchHRApplicationsForJob,
  updateHRApplicationStatus,
} from './hrDashboard'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchHRApplications', () => {
  it('loads authenticated application records from the existing BFF route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              name: 'APP-TEST',
              applicant_name: 'Avery Candidate',
              email_id: 'avery@example.com',
              phone_number: '+1 555 555 0100',
              job_title: 'JOB-TEST',
              custom_application_status: 'Applied',
              custom_application_date: '2026-03-19',
              cover_letter: 'Interested in this role.',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const applications = await fetchHRApplications()

    expect(fetchMock).toHaveBeenCalledWith(
      '/bff/api/portal/recruitment/job-applicants?page=1&pageSize=100',
      expect.objectContaining({
        credentials: 'include',
        cache: 'no-store',
      }),
    )
    expect(applications).toHaveLength(1)
    expect(applications[0]).toMatchObject({
      name: 'APP-TEST',
      applicant_name: 'Avery Candidate',
      job_title: 'JOB-TEST',
      custom_application_status: 'Applied',
      cover_letter: 'Interested in this role.',
    })
  })

  it('reports an invalid BFF application response instead of dropping records', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: [null] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    await expect(fetchHRApplications()).rejects.toThrow(
      'The HR service returned an invalid application record.',
    )
  })

  it('returns only applications linked to the requested Job Opening ID', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              { name: 'APP-ONE', job_title: 'JOB-ONE', applicant_name: 'Candidate One' },
              { name: 'APP-TWO', job_title: 'JOB-TWO', applicant_name: 'Candidate Two' },
              { name: 'APP-THREE', job_id: 'JOB-ONE', job_title: 'Platform Engineer' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    const applications = await fetchHRApplicationsForJob('JOB-ONE')

    expect(applications.map((application) => application.name)).toEqual([
      'APP-ONE',
      'APP-THREE',
    ])
  })

  it('saves a recruitment status through the authenticated API and verifies the job link', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          applicant_id: 'APP-ONE',
          job_id: 'JOB-ONE',
          custom_application_status: 'Shortlisted',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      updateHRApplicationStatus('JOB-ONE', 'APP-ONE', 'Shortlisted'),
    ).resolves.toBe('Shortlisted')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/hr/recruitment/job-openings/JOB-ONE/applications/APP-ONE/status',
      expect.objectContaining({
        method: 'PUT',
        credentials: 'include',
        body: JSON.stringify({ custom_application_status: 'Shortlisted' }),
      }),
    )
  })
})

describe('fetchHRDashboardData', () => {
  it('uses only the linked backend screening score and carries its explanation', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const path = String(input)
      if (path.includes('/job-openings')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [{ name: 'JOB-TEST', job_title: 'Engineer', status: 'Open' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      if (path.includes('/job-applicants')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [
                {
                  name: 'APP-TEST',
                  job_id: 'JOB-TEST',
                  job_title: 'Engineer',
                  ai_match_score: 99,
                },
                {
                  name: 'APP-NO-WORKFLOW',
                  job_id: 'JOB-TEST',
                  job_title: 'Engineer',
                  ai_match_score: 88,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify([
            {
              workflow_id: 'WORKFLOW-TEST',
              applicant_id: 'APP-TEST',
              candidate_name: 'Candidate',
              email: 'candidate@example.test',
              resume_available: true,
              job_id: 'JOB-TEST',
              job_title: 'Engineer',
              status: 'processing',
              resume_score: 78,
              screening_status: 'needs_hr_review',
              screening_reasons: ['Required experience could not be verified.'],
              matched_skills: [{ name: 'Python', evidence: 'Python projects' }],
              missing_skills: ['PostgreSQL'],
              resume_analysis: {},
              evaluation: {},
              created_at: '2026-12-19T00:00:00+00:00',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const dashboard = await fetchHRDashboardData()
    const matched = dashboard.candidates.find(
      (candidate) => candidate.name === 'APP-TEST',
    )
    const unlinked = dashboard.candidates.find(
      (candidate) => candidate.name === 'APP-NO-WORKFLOW',
    )

    expect(matched).toMatchObject({
      ai_match_score: 78,
      screening_status: 'needs_hr_review',
      screening_reasons: ['Required experience could not be verified.'],
      matched_skills: [{ name: 'Python', evidence: 'Python projects' }],
      missing_skills: ['PostgreSQL'],
    })
    expect(unlinked?.ai_match_score).toBeUndefined()
  })
})

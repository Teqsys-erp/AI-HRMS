import { afterEach, describe, expect, it, vi } from 'vitest'
import { submitHRApplication, type CandidateApplication } from './careers'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('submitHRApplication', () => {
  it('sends the resume and candidate fields to the authenticated job-specific endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'Application submitted',
          applicant_id: 'APP-TEST',
          ai_workflow_status: 'queued',
          ai_workflow_message: 'AI screening is queued.',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    const application: CandidateApplication = {
      full_name: 'Avery Candidate',
      email: 'avery@example.com',
      mobile: '+1 555 555 0100',
      alternate_phone_number: '',
      date_of_birth: '1995-01-01',
      gender: 'Other',
      marital_status: 'Single',
      address: '',
      education: '',
      experience_years: '',
      current_location: '',
      skills: '',
      cover_letter: '',
      consent: true,
      resume: new File(['%PDF-1.7'], 'resume.pdf', { type: 'application/pdf' }),
    }

    const receipt = await submitHRApplication(
      'JOB/TEST',
      application,
      'f052a0a9-c8a4-4a2d-b1ef-920cd213f815',
    )

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/hr/recruitment/job-openings/JOB%2FTEST/applications')
    expect(init.credentials).toBe('include')
    expect(init.headers).toMatchObject({
      'Idempotency-Key': 'f052a0a9-c8a4-4a2d-b1ef-920cd213f815',
    })
    expect((init.body as FormData).get('full_name')).toBe('Avery Candidate')
    expect((init.body as FormData).get('resume')).toBeInstanceOf(File)
    expect(receipt.applicantId).toBe('APP-TEST')
    expect(receipt.aiWorkflowStatus).toBe('queued')
  })
})

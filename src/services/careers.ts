export type CareerJobSummary = {
  id: string
  title: string
  company: string
  designation?: string
  department?: string
  employmentType?: string
  postedOn?: string
  description?: string
  location?: string
  experience?: string
  closesOn?: string
}

export type CareerJobDetails = CareerJobSummary & {
  salaryMin?: number
  salaryMax?: number
  currency?: string
  salaryPer?: string
  publishSalaryRange?: boolean
}

export class CareersApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CareersApiError'
  }
}

type JsonRecord = Record<string, unknown>

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredString(record: JsonRecord, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new CareersApiError('Careers API returned an invalid job record.')
  }
  return value
}

function optionalString(record: JsonRecord, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value.trim() ? value : undefined
}

function optionalNumber(record: JsonRecord, key: string): number | undefined {
  const value = record[key]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function optionalBoolean(record: JsonRecord, key: string): boolean | undefined {
  const value = record[key]
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1') return true
  if (value === 0 || value === '0') return false
  return undefined
}

function parseSummary(value: unknown): CareerJobSummary {
  if (!isJsonRecord(value)) {
    throw new CareersApiError('Careers API returned an invalid job record.')
  }

  return {
    id: requiredString(value, 'id'),
    title: requiredString(value, 'title'),
    company: requiredString(value, 'company'),
    designation: optionalString(value, 'designation'),
    department: optionalString(value, 'department'),
    employmentType: optionalString(value, 'employment_type'),
    postedOn: optionalString(value, 'posted_on'),
    description: optionalString(value, 'description'),
    location: optionalString(value, 'location'),
    experience: optionalString(value, 'experience'),
    closesOn: optionalString(value, 'closes_on'),
  }
}

function apiBaseUrl(): string {
  const configuredUrl = import.meta.env.VITE_CAREERS_API_BASE_URL?.trim()
  if (!configuredUrl) {
    throw new CareersApiError(
      'Live job listings are not configured. Set VITE_CAREERS_API_BASE_URL and start the Careers API.',
    )
  }
  return configuredUrl.replace(/\/+$/, '')
}

function apiUrl(path: string): string {
  return `${import.meta.env.DEV ? '' : apiBaseUrl()}${path}`
}

async function requestJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const url = apiUrl(path)
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new CareersApiError('Unable to reach the Careers service.')
  }

  if (response.status === 503) {
    throw new CareersApiError('The Careers service is not configured.')
  }
  if (!response.ok) {
    throw new CareersApiError(
      response.status === 404
        ? 'This job is no longer available.'
        : 'Live job listings are temporarily unavailable.',
    )
  }

  try {
    return await response.json()
  } catch {
    throw new CareersApiError('Careers service returned an invalid response.')
  }
}

export async function fetchCareerJobs(
  signal?: AbortSignal,
): Promise<CareerJobSummary[]> {
  const payload = await requestJson('/api/public/jobs', signal)
  if (!Array.isArray(payload)) {
    throw new CareersApiError('Careers service returned an invalid response.')
  }
  return payload.map(parseSummary)
}

export async function fetchCareerJob(
  id: string,
  signal?: AbortSignal,
): Promise<CareerJobDetails> {
  const payload = await requestJson(
    `/api/public/jobs/${encodeURIComponent(id)}`,
    signal,
  )
  if (!isJsonRecord(payload)) {
    throw new CareersApiError('Careers API returned an invalid job record.')
  }
  return {
    ...parseSummary(payload),
    salaryMin: optionalNumber(payload, 'salary_min'),
    salaryMax: optionalNumber(payload, 'salary_max'),
    currency: optionalString(payload, 'currency'),
    salaryPer: optionalString(payload, 'salary_per'),
    publishSalaryRange: optionalBoolean(payload, 'publish_salary_range'),
  }
}

export type CandidateApplication = {
  full_name: string
  email: string
  mobile: string
  alternate_phone_number: string
  date_of_birth: string
  gender: string
  marital_status: string
  address: string
  education: string
  experience_years: string
  current_location: string
  skills: string
  cover_letter: string
  consent: boolean
  resume: File
}

export type ApplicationSubmissionReceipt = {
  applicantId: string
  applicationStatus: 'created' | 'existing'
  aiWorkflowStatus: 'queued' | 'unavailable' | 'unknown'
  aiWorkflowMessage: string
}

async function submitApplication(
  path: string,
  application: CandidateApplication,
  idempotencyKey: string,
  includeCredentials: boolean,
): Promise<ApplicationSubmissionReceipt> {
  const form = new FormData()
  Object.entries(application).forEach(([key, value]) => {
    if (key === 'date_of_birth' && value === '') return
    form.append(key, value instanceof File ? value : String(value))
  })

  let response: Response
  try {
    response = await fetch(
      includeCredentials ? path : apiUrl(path),
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: form,
        credentials: includeCredentials ? 'include' : 'omit',
        cache: 'no-store',
      },
    )
  } catch {
    throw new CareersApiError('Unable to reach the application service. Please try again.')
  }

  let payload: unknown
  let responseText: string
  try {
    responseText = await response.text()
  } catch {
    throw new CareersApiError(
      `The application service response could not be read (HTTP ${response.status}).`,
    )
  }
  try {
    payload = responseText ? JSON.parse(responseText) as unknown : undefined
  } catch {
    if (!response.ok) {
      throw new CareersApiError(
        `The application service returned a non-JSON error response (HTTP ${response.status}).`,
      )
    }
    throw new CareersApiError('The application service returned an invalid response.')
  }
  if (!response.ok) {
    const detail =
      typeof payload === 'object' && payload !== null && 'detail' in payload
        ? payload.detail
        : undefined
    const message = typeof detail === 'string'
      ? detail
      : Array.isArray(detail) && detail.every((item) => typeof item === 'string')
        ? detail.join(' ')
        : response.status === 409
          ? 'This candidate conflicts with an existing application. Please contact the recruitment team.'
          : 'Your application could not be submitted. Please try again.'
    throw new CareersApiError(message)
  }
  if (
    !isJsonRecord(payload) ||
    typeof payload.applicant_id !== 'string' ||
    !payload.applicant_id.trim()
  ) {
    throw new CareersApiError(
      'The application service did not confirm the saved Frappe applicant record.',
    )
  }
  if (
    payload.application_status !== 'created' &&
    payload.application_status !== 'existing'
  ) {
    throw new CareersApiError(
      'The application service did not confirm whether it created or reused the applicant record.',
    )
  }
  const workflowStatus = payload.ai_workflow_status
  const message = typeof payload.ai_workflow_message === 'string'
    ? payload.ai_workflow_message
    : undefined
  if (workflowStatus === 'queued' || workflowStatus === 'unavailable') {
    return {
      applicantId: payload.applicant_id,
      applicationStatus: payload.application_status,
      aiWorkflowStatus: workflowStatus,
      aiWorkflowMessage: message ?? (
        workflowStatus === 'queued'
          ? 'AI screening is queued.'
          : 'Your application was saved, but AI screening could not be queued.'
      ),
    }
  }
  return {
    applicantId: payload.applicant_id,
    applicationStatus: payload.application_status,
    aiWorkflowStatus: 'unknown',
    aiWorkflowMessage:
      'Your application was saved, but the AI screening status could not be verified.',
  }
}

export async function submitCareerApplication(
  jobId: string,
  application: CandidateApplication,
  idempotencyKey: string,
): Promise<ApplicationSubmissionReceipt> {
  return submitApplication(
    `/api/public/jobs/${encodeURIComponent(jobId)}/applications`,
    application,
    idempotencyKey,
    false,
  )
}

export async function submitHRApplication(
  jobId: string,
  application: CandidateApplication,
  idempotencyKey: string,
): Promise<ApplicationSubmissionReceipt> {
  return submitApplication(
    `/api/hr/recruitment/job-openings/${encodeURIComponent(jobId)}/applications`,
    application,
    idempotencyKey,
    true,
  )
}

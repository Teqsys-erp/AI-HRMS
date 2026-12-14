export type PostingState = 'Draft' | 'Published' | 'Closed'

export type JobPosting = {
  name: string
  job_title: string
  company: string
  designation: string
  department?: string
  location?: string
  employment_type?: string
  closes_on?: string
  posted_on?: string
  status: 'Open' | 'Closed'
  publish?: boolean | number
  vacancies?: number
  lower_range?: number
  upper_range?: number
  currency?: string
  salary_per?: 'Month' | 'Year'
  publish_salary_range?: boolean | number
  custom_job_level?: string
  custom_work_mode?: string
  custom_min_experience?: number
  custom_max_experience?: number
  description?: string
  applicant_count?: number
}

export type JobPostingAnalytics = {
  jobs: JobPosting[]
  totalApplicants: number
  jobsInInterviewStage: number
}

export type JobPostingInput = {
  job_title: string
  company: string
  designation: string
  department?: string
  location?: string
  employment_type?: string
  closes_on?: string
  description?: string
  publish: boolean
  status: 'Open' | 'Closed'
  custom_job_level: string
  custom_work_mode?: string
  custom_min_experience?: number
  custom_max_experience?: number
  salary_per?: 'Month' | 'Year'
  currency?: string
  lower_range?: number
  upper_range?: number
  publish_salary_range?: boolean
  vacancies?: number
}

export type JobPipeline = {
  stage: string
  hasInterview: boolean
}[]

export class JobPostingApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'JobPostingApiError'
  }
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function requestJson(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`/bff${path}`, {
      ...init,
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new JobPostingApiError('Unable to reach the HR recruitment service.')
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new JobPostingApiError('The HR recruitment service returned an invalid response.')
  }

  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === 'string'
      ? payload.error
      : response.status === 401
        ? 'Your session has expired. Sign in again.'
        : response.status === 403
          ? 'Your account is not authorized to manage job postings.'
          : 'The job posting request could not be completed.'
    throw new JobPostingApiError(message)
  }
  return payload
}

export async function fetchJobPostingAnalytics(): Promise<JobPostingAnalytics> {
  const payload = await requestJson(
    '/api/portal/recruitment/job-openings/analytics',
  )
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.data) ||
    typeof payload.totalApplicants !== 'number' ||
    typeof payload.jobsInInterviewStage !== 'number'
  ) {
    throw new JobPostingApiError('Job posting analytics are unavailable.')
  }
  return {
    jobs: payload.data.filter(isRecord) as unknown as JobPosting[],
    totalApplicants: payload.totalApplicants,
    jobsInInterviewStage: payload.jobsInInterviewStage,
  }
}

export async function fetchJobPosting(name: string): Promise<JobPosting> {
  const payload = await requestJson(
    `/api/portal/recruitment/job-openings/${encodeURIComponent(name)}`,
  )
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new JobPostingApiError('Job details are unavailable.')
  }
  return payload.data as unknown as JobPosting
}

export async function fetchJobPipeline(name: string): Promise<JobPipeline> {
  const payload = await requestJson(
    `/api/portal/recruitment/job-openings/${encodeURIComponent(name)}/pipeline`,
  )
  if (!isRecord(payload) || !Array.isArray(payload.applicants)) {
    throw new JobPostingApiError('Candidate pipeline data is unavailable.')
  }
  return payload.applicants.filter(isRecord) as unknown as JobPipeline
}

function confirmedJobName(payload: unknown): string {
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new JobPostingApiError('Frappe did not confirm the job posting change.')
  }
  const name = payload.data.name
  if (typeof name !== 'string' || !name.trim()) {
    throw new JobPostingApiError('Frappe did not return a job posting reference.')
  }
  return name
}

export async function createJobPosting(input: JobPostingInput): Promise<string> {
  const payload = await requestJson('/api/portal/recruitment/job-openings', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return confirmedJobName(payload)
}

export async function updateJobPosting(
  name: string,
  input: Partial<JobPostingInput>,
): Promise<string> {
  const payload = await requestJson(`/api/portal/recruitment/job-openings/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  const updatedName = confirmedJobName(payload)
  if (updatedName !== name) {
    throw new JobPostingApiError('Frappe returned a different job posting reference.')
  }
  return updatedName
}

export async function deleteJobPosting(name: string): Promise<void> {
  await requestJson(`/api/portal/recruitment/job-openings/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  })
}

export async function fetchJobCloseWarning(name: string): Promise<string | null> {
  const payload = await requestJson(
    `/api/portal/recruitment/job-openings/${encodeURIComponent(name)}/close-warning`,
    { method: 'POST', body: JSON.stringify({}) },
  )
  if (!isRecord(payload)) return null
  return typeof payload.message === 'string' ? payload.message : null
}

export function getPostingState(job: JobPosting): PostingState {
  if (job.status === 'Closed') return 'Closed'
  return job.publish === true || job.publish === 1 ? 'Published' : 'Draft'
}

export type PostingDescription = {
  description: string
  requiredSkills: string
  preferredSkills: string
  educationRequirements: string
  additionalRequirements: string
  whatWeOffer: string
  legacyResponsibilities: string
  legacyQualifications: string
}

const descriptionSections = [
  { field: 'requiredSkills', label: 'Required Skills:' },
  { field: 'preferredSkills', label: 'Preferred Skills:' },
  { field: 'educationRequirements', label: 'Education Requirements:' },
  { field: 'additionalRequirements', label: 'Additional Requirements:' },
  { field: 'whatWeOffer', label: 'Approved What We Offer:' },
  { field: 'legacyResponsibilities', label: 'Responsibilities:' },
  { field: 'legacyQualifications', label: 'Qualifications:' },
] as const

export function encodePostingDescription(value: PostingDescription): string {
  const sections = [
    value.description.trim(),
    ...descriptionSections
      .map(({ field, label }) => {
        const content = value[field].trim()
        return content ? `${label}\n${content}` : ''
      })
      .filter(Boolean),
  ]
  return sections.filter(Boolean).join('\n\n')
}

export function decodePostingDescription(value?: string): PostingDescription {
  const result: PostingDescription = {
    description: value?.trim() ?? '',
    requiredSkills: '',
    preferredSkills: '',
    educationRequirements: '',
    additionalRequirements: '',
    whatWeOffer: '',
    legacyResponsibilities: '',
    legacyQualifications: '',
  }
  if (!value) return result

  const markers = descriptionSections
    .map(({ field, label }) => ({
      field,
      marker: `\n\n${label}\n`,
      index: value.indexOf(`\n\n${label}\n`),
    }))
    .filter((entry) => entry.index >= 0)
    .sort((left, right) => left.index - right.index)
  if (!markers.length) return result

  result.description = value.slice(0, markers[0].index).trim()
  markers.forEach((marker, index) => {
    const start = marker.index + marker.marker.length
    const end = markers[index + 1]?.index ?? value.length
    const section = descriptionSections.find((item) => item.field === marker.field)
    if (section) result[section.field] = value.slice(start, end).trim()
  })
  return result
}

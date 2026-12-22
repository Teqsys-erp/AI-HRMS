import { fetchRecruitmentPipeline } from './aiRecruitment'

export type JobOpening = {
  name: string
  job_title?: string
  company?: string
  designation?: string
  status?: string
  posted_on?: string
  employment_type?: string
}

export type CandidateApplication = {
  name: string
  applicant_name?: string
  email_id?: string
  phone_number?: string
  alternate_phone_number?: string
  date_of_birth?: string
  gender?: string
  marital_status?: string
  job_id?: string
  job_title?: string
  designation?: string
  status?: string
  custom_application_status?: string
  custom_application_date?: string
  education?: string
  experience_years?: string
  current_location?: string
  address?: string
  skills?: string
  certifications?: string
  previous_employment?: string
  cover_letter?: string
  resume_attachment?: string
  applicant_rating?: number
  ai_match_score?: number
  screening_status?: string
  screening_error?: string
  eligibility_status?: string
  screening_reasons?: string[]
  matched_skills?: Array<{ name: string; evidence: string }>
  missing_skills?: string[]
  assessment_invitation_status?: string
  application_confirmation_status?: string
  application_confirmation_error?: string
  resume_email_status?: string
  resume_email_error?: string
  assessment_score?: number
  aptitude_status?: string
  recruitment_stage?: string
  creation?: string
}

export type CandidateRecruitmentStatus =
  | 'Applied'
  | 'Shortlisted'
  | 'Interviewed'
  | 'Offer'
  | 'Rejected'

export type CandidateSkipRoundStatus = Exclude<
  CandidateRecruitmentStatus,
  'Offer' | 'Rejected'
>

export type HRDashboardData = {
  openJobs: JobOpening[]
  candidates: CandidateApplication[]
  openJobCount: number | null
  candidateCount: number | null
  applicationCount: number | null
  shortlistedCount: number | null
  interviewedCount: number | null
  selectedCount: number | null
  resumeScreeningPendingCount: number | null
  resumeShortlistedCount: number | null
  resumeRejectedCount: number | null
  aptitudeInvitationsSentCount: number | null
  aptitudeCompletedCount: number | null
  bffAvailable: boolean
  publicJobsAvailable: boolean
}

type JsonRecord = Record<string, unknown>

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionalString(record: JsonRecord, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value.trim() ? value : undefined
}

function optionalNumber(record: JsonRecord, key: string): number | undefined {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function optionalText(record: JsonRecord, key: string): string | undefined {
  const value = record[key]
  if (typeof value === 'string') return value.trim() || undefined
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

async function fetchBff<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/bff${path}`, {
    credentials: 'include',
    cache: 'no-store',
    signal,
  })
  if (!response.ok) {
    throw new Error(`HR data unavailable (${response.status})`)
  }
  return (await response.json()) as T
}

export async function fetchHRApplications(
  page = 1,
  pageSize = 100,
  signal?: AbortSignal,
): Promise<CandidateApplication[]> {
  const payload = await fetchBff<unknown>(
    `/api/portal/recruitment/job-applicants?page=${page}&pageSize=${pageSize}`,
    signal,
  )
  if (!isJsonRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error('The HR service returned an invalid application list.')
  }

  return payload.data.map((value) => {
    if (!isJsonRecord(value) || typeof value.name !== 'string' || !value.name.trim()) {
      throw new Error('The HR service returned an invalid application record.')
    }

    return {
      name: value.name,
      applicant_name: optionalString(value, 'applicant_name'),
      email_id: optionalString(value, 'email_id'),
      phone_number: optionalString(value, 'phone_number'),
      alternate_phone_number: optionalString(value, 'alternate_phone_number'),
      date_of_birth: optionalString(value, 'date_of_birth'),
      gender: optionalString(value, 'gender'),
      marital_status: optionalString(value, 'marital_status'),
      job_id: optionalString(value, 'job_id') ?? optionalString(value, 'job_title'),
      job_title: optionalString(value, 'job_title'),
      designation: optionalString(value, 'designation'),
      status: optionalString(value, 'status'),
      custom_application_status: optionalString(value, 'custom_application_status'),
      custom_application_date: optionalString(value, 'custom_application_date'),
      education: optionalString(value, 'education'),
      experience_years: optionalText(value, 'experience_years'),
      current_location: optionalString(value, 'current_location'),
      address: optionalString(value, 'address'),
      skills: optionalString(value, 'skills'),
      certifications: optionalString(value, 'certifications'),
      previous_employment: optionalString(value, 'previous_employment'),
      cover_letter: optionalString(value, 'cover_letter'),
      resume_attachment: optionalString(value, 'resume_attachment'),
      applicant_rating: optionalNumber(value, 'applicant_rating'),
      creation: optionalString(value, 'creation'),
    }
  })
}

export async function fetchHRApplicationsForJob(
  jobId: string,
  signal?: AbortSignal,
): Promise<CandidateApplication[]> {
  if (!jobId.trim()) {
    throw new Error('A job opening ID is required to load applications.')
  }

  const pageSize = 100
  const matchingApplications: CandidateApplication[] = []
  for (let page = 1; ; page += 1) {
    const records = await fetchHRApplications(page, pageSize, signal)
    matchingApplications.push(
      ...records.filter((application) => application.job_id === jobId),
    )
    if (records.length < pageSize) return matchingApplications
  }
}

export async function updateHRApplicationStatus(
  jobId: string,
  applicantId: string,
  customApplicationStatus: CandidateRecruitmentStatus,
): Promise<CandidateRecruitmentStatus> {
  const response = await fetch(
    `/api/hr/recruitment/job-openings/${encodeURIComponent(jobId)}/applications/${encodeURIComponent(applicantId)}/status`,
    {
      method: 'PUT',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ custom_application_status: customApplicationStatus }),
    },
  )
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('The HR service returned an invalid status update response.')
  }
  if (!response.ok) {
    const detail =
      isJsonRecord(payload) && typeof payload.detail === 'string'
        ? payload.detail
        : 'The candidate status could not be saved.'
    throw new Error(detail)
  }
  if (
    !isJsonRecord(payload) ||
    payload.applicant_id !== applicantId ||
    payload.job_id !== jobId ||
    payload.custom_application_status !== customApplicationStatus
  ) {
    throw new Error('The HR service did not confirm the candidate status update.')
  }
  return customApplicationStatus
}

export async function skipHRApplicationRound(
  jobId: string,
  applicantId: string,
  expectedStatus: CandidateSkipRoundStatus,
): Promise<CandidateRecruitmentStatus> {
  const response = await fetch(
    `/api/hr/recruitment/job-openings/${encodeURIComponent(jobId)}/applications/${encodeURIComponent(applicantId)}/skip-round`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expected_status: expectedStatus }),
    },
  )
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('The HR service returned an invalid skip-round response.')
  }
  if (!response.ok) {
    const detail =
      isJsonRecord(payload) && typeof payload.detail === 'string'
        ? payload.detail
        : 'The recruitment round could not be skipped.'
    throw new Error(detail)
  }
  if (!isJsonRecord(payload) || payload.applicant_id !== applicantId || payload.job_id !== jobId) {
    throw new Error('The HR service did not confirm the skipped recruitment round.')
  }
  const savedStatus = payload.custom_application_status
  const expectedNextStatus: Record<CandidateSkipRoundStatus, CandidateRecruitmentStatus> = {
    Applied: 'Shortlisted',
    Shortlisted: 'Interviewed',
    Interviewed: 'Offer',
  }
  if (
    (savedStatus !== 'Shortlisted' && savedStatus !== 'Interviewed' && savedStatus !== 'Offer') ||
    payload.previous_status !== expectedStatus ||
    savedStatus !== expectedNextStatus[expectedStatus]
  ) {
    throw new Error('The HR service did not confirm the skipped recruitment round.')
  }
  return savedStatus
}

export async function fetchHRDashboardData(): Promise<HRDashboardData> {
  let openJobs: JobOpening[] = []
  let candidates: CandidateApplication[] = []
  let bffAvailable = true
  let publicJobsAvailable = true

  const [jobResult, candidateResult, pipelineResult] = await Promise.allSettled([
    fetchBff<{ data?: JobOpening[] }>('/api/portal/recruitment/job-openings?page=1&pageSize=100'),
    fetchHRApplications(),
    fetchRecruitmentPipeline(),
  ])

  if (jobResult.status === 'fulfilled') {
    openJobs = (jobResult.value.data ?? []).filter(
      (job) => job.status === 'Open',
    )
  } else {
    bffAvailable = false
  }

  if (candidateResult.status === 'fulfilled') {
    candidates = candidateResult.value
  } else {
    bffAvailable = false
  }

  if (!bffAvailable) {
    try {
      const publicJobs = await fetch(
        `${import.meta.env.VITE_CAREERS_API_BASE_URL?.replace(/\/+$/, '')}/api/public/jobs`,
        { cache: 'no-store' },
      )
      if (publicJobs.ok) {
        const payload = (await publicJobs.json()) as Array<{ id: string; title: string; posted_on?: string }>
        openJobs = payload.map((job) => ({
          name: job.id,
          job_title: job.title,
          posted_on: job.posted_on,
          status: 'Open',
        }))
      } else {
        publicJobsAvailable = false
      }
    } catch {
      publicJobsAvailable = false
    }
  }

  const pipelineByApplication = new Map(
    pipelineResult.status === 'fulfilled'
      ? pipelineResult.value.map((candidate) => [
          `${candidate.job_id}\u0000${candidate.applicant_id}`,
          candidate,
        ])
      : [],
  )
  const normalizedCandidates = candidates.map((candidate) => {
    const pipeline = candidate.job_id
      ? pipelineByApplication.get(`${candidate.job_id}\u0000${candidate.name}`)
      : undefined
    return {
      ...candidate,
      status: candidate.status ?? 'Open',
      ai_match_score: pipeline?.resume_score ?? undefined,
      screening_status: pipeline?.screening_status,
      screening_reasons: pipeline?.screening_reasons,
      screening_error: pipeline?.screening_error ?? undefined,
      eligibility_status: pipeline?.eligible_for_assessment === true
        ? 'Eligible for assessment'
        : pipeline?.screening_status === 'needs_hr_review'
          ? 'Needs HR review'
          : pipeline?.eligible_for_assessment === false
            ? 'Not eligible'
            : 'Pending',
      matched_skills: pipeline?.matched_skills,
      missing_skills: pipeline?.missing_skills,
      assessment_invitation_status:
        pipeline?.assessment_invitation_status ?? undefined,
      application_confirmation_status:
        pipeline?.application_confirmation_status ?? undefined,
      application_confirmation_error:
        pipeline?.application_confirmation_error ?? undefined,
      resume_email_status: pipeline?.resume_email_status ?? undefined,
      resume_email_error: pipeline?.resume_email_error ?? undefined,
      assessment_score: pipeline?.assessment_score ?? undefined,
      aptitude_status: pipeline?.aptitude_status ?? undefined,
      recruitment_stage: pipeline?.recruitment_stage ?? candidate.recruitment_stage,
    }
  })
  const knownApplications = new Set(
    normalizedCandidates.map(
      (candidate) => `${candidate.job_id ?? ''}\u0000${candidate.name}`,
    ),
  )
  if (pipelineResult.status === 'fulfilled') {
    for (const pipeline of pipelineResult.value) {
      const key = `${pipeline.job_id}\u0000${pipeline.applicant_id}`
      if (knownApplications.has(key)) continue
      normalizedCandidates.push({
        name: pipeline.applicant_id,
        applicant_name: pipeline.candidate_name,
        email_id: pipeline.email,
        phone_number: pipeline.phone ?? undefined,
        job_id: pipeline.job_id,
        job_title: pipeline.job_title,
        status: pipeline.status,
        custom_application_status:
          pipeline.recruitment_stage ?? pipeline.status,
        creation: pipeline.application_date ?? pipeline.created_at,
        ai_match_score: pipeline.resume_score ?? undefined,
        screening_status: pipeline.screening_status,
        screening_error: pipeline.screening_error ?? undefined,
        eligibility_status: pipeline.eligible_for_assessment === true
          ? 'Eligible for assessment'
          : pipeline.screening_status === 'needs_hr_review'
            ? 'Needs HR review'
            : pipeline.eligible_for_assessment === false
              ? 'Not eligible'
              : 'Pending',
        screening_reasons: pipeline.screening_reasons,
        matched_skills: pipeline.matched_skills,
        missing_skills: pipeline.missing_skills,
        assessment_invitation_status:
          pipeline.assessment_invitation_status ?? undefined,
        application_confirmation_status:
          pipeline.application_confirmation_status ?? undefined,
        application_confirmation_error:
          pipeline.application_confirmation_error ?? undefined,
        resume_email_status: pipeline.resume_email_status ?? undefined,
        resume_email_error: pipeline.resume_email_error ?? undefined,
        assessment_score: pipeline.assessment_score ?? undefined,
        aptitude_status: pipeline.aptitude_status ?? undefined,
        recruitment_stage: pipeline.recruitment_stage ?? undefined,
      })
      knownApplications.add(key)
    }
  }

  const resumeShortlistedCount =
    pipelineResult.status === 'fulfilled'
      ? pipelineResult.value.filter(
          (candidate) => candidate.screening_status === 'passed',
        ).length
      : null
  const shortlistedCount = resumeShortlistedCount ?? (
    bffAvailable
      ? normalizedCandidates.filter(
          (candidate) =>
            (candidate.custom_application_status?.trim() || candidate.status)?.toLocaleLowerCase() === 'shortlisted',
        ).length
      : null
  )
  const interviewedCount = bffAvailable
    ? normalizedCandidates.filter(
        (candidate) =>
          (candidate.custom_application_status?.trim() || candidate.status)?.toLocaleLowerCase() === 'interviewed',
      ).length
    : null
  const selectedCount = bffAvailable
    ? normalizedCandidates.filter(
        (candidate) =>
          ['offer', 'accepted'].includes(
            (candidate.custom_application_status?.trim() || candidate.status)?.toLocaleLowerCase() ?? '',
          ),
      ).length
    : null

  return {
    openJobs,
    candidates: normalizedCandidates,
    openJobCount: bffAvailable || publicJobsAvailable ? openJobs.length : null,
    candidateCount: bffAvailable ? normalizedCandidates.length : null,
    applicationCount: bffAvailable ? normalizedCandidates.length : null,
    shortlistedCount,
    interviewedCount,
    selectedCount,
    resumeScreeningPendingCount:
      pipelineResult.status === 'fulfilled'
        ? pipelineResult.value.filter(
          (candidate) => candidate.screening_status === 'pending',
          ).length
        : null,
    resumeShortlistedCount,
    resumeRejectedCount:
      pipelineResult.status === 'fulfilled'
        ? pipelineResult.value.filter(
            (candidate) => candidate.screening_status === 'rejected',
          ).length
        : null,
    aptitudeInvitationsSentCount:
      pipelineResult.status === 'fulfilled'
        ? pipelineResult.value.filter(
            (candidate) =>
              candidate.assessment_invitation_status === 'sent',
          ).length
        : null,
    aptitudeCompletedCount:
      pipelineResult.status === 'fulfilled'
        ? pipelineResult.value.filter(
            (candidate) =>
              candidate.aptitude_status === 'completed' ||
              candidate.assessment_passed !== null,
          ).length
        : null,
    bffAvailable,
    publicJobsAvailable,
  }
}

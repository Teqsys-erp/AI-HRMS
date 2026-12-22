import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Eye,
  LoaderCircle,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  SkipForward,
  Users,
  X,
} from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import BackButton from '../components/BackButton'
import CandidateApplicationForm from '../components/CandidateApplicationForm'
import { useNotifications } from '../notifications/useNotifications'
import {
  fetchRecruitmentPipeline,
  type RecruitmentPipelineCandidate,
} from '../services/aiRecruitment'
import {
  decodePostingDescription,
  fetchJobPosting,
  getPostingState,
  type JobPosting,
  type PostingDescription,
} from '../services/jobPostings'
import {
  fetchHRApplicationsForJob,
  skipHRApplicationRound,
  updateHRApplicationStatus,
  type CandidateRecruitmentStatus,
  type CandidateSkipRoundStatus,
  type CandidateApplication,
} from '../services/hrDashboard'
import {
  CareersApiError,
  submitHRApplication,
  type CandidateApplication as CandidateApplicationInput,
} from '../services/careers'

const HR_ROLES = [
  'Administrator',
  'HR Admin',
  'HR Manager',
  'HR User',
  'Recruitment Manager',
  'System Manager',
]

const CANDIDATE_STAGES = [
  { id: 'received', label: 'Applications Received', status: 'Applied' },
  { id: 'shortlisted', label: 'Shortlisted', status: 'Shortlisted' },
  { id: 'interviewed', label: 'Interviewed', status: 'Interviewed' },
  { id: 'offer', label: 'Offer', status: 'Offer' },
] as const

type CandidateStage = (typeof CANDIDATE_STAGES)[number]['id']

function isCandidateRecruitmentStatus(
  value: string,
): value is CandidateRecruitmentStatus {
  return CANDIDATE_STAGES.some((stage) => stage.status === value)
}

function isCandidateSkipRoundStatus(
  value: CandidateRecruitmentStatus,
): value is CandidateSkipRoundStatus {
  return value === 'Applied' || value === 'Shortlisted' || value === 'Interviewed'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function displayValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (!Array.isArray(value)) return undefined

  const entries = value.map((item) => {
    if (typeof item === 'string') return item
    if (!isRecord(item)) return ''
    const label = item.qualification ?? item.name ?? item.title
    return typeof label === 'string' ? label : ''
  }).filter(Boolean)
  return entries.length ? entries.join(', ') : undefined
}

function formatDate(value?: string): string {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

function applicationStatus(application: CandidateApplication): string {
  return application.custom_application_status?.trim() || application.status || 'Unknown'
}

function applicationStatusLabel(status: string): string {
  const normalizedStatus = status.trim().toLocaleLowerCase()
  if (normalizedStatus === 'screening' || normalizedStatus === 'shortlisted') {
    return 'Shortlisted'
  }
  if (normalizedStatus === 'interviewing' || normalizedStatus === 'interviewed') {
    return 'Interviewed'
  }
  if (
    normalizedStatus === 'offered' ||
    normalizedStatus === 'offer' ||
    normalizedStatus === 'accepted'
  ) {
    return 'Offer'
  }
  if (normalizedStatus === 'rejected') return 'Rejected'
  if (
    normalizedStatus === 'applied' ||
    normalizedStatus === 'open' ||
    normalizedStatus === 'new' ||
    normalizedStatus === 'received' ||
    normalizedStatus === 'application received'
  ) {
    return 'Applied'
  }
  return status
}

function candidateStage(application: CandidateApplication): CandidateStage | null {
  const status = applicationStatus(application).trim().toLocaleLowerCase()
  if (status === 'screening' || status.includes('shortlist')) return 'shortlisted'
  if (status === 'interviewing' || status.includes('interview')) return 'interviewed'
  if (
    status === 'offered' ||
    status.includes('offer') ||
    status === 'accepted'
  ) {
    return 'offer'
  }
  if (
    !status ||
    status === 'unknown' ||
    status === 'open' ||
    status === 'new' ||
    status === 'applied' ||
    status === 'received' ||
    status === 'application received'
  ) {
    return 'received'
  }
  return null
}

function nextCandidateStatus(application: CandidateApplication): CandidateRecruitmentStatus | null {
  const stage = candidateStage(application)
  if (stage === 'received') return 'Shortlisted'
  if (stage === 'shortlisted') return 'Interviewed'
  if (stage === 'interviewed') return 'Offer'
  return null
}

function currentCandidateStatus(
  application: CandidateApplication,
): CandidateRecruitmentStatus | null {
  const stage = candidateStage(application)
  const label = CANDIDATE_STAGES.find((item) => item.id === stage)?.status
  if (label) return label
  const mappedStatus = applicationStatusLabel(applicationStatus(application))
  return isCandidateRecruitmentStatus(mappedStatus) ? mappedStatus : null
}

function salaryLabel(job: JobPosting): string {
  if (job.lower_range === undefined && job.upper_range === undefined) return 'Not provided'
  const currency = job.currency ? `${job.currency} ` : ''
  const lower = job.lower_range?.toLocaleString() ?? '—'
  const upper = job.upper_range?.toLocaleString() ?? '—'
  return `${currency}${lower} – ${currency}${upper}${job.salary_per ? ` per ${job.salary_per.toLowerCase()}` : ''}`
}

function applicantEducation(
  application: CandidateApplication,
  workflow?: RecruitmentPipelineCandidate,
): string {
  return application.education
    ?? displayValue(workflow?.resume_analysis.education)
    ?? 'Not provided'
}

function applicantExperience(
  application: CandidateApplication,
  workflow?: RecruitmentPipelineCandidate,
): string {
  if (application.experience_years) return `${application.experience_years} years`
  const years = workflow?.resume_analysis.experience_years
  return typeof years === 'number' ? `${years} years` : 'Not provided'
}

function PostingSection({ label, value }: { label: string; value: string }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-bold text-slate-900">{label}</h2>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">
        {value.trim() || 'Not provided'}
      </p>
    </section>
  )
}

function JobDetailsPage() {
  const { jobId = '' } = useParams()
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  const { session } = useAuth()
  const { refresh: refreshNotifications } = useNotifications()
  const authorized = Boolean(session?.roles.some((role) => HR_ROLES.includes(role)))
  const [job, setJob] = useState<JobPosting | null>(null)
  const [applications, setApplications] = useState<CandidateApplication[]>([])
  const [workflows, setWorkflows] = useState<RecruitmentPipelineCandidate[]>([])
  const [jobError, setJobError] = useState<string | null>(null)
  const [applicationError, setApplicationError] = useState<string | null>(null)
  const [workflowError, setWorkflowError] = useState<string | null>(null)
  const [jobLoading, setJobLoading] = useState(true)
  const [applicationsLoading, setApplicationsLoading] = useState(true)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [selectedCandidateStage, setSelectedCandidateStage] =
    useState<CandidateStage>('received')
  const [statusUpdatingApplicant, setStatusUpdatingApplicant] = useState<string | null>(null)
  const [statusUpdateError, setStatusUpdateError] = useState<string | null>(null)
  const [skipCandidate, setSkipCandidate] = useState<CandidateApplication | null>(null)
  const [skipRoundPending, setSkipRoundPending] = useState(false)
  const [manualApplicationOpen, setManualApplicationOpen] = useState(false)
  const [manualApplicationPending, setManualApplicationPending] = useState(false)
  const [manualApplicationError, setManualApplicationError] = useState<string | null>(null)
  const [manualApplicationNotice, setManualApplicationNotice] = useState<string | null>(null)
  const [manualApplicationKey, setManualApplicationKey] = useState('')

  useEffect(() => {
    if (!authorized) return
    let active = true
    const controller = new AbortController()
    setJobLoading(true)
    setApplicationsLoading(true)
    setJobError(null)
    setApplicationError(null)
    setWorkflowError(null)

    fetchJobPosting(jobId)
      .then((record) => {
        if (active) setJob(record)
      })
      .catch((caught: unknown) => {
        if (!active) return
        setJob(null)
        setJobError(caught instanceof Error ? caught.message : 'Job details could not be loaded.')
      })
      .finally(() => {
        if (active) setJobLoading(false)
      })

    fetchHRApplicationsForJob(jobId, controller.signal)
      .then((records) => {
        if (active) setApplications(records.filter((application) => application.job_id === jobId))
      })
      .catch((caught: unknown) => {
        if (!active || controller.signal.aborted) return
        setApplications([])
        setApplicationError(
          caught instanceof Error ? caught.message : 'Applications could not be loaded.',
        )
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setApplicationsLoading(false)
      })

    fetchRecruitmentPipeline()
      .then((records) => {
        if (active) setWorkflows(records.filter((workflow) => workflow.job_id === jobId))
      })
      .catch((caught: unknown) => {
        if (!active) return
        setWorkflows([])
        setWorkflowError(
          caught instanceof Error ? caught.message : 'AI recruitment scores could not be loaded.',
        )
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [authorized, jobId, refreshVersion])

  const workflowByApplicant = useMemo(
    () => new Map(workflows.map((workflow) => [workflow.applicant_id, workflow])),
    [workflows],
  )
  const candidateStageCounts = useMemo(
    () => {
      const counts: Record<CandidateStage, number> = {
        received: 0,
        shortlisted: 0,
        interviewed: 0,
        offer: 0,
      }
      for (const application of applications) {
        const stage = candidateStage(application)
        if (stage) counts[stage] += 1
      }
      return counts
    },
    [applications],
  )
  const visibleApplications = useMemo(
    () =>
      applications.filter(
        (application) => candidateStage(application) === selectedCandidateStage,
      ),
    [applications, selectedCandidateStage],
  )
  const sections: PostingDescription | null = job
    ? decodePostingDescription(job.description)
    : null
  const from = isRecord(state) && typeof state.from === 'string' ? state.from : '/recruitment'

  const openCandidate = (application: CandidateApplication) => {
    navigate(
      `/recruitment/jobs/${encodeURIComponent(jobId)}/applicants/${encodeURIComponent(application.name)}`,
      { state: { from: pathname } },
    )
  }

  const openManualApplication = () => {
    setManualApplicationError(null)
    setManualApplicationNotice(null)
    setManualApplicationKey(crypto.randomUUID())
    setManualApplicationOpen(true)
  }

  const closeManualApplication = () => {
    if (manualApplicationPending) return
    setManualApplicationOpen(false)
    setManualApplicationError(null)
  }

  const addManualApplication = async (application: CandidateApplicationInput) => {
    setManualApplicationError(null)
    setManualApplicationPending(true)
    try {
      const receipt = await submitHRApplication(
        jobId,
        application,
        manualApplicationKey || crypto.randomUUID(),
      )
      setManualApplicationOpen(false)
      setManualApplicationNotice(
        receipt.applicationStatus === 'existing'
          ? `An application for this candidate already exists for ${job?.job_title ?? 'this job opening'}. No duplicate candidate record was created. (Frappe Applicant: ${receipt.applicantId}). ${receipt.aiWorkflowMessage}`
          : `Candidate added to ${job?.job_title ?? 'this job opening'} (Frappe Applicant: ${receipt.applicantId}). ${receipt.aiWorkflowMessage}`,
      )
      setRefreshVersion((version) => version + 1)
      refreshNotifications()
    } catch (caught: unknown) {
      setManualApplicationError(
        caught instanceof CareersApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'The candidate could not be added. Please try again.',
      )
    } finally {
      setManualApplicationPending(false)
    }
  }

  const changeCandidateStatus = async (
    application: CandidateApplication,
    nextStatus: CandidateRecruitmentStatus,
  ) => {
    setStatusUpdateError(null)
    setStatusUpdatingApplicant(application.name)
    try {
      const savedStatus = await updateHRApplicationStatus(
        jobId,
        application.name,
        nextStatus,
      )
      setApplications((current) =>
        current.map((item) =>
          item.name === application.name && item.job_id === jobId
            ? { ...item, custom_application_status: savedStatus }
            : item,
        ),
      )
    } catch (caught: unknown) {
      setStatusUpdateError(
        caught instanceof Error
          ? caught.message
          : 'The candidate status could not be saved.',
      )
    } finally {
      setStatusUpdatingApplicant(null)
    }
  }

  const confirmSkipRound = async () => {
    if (!skipCandidate) return
    const expectedStatus = currentCandidateStatus(skipCandidate)
    if (!expectedStatus || !isCandidateSkipRoundStatus(expectedStatus)) return
    setStatusUpdateError(null)
    setSkipRoundPending(true)
    try {
      const savedStatus = await skipHRApplicationRound(
        jobId,
        skipCandidate.name,
        expectedStatus,
      )
      setApplications((current) =>
        current.map((item) =>
          item.name === skipCandidate.name && item.job_id === jobId
            ? { ...item, custom_application_status: savedStatus }
            : item,
        ),
      )
      setSkipCandidate(null)
      setRefreshVersion((version) => version + 1)
    } catch (caught: unknown) {
      setStatusUpdateError(
        caught instanceof Error
          ? caught.message
          : 'The recruitment round could not be skipped.',
      )
    } finally {
      setSkipRoundPending(false)
    }
  }

  if (!authorized) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <ShieldCheck className="mx-auto text-amber-700" size={28} />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">HR access required</h1>
        <p className="mt-2 text-sm text-slate-600">
          Job details and applicant records are available only to authorized HR users.
        </p>
      </section>
    )
  }

  if (jobLoading && !job) {
    return (
      <div className="flex min-h-72 items-center justify-center gap-3 text-sm text-slate-500" role="status">
        <LoaderCircle className="animate-spin text-indigo-600" size={22} />
        Loading Frappe job details…
      </div>
    )
  }

  if (!job) {
    return (
      <section className="rounded-2xl border border-rose-200 bg-white p-6">
        <div role="alert" className="flex items-start gap-3 text-sm text-rose-800">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{jobError ?? 'The selected job opening could not be found.'}</span>
        </div>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => setRefreshVersion((version) => version + 1)}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
          >
            <RefreshCw size={15} /> Retry
          </button>
          <BackButton fallbackTo={from} label="Back to Recruitment" />
        </div>
      </section>
    )
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <BackButton fallbackTo={from} label="Back to Recruitment" />
        <button
          type="button"
          onClick={() => setRefreshVersion((version) => version + 1)}
          disabled={jobLoading || applicationsLoading}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 disabled:opacity-50"
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </header>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="relative overflow-hidden bg-gradient-to-br from-indigo-950 via-indigo-900 to-violet-900 px-6 py-7 text-white sm:px-8 sm:py-9">
          <div className="pointer-events-none absolute -right-10 -top-20 size-64 rounded-full bg-violet-400/20 blur-3xl" />
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <span className="inline-flex rounded-full bg-white/15 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide">
                {getPostingState(job)}
              </span>
              <h1 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">
                {job.job_title}
              </h1>
              <p className="mt-2 text-sm text-indigo-100">
                {job.company} · {job.designation} · Job ID {job.name}
              </p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold">
              <Users size={17} /> {applications.length} applied candidates
            </div>
          </div>
        </div>

        <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-7 xl:grid-cols-3">
          <JobFact icon={Building2} label="Department" value={job.department} />
          <JobFact icon={MapPin} label="Location" value={job.location} />
          <JobFact icon={BriefcaseBusiness} label="Employment type" value={job.employment_type} />
          <JobFact icon={BriefcaseBusiness} label="Salary" value={salaryLabel(job)} />
          <JobFact icon={Users} label="Vacancies" value={job.vacancies?.toString()} />
          <JobFact icon={CalendarDays} label="Application deadline" value={job.closes_on} />
        </div>
      </section>

      <PostingSection label="Job Description" value={sections?.description ?? ''} />

      <div className="grid gap-4 lg:grid-cols-2">
        <PostingSection label="Responsibilities" value={sections?.legacyResponsibilities ?? ''} />
        <PostingSection label="Required Skills" value={sections?.requiredSkills ?? ''} />
        <PostingSection label="Preferred Skills" value={sections?.preferredSkills ?? ''} />
        <PostingSection
          label="Qualifications"
          value={[sections?.educationRequirements, sections?.legacyQualifications].filter(Boolean).join('\n\n')}
        />
        <PostingSection label="Requirements" value={sections?.additionalRequirements ?? ''} />
      </div>

      {manualApplicationNotice && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          <span className="flex-1">{manualApplicationNotice}</span>
          <button
            type="button"
            onClick={() => setManualApplicationNotice(null)}
            aria-label="Dismiss candidate added notification"
            className="rounded-md p-1 hover:bg-emerald-100"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div
        className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
        role="tablist"
        aria-label="Filter applied candidates by recruitment stage"
      >
        {CANDIDATE_STAGES.map((stage) => {
          const active = selectedCandidateStage === stage.id
          return (
            <button
              key={stage.id}
              id={`candidate-stage-tab-${stage.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="job-candidate-stage-panel"
              onClick={() => setSelectedCandidateStage(stage.id)}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-xs font-semibold transition ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-700'
              }`}
            >
              {stage.label}
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {candidateStageCounts[stage.id]}
              </span>
            </button>
          )
        })}
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Applied Candidates</h2>
            <p className="mt-1 text-xs text-slate-500">
              Applications linked to Job Opening ID {job.name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {applicationsLoading && (
              <span className="inline-flex items-center gap-2 text-xs text-slate-500" role="status">
                <LoaderCircle size={15} className="animate-spin" /> Loading applications…
              </span>
            )}
            <button
              type="button"
              onClick={openManualApplication}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
            >
              <Plus size={16} aria-hidden="true" /> Add Candidate Manually
            </button>
          </div>
        </div>

        {statusUpdateError && (
          <div
            role="alert"
            className="mx-4 mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
          >
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{statusUpdateError}</span>
          </div>
        )}

        {applicationError && (
          <div role="alert" className="m-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
            <span className="flex-1">{applicationError}</span>
            <button
              type="button"
              onClick={() => setRefreshVersion((version) => version + 1)}
              className="font-semibold underline"
            >
              Retry
            </button>
          </div>
        )}
        {workflowError && !applicationError && (
          <p role="status" className="mx-4 mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
            AI score details are unavailable: {workflowError}
          </p>
        )}

        {!applicationsLoading && !applicationError && visibleApplications.length === 0 && (
          <div
            id="job-candidate-stage-panel"
            role="tabpanel"
            aria-labelledby={`candidate-stage-tab-${selectedCandidateStage}`}
            className="px-5 py-14 text-center"
          >
            <Users className="mx-auto text-indigo-500" size={25} />
            <h3 className="mt-3 text-sm font-semibold text-slate-800">
              No {CANDIDATE_STAGES.find((stage) => stage.id === selectedCandidateStage)?.label.toLocaleLowerCase()} for this job
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Candidates appear here when their Frappe application status matches this stage.
            </p>
          </div>
        )}

        {!applicationError && visibleApplications.length > 0 && (
          <div className="overflow-x-auto">
            <table
              id="job-candidate-stage-panel"
              role="tabpanel"
              aria-labelledby={`candidate-stage-tab-${selectedCandidateStage}`}
              className="w-full min-w-[1280px] text-left"
            >
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Candidate</th>
                  <th className="px-4 py-3">Email / mobile</th>
                  <th className="px-4 py-3">Education</th>
                  <th className="px-4 py-3">Experience</th>
                  <th className="px-4 py-3">Application date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Total score</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleApplications.map((application) => {
                  const workflow = workflowByApplicant.get(application.name)
                  const totalScore = workflow?.total_score
                  const nextStatus = nextCandidateStatus(application)
                  const statusLabel = applicationStatusLabel(applicationStatus(application))
                  return (
                    <tr key={application.name} className="hover:bg-slate-50/70">
                      <td className="px-4 py-4">
                        <button
                          type="button"
                          onClick={() => openCandidate(application)}
                          className="text-left text-sm font-semibold text-indigo-700 hover:text-indigo-900 hover:underline"
                        >
                          {application.applicant_name ?? 'Candidate name unavailable'}
                        </button>
                        <p className="mt-1 text-[10px] text-slate-400">{application.name}</p>
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">
                        <p>{application.email_id ?? 'Email unavailable'}</p>
                        <p className="mt-1">{application.phone_number ?? 'Mobile unavailable'}</p>
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">
                        {applicantEducation(application, workflow)}
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">
                        {applicantExperience(application, workflow)}
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">
                        {formatDate(application.custom_application_date ?? application.creation)}
                      </td>
                      <td className="px-4 py-4">
                        <label className="sr-only" htmlFor={`application-status-${application.name}`}>
                          Recruitment status for {application.applicant_name ?? application.name}
                        </label>
                        <div className="flex items-center gap-2">
                          <select
                            id={`application-status-${application.name}`}
                            value={statusLabel}
                            disabled={statusUpdatingApplicant === application.name}
                            onChange={(event) => {
                              const selectedStatus = event.target.value
                              if (isCandidateRecruitmentStatus(selectedStatus)) {
                                void changeCandidateStatus(
                                  application,
                                  selectedStatus,
                                )
                              }
                            }}
                            className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
                          >
                            {!CANDIDATE_STAGES.some(
                              (stage) =>
                                stage.status === statusLabel,
                            ) && (
                              <option value={statusLabel}>
                                {statusLabel}
                              </option>
                            )}
                            {CANDIDATE_STAGES.map((stage) => (
                              <option key={stage.status} value={stage.status}>
                                {stage.status}
                              </option>
                            ))}
                          </select>
                          {statusUpdatingApplicant === application.name && (
                            <LoaderCircle size={14} className="animate-spin text-indigo-600" aria-label="Saving status" />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-xs font-semibold text-slate-700">
                        {!workflow
                          ? 'No AI scores'
                          : totalScore === undefined || totalScore === null
                            ? 'No scored rounds'
                            : `${totalScore}%`}
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!nextStatus || statusUpdatingApplicant === application.name || skipRoundPending}
                          onClick={() => {
                            setStatusUpdateError(null)
                            setSkipCandidate(application)
                          }}
                          aria-label={`Skip one round for ${application.applicant_name ?? application.name}`}
                          title={nextStatus ? `Move to ${nextStatus}` : 'No later recruitment round'}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <SkipForward size={14} /> Skip Round
                        </button>
                        <button
                          type="button"
                          onClick={() => openCandidate(application)}
                          aria-label={`View profile for ${application.applicant_name ?? application.name}`}
                          className="grid size-9 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                        >
                          <Eye size={16} />
                        </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {manualApplicationOpen && job && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-6">
          <button
            type="button"
            aria-label="Close add candidate form"
            onClick={closeManualApplication}
            disabled={manualApplicationPending}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm disabled:cursor-wait"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-candidate-title"
            className="manual-candidate-dialog relative z-10 flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-7">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-indigo-600">
                  Recruitment · {job.name}
                </p>
                <h2 id="manual-candidate-title" className="mt-1 text-xl font-bold text-slate-900">
                  Add Candidate Manually
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Application will be linked to <span className="font-semibold">{job.job_title}</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={closeManualApplication}
                disabled={manualApplicationPending}
                aria-label="Close add candidate form"
                className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </header>
            <div className="app-scrollbar overflow-y-auto p-3 sm:p-6">
              <CandidateApplicationForm
                title={`Candidate details for ${job.job_title}`}
                description="Enter the candidate’s details. Required fields, consent, and resume are validated before saving."
                pending={manualApplicationPending}
                error={manualApplicationError}
                submitLabel="Add Candidate"
                consentText="I confirm the candidate has consented to the processing of their application information, including AI-assisted assessment, for recruitment purposes."
                onSubmit={addManualApplication}
                onCancel={closeManualApplication}
              />
            </div>
          </section>
        </div>
      )}

      {skipCandidate && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Cancel skip round"
            onClick={() => {
              if (!skipRoundPending) setSkipCandidate(null)
            }}
            disabled={skipRoundPending}
            className="absolute inset-0 bg-slate-950/55"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="skip-round-title"
            className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h2 id="skip-round-title" className="text-base font-bold text-slate-900">
              Skip one recruitment round?
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Move {skipCandidate.applicant_name ?? 'this candidate'} from{' '}
              <strong>{currentCandidateStatus(skipCandidate) ?? applicationStatus(skipCandidate)}</strong> to{' '}
              <strong>{nextCandidateStatus(skipCandidate) ?? 'the next stage'}</strong>.
              This change will be saved in Frappe and recorded in the HR audit trail.
            </p>
            {statusUpdateError && (
              <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                {statusUpdateError}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={skipRoundPending}
                onClick={() => setSkipCandidate(null)}
                className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!nextCandidateStatus(skipCandidate) || skipRoundPending}
                onClick={() => void confirmSkipRound()}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {skipRoundPending && <LoaderCircle size={15} className="animate-spin" />}
                Confirm Skip
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function JobFact({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Building2
  label: string
  value?: string
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-4">
      <Icon className="mt-0.5 shrink-0 text-indigo-600" size={17} />
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-slate-500">{label}</p>
        <p className="mt-1 break-words text-sm font-semibold text-slate-800">{value || 'Not provided'}</p>
      </div>
    </div>
  )
}

export default JobDetailsPage

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  AlertCircle,
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Check,
  CircleDollarSign,
  Clock3,
  Eye,
  LoaderCircle,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import BackButton from '../components/BackButton'
import { useAuth } from '../auth/useAuth'
import { generateJobDescription } from '../services/aiJobDescription'
import {
  AIRecruitmentApiError,
  fetchJobCriteria,
  saveJobCriteria,
  type JobCriteriaInput,
} from '../services/aiRecruitment'
import {
  createJobPosting,
  decodePostingDescription,
  deleteJobPosting,
  encodePostingDescription,
  fetchJobCloseWarning,
  fetchJobPosting,
  fetchJobPostingAnalytics,
  getPostingState,
  JobPostingApiError,
  updateJobPosting,
  type JobPosting,
  type PostingDescription,
  type PostingState,
} from '../services/jobPostings'

const HR_ROLES = ['HR Manager', 'HR User', 'System Manager']
const VERIFIED_JOB_LEVEL_OPTIONS = ['Intern', 'Junior', 'Mid', 'Senior', 'Lead']

function uniqueValues(values: Array<string | undefined>) {
  return [...new Set(values.filter((value): value is string => Boolean(value?.trim())))].sort()
}

type FormValues = PostingDescription & {
  job_title: string
  company: string
  designation: string
  department: string
  location: string
  employment_type: string
  work_mode: string
  job_level: string
  min_experience: string
  max_experience: string
  salary_min: string
  salary_max: string
  currency: string
  salary_per: 'Month' | 'Year'
  vacancies: string
  closes_on: string
  status: PostingState
  resumeThreshold: string
  aptitudePassingPercentage: string
  interviewPassingPercentage: string
  mcqQuestionCount: string
  codingQuestionCount: string
  enableResumeBasedInterview: boolean
  stronglyRecommended: string
  recommended: string
  furtherAssessment: string
}

const emptyForm = (): FormValues => ({
  job_title: '',
  company: '',
  designation: '',
  department: '',
  location: '',
  employment_type: '',
  work_mode: '',
  job_level: '',
  min_experience: '',
  max_experience: '',
  salary_min: '',
  salary_max: '',
  currency: '',
  salary_per: 'Year',
  vacancies: '',
  closes_on: '',
  status: 'Draft',
  description: '',
  requiredSkills: '',
  preferredSkills: '',
  educationRequirements: '',
  additionalRequirements: '',
  whatWeOffer: '',
  legacyResponsibilities: '',
  legacyQualifications: '',
  resumeThreshold: '85',
  aptitudePassingPercentage: '70',
  interviewPassingPercentage: '70',
  mcqQuestionCount: '20',
  codingQuestionCount: '2',
  enableResumeBasedInterview: true,
  stronglyRecommended: '90',
  recommended: '75',
  furtherAssessment: '60',
})

function formatDate(value?: string) {
  if (!value) return 'Not posted'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function formFromJob(job: JobPosting): FormValues {
  const sections = decodePostingDescription(job.description)
  return {
    ...emptyForm(),
    ...sections,
    job_title: job.job_title ?? '',
    company: job.company ?? '',
    designation: job.designation ?? '',
    department: job.department ?? '',
    location: job.location ?? '',
    employment_type: job.employment_type ?? '',
    work_mode: job.custom_work_mode ?? '',
    job_level: job.custom_job_level ?? '',
    min_experience: job.custom_min_experience?.toString() ?? '',
    max_experience: job.custom_max_experience?.toString() ?? '',
    salary_min: job.lower_range?.toString() ?? '',
    salary_max: job.upper_range?.toString() ?? '',
    currency: job.currency ?? '',
    salary_per: job.salary_per ?? 'Year',
    vacancies: job.vacancies?.toString() ?? '',
    closes_on: job.closes_on?.slice(0, 10) ?? '',
    status: getPostingState(job),
  }
}

function formWithCriteria(
  form: FormValues,
  criteria: Awaited<ReturnType<typeof fetchJobCriteria>>,
): FormValues {
  return {
    ...form,
    requiredSkills: criteria.required_skills.join('\n'),
    min_experience:
      criteria.minimum_experience_years?.toString() ?? form.min_experience,
    educationRequirements: criteria.required_education ?? form.educationRequirements,
    resumeThreshold: criteria.resume_score_threshold.toString(),
    aptitudePassingPercentage: criteria.aptitude_passing_percentage.toString(),
    interviewPassingPercentage: criteria.interview_passing_percentage.toString(),
    mcqQuestionCount: criteria.mcq_question_count.toString(),
    codingQuestionCount: criteria.coding_question_count.toString(),
    enableResumeBasedInterview: criteria.enable_resume_based_interview,
    stronglyRecommended:
      criteria.final_recommendation_thresholds.strongly_recommended.toString(),
    recommended: criteria.final_recommendation_thresholds.recommended.toString(),
    furtherAssessment:
      criteria.final_recommendation_thresholds.further_assessment.toString(),
  }
}

function criteriaInputFromForm(form: FormValues): JobCriteriaInput {
  const requiredSkills = [...new Set(
    form.requiredSkills
      .split(/[\n,]/)
      .map((skill) => skill.trim())
      .filter(Boolean),
  )]
  if (requiredSkills.length === 0) {
    throw new Error('Add at least one required skill before saving the job.')
  }
  const parseInteger = (
    value: string,
    label: string,
    minimum: number,
    maximum: number,
  ) => {
    const parsed = Number(value)
    if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
      throw new Error(`${label} must be a whole number between ${minimum} and ${maximum}.`)
    }
    return parsed
  }
  const stronglyRecommended = parseInteger(
    form.stronglyRecommended,
    'Strongly Recommended threshold',
    0,
    100,
  )
  const recommended = parseInteger(form.recommended, 'Recommended threshold', 0, 100)
  const furtherAssessment = parseInteger(
    form.furtherAssessment,
    'Further Assessment threshold',
    0,
    100,
  )
  if (!(stronglyRecommended > recommended && recommended > furtherAssessment)) {
    throw new Error(
      'Recommendation thresholds must descend from Strongly Recommended to Further Assessment.',
    )
  }
  const minimumExperience = form.min_experience.trim()
    ? Number(form.min_experience)
    : null
  if (
    minimumExperience !== null &&
    (!Number.isFinite(minimumExperience) ||
      minimumExperience < 0 ||
      minimumExperience > 60)
  ) {
    throw new Error('Minimum experience must be between 0 and 60 years.')
  }
  return {
    required_skills: requiredSkills,
    minimum_experience_years: minimumExperience,
    required_education: form.educationRequirements.trim() || null,
    resume_score_threshold: parseInteger(form.resumeThreshold, 'Resume threshold', 0, 100),
    aptitude_passing_percentage: parseInteger(
      form.aptitudePassingPercentage,
      'Online assessment passing percentage',
      0,
      100,
    ),
    interview_passing_percentage: parseInteger(
      form.interviewPassingPercentage,
      'AI interview passing percentage',
      0,
      100,
    ),
    mcq_question_count: parseInteger(form.mcqQuestionCount, 'MCQ question count', 1, 50),
    coding_question_count: parseInteger(
      form.codingQuestionCount,
      'Coding question count',
      1,
      10,
    ),
    coding_language: 'Python',
    enable_resume_based_interview: form.enableResumeBasedInterview,
    final_recommendation_thresholds: {
      strongly_recommended: stronglyRecommended,
      recommended,
      further_assessment: furtherAssessment,
    },
  }
}

function statusClasses(status: PostingState) {
  if (status === 'Published') return 'bg-emerald-50 text-emerald-700 ring-emerald-200'
  if (status === 'Closed') return 'bg-slate-100 text-slate-600 ring-slate-200'
  return 'bg-amber-50 text-amber-700 ring-amber-200'
}

function JobOpeningsPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { session } = useAuth()
  const canManage = Boolean(session?.roles.some((role) => HR_ROLES.includes(role)))
  const [jobs, setJobs] = useState<JobPosting[]>([])
  const [totalApplicants, setTotalApplicants] = useState(0)
  const [jobsInInterviewStage, setJobsInInterviewStage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [locationFilter, setLocationFilter] = useState('')
  const [modal, setModal] = useState<'view' | 'edit' | 'create' | null>(null)
  const [selectedJob, setSelectedJob] = useState<JobPosting | null>(null)
  const [pendingJobId, setPendingJobId] = useState<string | null>(null)
  const [form, setForm] = useState<FormValues>(emptyForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [formNotice, setFormNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [loadingJob, setLoadingJob] = useState<string | null>(null)
  const [closingJob, setClosingJob] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [aiNotice, setAiNotice] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const [generatingJd, setGeneratingJd] = useState(false)

  useEffect(() => {
    if (!canManage) return

    let active = true
    fetchJobPostingAnalytics()
      .then((analytics) => {
        if (!active) return
        setJobs(analytics.jobs)
        setTotalApplicants(analytics.totalApplicants)
        setJobsInInterviewStage(analytics.jobsInInterviewStage)
      })
      .catch((caught: unknown) => {
        if (!active) return
        setJobs([])
        setError(
          caught instanceof JobPostingApiError
            ? caught.message
            : 'Job posting data is temporarily unavailable.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [canManage, reload])

  const locations = useMemo(
    () => uniqueValues(jobs.map((job) => job.location)),
    [jobs],
  )
  const departments = useMemo(() => uniqueValues(jobs.map((job) => job.department)), [jobs])
  const companies = useMemo(() => uniqueValues(jobs.map((job) => job.company)), [jobs])
  const designations = useMemo(() => uniqueValues(jobs.map((job) => job.designation)), [jobs])
  const employmentTypes = useMemo(() => uniqueValues(jobs.map((job) => job.employment_type)), [jobs])
  const currencies = useMemo(() => uniqueValues(jobs.map((job) => job.currency)), [jobs])
  const filteredJobs = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return jobs.filter((job) => {
      const state = getPostingState(job)
      const searchable = `${job.job_title} ${job.department ?? ''} ${job.location ?? ''}`.toLocaleLowerCase()
      return (
        (!query || searchable.includes(query)) &&
        (!statusFilter || state === statusFilter) &&
        (!locationFilter || job.location === locationFilter)
      )
    })
  }, [jobs, locationFilter, search, statusFilter])

  const activeJobs = jobs.filter((job) => getPostingState(job) === 'Published').length

  const refresh = () => {
    setLoading(true)
    setError(null)
    setReload((value) => value + 1)
  }

  const openNewPosting = () => {
    setSelectedJob(null)
    setPendingJobId(null)
    setForm(emptyForm())
    setFormError(null)
    setFormNotice(null)
    setAiNotice(null)
    setPreviewOpen(false)
    setModal('create')
  }

  const openJob = async (job: JobPosting, mode: 'view' | 'edit') => {
    if (mode === 'view') {
      navigate(`/recruitment/jobs/${encodeURIComponent(job.name)}`, {
        state: { from: `${location.pathname}${location.search}` },
      })
      return
    }
    setPendingJobId(null)
    setLoadingJob(job.name)
    setFormError(null)
    setPreviewOpen(false)
    setAiNotice(null)
    try {
      const fullJob = await fetchJobPosting(job.name)
      setSelectedJob(fullJob)
      if (mode === 'edit') {
        let jobForm = formFromJob(fullJob)
        try {
          jobForm = formWithCriteria(jobForm, await fetchJobCriteria(fullJob.name))
        } catch (caught: unknown) {
          if (!(caught instanceof AIRecruitmentApiError) || caught.status !== 404) {
            throw caught
          }
        }
        setForm(jobForm)
      }
      setModal(mode)
    } catch (caught: unknown) {
      const message = caught instanceof JobPostingApiError ||
        caught instanceof AIRecruitmentApiError
          ? caught.message
          : 'Unable to load the selected job opening.'
      setError(message)
    } finally {
      setLoadingJob(null)
    }
  }

  const closeModal = () => {
    if (submitting) return
    setModal(null)
    setSelectedJob(null)
    setPendingJobId(null)
    setFormError(null)
    setPreviewOpen(false)
    setAiNotice(null)
  }

  const updateForm = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const generateJd = async () => {
    setAiNotice(null)
    if (!form.job_title.trim() || !form.job_level) {
      setAiNotice({
        kind: 'error',
        message: 'Enter a Job Title and select a Job Level before generating.',
      })
      return
    }

    const parseExperience = (value: string, label: string) => {
      if (!value) return null
      const parsed = Number(value)
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`${label} must be a non-negative whole number.`)
      }
      return parsed
    }

    setGeneratingJd(true)
    try {
      const minimumExperience = parseExperience(
        form.min_experience,
        'Minimum experience',
      )
      const maximumExperience = parseExperience(
        form.max_experience,
        'Maximum experience',
      )
      if (
        minimumExperience !== null &&
        maximumExperience !== null &&
        minimumExperience > maximumExperience
      ) {
        throw new Error('Minimum experience cannot exceed maximum experience.')
      }

      const salaryRange = form.salary_min || form.salary_max
        ? `${form.currency} ${form.salary_min || '—'} - ${form.salary_max || '—'} / ${form.salary_per}`
        : ''
      const description = await generateJobDescription({
        job_title: form.job_title.trim(),
        department: form.department,
        designation: form.designation,
        job_level: form.job_level,
        location: form.location,
        employment_type: form.employment_type,
        minimum_experience: minimumExperience,
        maximum_experience: maximumExperience,
        required_skills: form.requiredSkills,
        preferred_skills: form.preferredSkills,
        education_requirements: form.educationRequirements,
        salary_range: salaryRange,
        additional_requirements: form.additionalRequirements,
        approved_what_we_offer: form.whatWeOffer,
      })
      setForm((current) => ({ ...current, description }))
      setAiNotice({
        kind: 'success',
        message: 'JD generated. Review and edit it before saving or publishing.',
      })
    } catch (caught: unknown) {
      setAiNotice({
        kind: 'error',
        message: caught instanceof Error
          ? caught.message
          : 'The job description could not be generated. Please try again.',
      })
    } finally {
      setGeneratingJd(false)
    }
  }

  const prepareInput = (state: PostingState) => {
    const minExperience = form.min_experience ? Number(form.min_experience) : undefined
    const maxExperience = form.max_experience ? Number(form.max_experience) : undefined
    const lowerRange = form.salary_min ? Number(form.salary_min) : undefined
    const upperRange = form.salary_max ? Number(form.salary_max) : undefined
    const vacancies = form.vacancies ? Number(form.vacancies) : undefined

    if (!form.job_title.trim() || !form.company || !form.designation || !form.job_level) {
      throw new Error('Job title, company, designation, and job level are required.')
    }
    if (state === 'Published' && !form.description.trim()) {
      throw new Error('A job description is required before publishing.')
    }
    if (
      minExperience !== undefined &&
      maxExperience !== undefined &&
      minExperience > maxExperience
    ) {
      throw new Error('Minimum experience cannot exceed maximum experience.')
    }
    if (lowerRange !== undefined && upperRange !== undefined && lowerRange > upperRange) {
      throw new Error('The minimum salary cannot exceed the maximum salary.')
    }
    if ((lowerRange !== undefined || upperRange !== undefined) && !form.currency) {
      throw new Error('Select a currency for the salary range.')
    }

    return {
      job_title: form.job_title.trim(),
      company: form.company,
      designation: form.designation,
      department: form.department || undefined,
      location: form.location || undefined,
      employment_type: form.employment_type || undefined,
      closes_on: form.closes_on || undefined,
      description: encodePostingDescription(form),
      publish: state === 'Published',
      status: state === 'Closed' ? 'Closed' as const : 'Open' as const,
      custom_job_level: form.job_level,
      custom_work_mode: form.work_mode || undefined,
      custom_min_experience: minExperience,
      custom_max_experience: maxExperience,
      salary_per: lowerRange !== undefined || upperRange !== undefined ? form.salary_per : undefined,
      currency: form.currency || undefined,
      lower_range: lowerRange,
      upper_range: upperRange,
      publish_salary_range: false,
      vacancies,
    }
  }

  const savePosting = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setFormError(null)
    setFormNotice(null)
    let createdDraftId: string | null = null

    try {
      const submitter = event.nativeEvent instanceof SubmitEvent
        ? event.nativeEvent.submitter
        : null
      const saveJd = submitter instanceof HTMLButtonElement &&
        submitter.dataset.action === 'save-jd'
      const requestedState = saveJd
        ? modal === 'create' ? 'Draft' : form.status
        : submitter instanceof HTMLButtonElement && submitter.value
          ? submitter.value as PostingState
          : form.status
      const input = prepareInput(requestedState)
      const criteria = criteriaInputFromForm(form)

      if (
        requestedState === 'Closed' &&
        selectedJob &&
        getPostingState(selectedJob) !== 'Closed'
      ) {
        const warning = await fetchJobCloseWarning(selectedJob.name)
        const message = warning
          ? `${warning}\n\nClose this job posting?`
          : 'Close this job posting? Candidates will no longer be able to apply.'
        if (!window.confirm(message)) {
          setSubmitting(false)
          return
        }
      }

      let savedName: string
      if (modal === 'edit' && selectedJob) {
        savedName = selectedJob.name
        await saveJobCriteria(savedName, criteria)
        await updateJobPosting(savedName, {
          ...input,
          publish: false,
          status: 'Open',
        })
        if (requestedState !== 'Draft' && requestedState !== 'Closed') {
          await updateJobPosting(savedName, input)
        } else if (requestedState === 'Closed') {
          await updateJobPosting(savedName, input)
        }
        setFormNotice(
          saveJd
            ? `Job description saved to ${savedName}.`
            : `Job posting updated: ${savedName}.`,
        )
      } else {
        savedName = pendingJobId ?? await createJobPosting({
          ...input,
          publish: false,
          status: 'Open',
        })
        if (!pendingJobId) {
          createdDraftId = savedName
          setPendingJobId(savedName)
        }
        await saveJobCriteria(savedName, criteria)
        if (requestedState !== 'Draft' || pendingJobId !== null) {
          await updateJobPosting(savedName, input)
        }
        setPendingJobId(null)
        setFormNotice(
          requestedState === 'Published'
            ? `Job published: ${savedName}.`
            : saveJd
              ? `Job description saved as draft: ${savedName}.`
              : `Job posting saved as draft: ${savedName}.`,
        )
      }
      setModal(null)
      refresh()
    } catch (caught: unknown) {
      const errorMessage = caught instanceof Error
        ? caught.message
        : 'The job posting could not be saved.'
      setFormError(
        createdDraftId
          ? `Draft ${createdDraftId} was saved, but its criteria or final job update failed. Retry to finish saving without creating another job. ${errorMessage}`
          : errorMessage,
      )
    } finally {
      setSubmitting(false)
    }
  }

  const closeJob = async (job: JobPosting) => {
    if (closingJob) return
    setClosingJob(job.name)
    setError(null)
    try {
      const warning = await fetchJobCloseWarning(job.name)
      const message = warning
        ? `${warning}\n\nClose "${job.job_title}"?`
        : `Close "${job.job_title}"? Candidates will no longer be able to apply.`
      if (!window.confirm(message)) return
      await updateJobPosting(job.name, { status: 'Closed', publish: false })
      refresh()
    } catch (caught: unknown) {
      setError(
        caught instanceof JobPostingApiError
          ? caught.message
          : 'The job could not be closed.',
      )
    } finally {
      setClosingJob(null)
    }
  }

  const deleteJob = async (job: JobPosting) => {
    if (job.applicant_count !== 0 || !window.confirm(
      `Permanently delete "${job.job_title}"? This cannot be undone.`,
    )) return
    try {
      await deleteJobPosting(job.name)
      refresh()
    } catch (caught: unknown) {
      setError(
        caught instanceof JobPostingApiError
          ? caught.message
          : 'The job could not be deleted.',
      )
    }
  }

  if (!canManage) {
    return (
      <section className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <AlertCircle size={28} className="text-rose-500" />
        <h2 className="mt-3 text-lg font-bold text-slate-900">HR access required</h2>
        <p className="mt-1 max-w-md text-sm text-slate-500">
          Job posting management is available only to authorized HR users.
        </p>
      </section>
    )
  }

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white px-5 py-6 shadow-[0_8px_28px_rgba(27,39,94,0.045)] sm:px-7 sm:py-7">
        <div className="pointer-events-none absolute -right-10 -top-20 size-64 rounded-full bg-indigo-100/70 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-3">
            <BackButton
              fallbackTo="/hr-dashboard"
            />
            <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-indigo-50/80 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.13em] text-indigo-700">
              <BriefcaseBusiness size={12} /> Recruitment
            </span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-950 sm:text-[28px]">
              Job Postings
            </h1>
            <p className="mt-1.5 max-w-xl text-xs leading-5 text-slate-500 sm:text-sm">
              Create and manage Frappe Job Openings. Only published, open postings appear on Careers.
            </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-60"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button
              type="button"
              onClick={openNewPosting}
              disabled={loading}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-xs font-semibold text-white shadow-md shadow-indigo-200 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus size={15} /> New Job Posting
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle size={17} className="mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X size={16} />
          </button>
        </div>
      )}

      {formNotice && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Check size={17} /> {formNotice}
          <button type="button" onClick={() => setFormNotice(null)} className="ml-auto" aria-label="Dismiss notice">
            <X size={16} />
          </button>
        </div>
      )}

      <section aria-label="Job posting statistics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Total Postings', value: jobs.length, description: 'All saved job openings', icon: BriefcaseBusiness, color: 'text-indigo-600 bg-indigo-50' },
          { label: 'Active Jobs', value: activeJobs, description: 'Published and accepting applications', icon: Check, color: 'text-emerald-600 bg-emerald-50' },
          { label: 'Total Applicants', value: totalApplicants, description: 'Applications linked to these jobs', icon: Users, color: 'text-violet-600 bg-violet-50' },
          { label: 'Jobs in Interview Stage', value: jobsInInterviewStage, description: 'Postings with interviewed candidates', icon: Clock3, color: 'text-amber-600 bg-amber-50' },
        ].map((stat) => (
          <article key={stat.label} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_15px_rgba(15,23,42,0.035)]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500">{stat.label}</span>
              <span className={`grid size-9 place-items-center rounded-xl ${stat.color}`}><stat.icon size={17} /></span>
            </div>
            <p className="mt-3 text-2xl font-bold tracking-tight text-slate-950">
              {loading
                ? <span className="inline-block h-7 w-10 animate-pulse rounded bg-slate-100" />
                : error
                  ? '—'
                  : stat.value.toLocaleString()}
            </p>
            <p className="mt-1 text-[10px] text-slate-400">{stat.description}</p>
          </article>
        ))}
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_3px_15px_rgba(15,23,42,0.035)] sm:p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(230px,1fr)_minmax(160px,0.65fr)_minmax(160px,0.65fr)]">
          <label className="relative block">
            <span className="sr-only">Search title, department, or location</span>
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, department, location..."
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-3 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            />
          </label>
          <label>
            <span className="sr-only">Filter by posting status</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 text-xs text-slate-700 outline-none focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            >
              <option value="">All statuses</option>
              <option value="Draft">Draft</option>
              <option value="Published">Published</option>
              <option value="Closed">Closed</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Filter by location</span>
            <select
              value={locationFilter}
              onChange={(event) => setLocationFilter(event.target.value)}
              disabled={locations.length === 0}
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 text-xs text-slate-700 outline-none disabled:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            >
              <option value="">{locations.length ? 'All locations' : 'No locations available'}</option>
              {locations.map((location) => <option key={location} value={location}>{location}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_3px_15px_rgba(15,23,42,0.035)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div>
            <h2 className="text-sm font-bold text-slate-900">All job postings</h2>
            <p className="mt-1 text-[10px] text-slate-400">
              {loading ? 'Loading live Frappe records...' : `Showing ${filteredJobs.length} of ${jobs.length} postings`}
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full bg-slate-50 px-2.5 py-1 text-[9px] font-semibold text-slate-600">
            <span className="size-1.5 rounded-full bg-emerald-500" /> Frappe HR
          </span>
        </div>

        {loading && (
          <div className="flex min-h-56 flex-col items-center justify-center text-slate-500" role="status">
            <LoaderCircle size={23} className="animate-spin text-indigo-600" />
            <p className="mt-3 text-xs font-semibold">Loading job postings</p>
            <p className="mt-1 text-[10px] text-slate-400">Reading authorized HR records and pipeline metrics.</p>
          </div>
        )}
        {!loading && !error && jobs.length === 0 && (
          <div className="flex min-h-56 flex-col items-center justify-center px-5 text-center">
            <BriefcaseBusiness size={25} className="text-indigo-500" />
            <h3 className="mt-3 text-sm font-bold text-slate-800">No job postings yet</h3>
            <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">Create a draft or publish an opening to start building your recruitment pipeline.</p>
            <button type="button" onClick={openNewPosting} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700">
              <Plus size={14} /> Create a posting
            </button>
          </div>
        )}
        {!loading && jobs.length > 0 && filteredJobs.length === 0 && (
          <div className="flex min-h-48 flex-col items-center justify-center px-5 text-center">
            <Search size={22} className="text-slate-400" />
            <h3 className="mt-3 text-sm font-bold text-slate-800">No matching postings</h3>
            <p className="mt-1 text-xs text-slate-500">Try another search or filter.</p>
          </div>
        )}
        {!loading && filteredJobs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left">
              <thead className="bg-slate-50/70 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-3">Job title</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Applicants</th>
                  <th className="px-4 py-3">Posting date</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJobs.map((job) => {
                  const state = getPostingState(job)
                  return (
                    <tr key={job.name} className="transition hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <div className="flex items-start gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><BriefcaseBusiness size={16} /></span>
                          <div className="min-w-0">
                            <p className="max-w-[250px] truncate text-xs font-bold text-slate-800">{job.job_title}</p>
                            <p className="mt-1 max-w-[250px] truncate text-[10px] text-slate-400">{job.location || job.company}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">{job.department || '—'}</td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[9px] font-semibold ring-1 ring-inset ${statusClasses(state)}`}>{state}</span>
                      </td>
                      <td className="px-4 py-4 text-xs font-semibold text-slate-700">{job.applicant_count?.toLocaleString() ?? '—'}</td>
                      <td className="px-4 py-4 text-xs text-slate-500">{formatDate(job.posted_on)}</td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openJob(job, 'view')}
                            disabled={loadingJob === job.name}
                            aria-label={`View ${job.job_title}`}
                            className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-50"
                          >
                            {loadingJob === job.name ? <LoaderCircle size={14} className="animate-spin" /> : <Eye size={14} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void openJob(job, 'edit')}
                            disabled={loadingJob === job.name}
                            aria-label={`Edit ${job.job_title}`}
                            className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-50"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void closeJob(job)}
                            disabled={state === 'Closed' || closingJob === job.name}
                            aria-label={`Close ${job.job_title}`}
                            className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-rose-200 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {closingJob === job.name ? <LoaderCircle size={14} className="animate-spin" /> : <X size={14} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteJob(job)}
                            disabled={job.applicant_count !== 0}
                            title={job.applicant_count === 0 ? 'Delete posting' : 'Postings with applications cannot be deleted'}
                            aria-label={`Delete ${job.job_title}`}
                            className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-rose-200 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 size={14} />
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

      {modal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-[2px] sm:p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="job-modal-title"
            className="max-h-[94vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur sm:px-6">
              <div>
                <h2 id="job-modal-title" className="text-base font-bold text-slate-900">
                  {modal === 'create' ? 'Create New Job' : modal === 'edit' ? 'Edit Job Posting' : 'Job Details'}
                </h2>
                <p className="mt-1 text-[10px] text-slate-500">Changes are saved to the Frappe Job Opening record.</p>
              </div>
              <button type="button" onClick={closeModal} disabled={submitting} aria-label="Close dialog" className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>

            {modal === 'view' && selectedJob ? (
              <div className="space-y-5 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-[9px] font-semibold ring-1 ring-inset ${statusClasses(getPostingState(selectedJob))}`}>{getPostingState(selectedJob)}</span>
                    <h3 className="mt-3 text-xl font-bold text-slate-950">{selectedJob.job_title}</h3>
                    <p className="mt-1 text-xs text-slate-500">{selectedJob.company} · {selectedJob.designation}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openJob(selectedJob, 'edit')}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-indigo-200 hover:text-indigo-700"
                  >
                    <Pencil size={14} /> Edit
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Detail icon={Building2} label="Department" value={selectedJob.department} />
                  <Detail icon={MapPin} label="Location" value={selectedJob.location} />
                  <Detail icon={Clock3} label="Employment type" value={selectedJob.employment_type} />
                  <Detail icon={Users} label="Vacancies" value={selectedJob.vacancies?.toString()} />
                  <Detail icon={CalendarDays} label="Application deadline" value={selectedJob.closes_on} />
                  <Detail icon={CircleDollarSign} label="Salary range" value={salaryLabel(selectedJob)} />
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <h4 className="text-xs font-bold text-slate-800">Job description</h4>
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-slate-600">{selectedJob.description || 'No description provided.'}</p>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void closeJob(selectedJob)}
                    disabled={getPostingState(selectedJob) === 'Closed' || closingJob === selectedJob.name}
                    className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    Close Job <X size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={savePosting} className="space-y-6 p-5 sm:p-6">
                {formError && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
                    <AlertCircle size={15} className="mt-0.5 shrink-0" /> {formError}
                  </div>
                )}
                <datalist id="job-departments">{departments.map((item) => <option key={item} value={item} />)}</datalist>
                <datalist id="job-companies">{companies.map((item) => <option key={item} value={item} />)}</datalist>
                <datalist id="job-designations">{designations.map((item) => <option key={item} value={item} />)}</datalist>
                <datalist id="job-locations">{locations.map((item) => <option key={item} value={item} />)}</datalist>
                <datalist id="job-employment-types">{employmentTypes.map((item) => <option key={item} value={item} />)}</datalist>
                <datalist id="job-currencies">{currencies.map((item) => <option key={item} value={item} />)}</datalist>

                <section className="space-y-4">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Job Details</h3>
                    <p className="mt-1 text-[10px] text-slate-400">Link fields suggest values from existing postings. Frappe validates each selected or entered value.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField label="Job Title" required>
                    <input value={form.job_title} onChange={(event) => updateForm('job_title', event.target.value)} required maxLength={140} className={inputClass} />
                  </FormField>
                  <FormDatalist label="Department" value={form.department} listId="job-departments" onChange={(value) => updateForm('department', value)} />
                  <FormDatalist label="Company" value={form.company} listId="job-companies" required onChange={(value) => updateForm('company', value)} />
                  <FormDatalist label="Designation" value={form.designation} listId="job-designations" required onChange={(value) => updateForm('designation', value)} />
                  <FormSelect label="Job Level" value={form.job_level} options={VERIFIED_JOB_LEVEL_OPTIONS} required onChange={(value) => updateForm('job_level', value)} />
                  <FormDatalist label="Location" value={form.location} listId="job-locations" onChange={(value) => updateForm('location', value)} />
                  <FormDatalist label="Employment Type" value={form.employment_type} listId="job-employment-types" onChange={(value) => updateForm('employment_type', value)} />
                  <FormField label="Minimum Experience (years)">
                    <input type="number" min="0" step="1" value={form.min_experience} onChange={(event) => updateForm('min_experience', event.target.value)} className={inputClass} />
                  </FormField>
                  <FormField label="Maximum Experience (years)">
                    <input type="number" min="0" step="1" value={form.max_experience} onChange={(event) => updateForm('max_experience', event.target.value)} className={inputClass} />
                  </FormField>
                  </div>
                </section>

                <section className="grid gap-4 rounded-xl border border-slate-100 bg-slate-50/50 p-4 sm:grid-cols-2">
                  <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500 sm:col-span-2">Salary Range</h3>
                  <FormField label="Minimum">
                    <input type="number" min="0" step="0.01" value={form.salary_min} onChange={(event) => updateForm('salary_min', event.target.value)} className={inputClass} />
                  </FormField>
                  <FormField label="Maximum">
                    <input type="number" min="0" step="0.01" value={form.salary_max} onChange={(event) => updateForm('salary_max', event.target.value)} className={inputClass} />
                  </FormField>
                  <FormDatalist label="Currency" value={form.currency} listId="job-currencies" onChange={(value) => updateForm('currency', value)} />
                  <FormSelect label="Period" value={form.salary_per} options={['Month', 'Year']} onChange={(value) => updateForm('salary_per', value as FormValues['salary_per'])} />
                </section>

                <section className="grid gap-4 md:grid-cols-2">
                  <FormField label="Required Skills">
                    <textarea rows={4} value={form.requiredSkills} onChange={(event) => updateForm('requiredSkills', event.target.value)} className={`${inputClass} min-h-24 resize-y py-2.5`} />
                  </FormField>
                  <FormField label="Preferred Skills">
                    <textarea rows={4} value={form.preferredSkills} onChange={(event) => updateForm('preferredSkills', event.target.value)} className={`${inputClass} min-h-24 resize-y py-2.5`} />
                  </FormField>
                  <FormField label="Education Requirements">
                    <textarea rows={4} value={form.educationRequirements} onChange={(event) => updateForm('educationRequirements', event.target.value)} className={`${inputClass} min-h-24 resize-y py-2.5`} />
                  </FormField>
                  <FormField label="Responsibilities">
                    <textarea rows={4} value={form.legacyResponsibilities} onChange={(event) => updateForm('legacyResponsibilities', event.target.value)} className={`${inputClass} min-h-24 resize-y py-2.5`} />
                  </FormField>
                  <FormField label="Additional Requirements">
                    <textarea rows={4} value={form.additionalRequirements} onChange={(event) => updateForm('additionalRequirements', event.target.value)} className={`${inputClass} min-h-24 resize-y py-2.5`} />
                  </FormField>
                  <FormField label="Approved What We Offer">
                    <textarea rows={4} value={form.whatWeOffer} onChange={(event) => updateForm('whatWeOffer', event.target.value)} className={`${inputClass} min-h-24 resize-y py-2.5`} />
                  </FormField>
                </section>

                <section className="space-y-4 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 sm:p-5">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      AI Recruitment &amp; Assessment Configuration
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      These settings are saved in PostgreSQL for this job and applied by the backend to its candidates.
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Resume Matching Threshold (%)" required>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        required
                        value={form.resumeThreshold}
                        onChange={(event) => updateForm('resumeThreshold', event.target.value)}
                        className={inputClass}
                      />
                    </FormField>
                    <FormField label="Online Assessment Passing Percentage" required>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        required
                        value={form.aptitudePassingPercentage}
                        onChange={(event) => updateForm('aptitudePassingPercentage', event.target.value)}
                        className={inputClass}
                      />
                    </FormField>
                    <FormField label="AI Interview Passing Percentage" required>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        required
                        value={form.interviewPassingPercentage}
                        onChange={(event) => updateForm('interviewPassingPercentage', event.target.value)}
                        className={inputClass}
                      />
                    </FormField>
                    <FormField label="Number of MCQ Questions" required>
                      <input
                        type="number"
                        min="1"
                        max="50"
                        step="1"
                        required
                        value={form.mcqQuestionCount}
                        onChange={(event) => updateForm('mcqQuestionCount', event.target.value)}
                        className={inputClass}
                      />
                    </FormField>
                    <FormField label="Number of Coding Questions" required>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        step="1"
                        required
                        value={form.codingQuestionCount}
                        onChange={(event) => updateForm('codingQuestionCount', event.target.value)}
                        className={inputClass}
                      />
                    </FormField>
                    <FormField label="Coding Language">
                      <input value="Python" readOnly className={`${inputClass} bg-slate-50 text-slate-600`} />
                    </FormField>
                  </div>
                  <label className="flex items-start gap-3 rounded-xl border border-white bg-white/80 p-3 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.enableResumeBasedInterview}
                      onChange={(event) => updateForm('enableResumeBasedInterview', event.target.checked)}
                      className="mt-0.5 size-4 accent-indigo-600"
                    />
                    <span>
                      <span className="font-semibold">Enable resume-based AI interview</span>
                      <span className="mt-1 block text-slate-500">
                        Interview questions will use the candidate&apos;s uploaded resume, projects, and this job&apos;s description.
                      </span>
                    </span>
                  </label>
                  <fieldset className="rounded-xl border border-white bg-white/80 p-3">
                    <legend className="px-1 text-xs font-semibold text-slate-700">Final recommendation thresholds</legend>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {([
                        ['stronglyRecommended', 'Strongly Recommended'],
                        ['recommended', 'Recommended'],
                        ['furtherAssessment', 'Further Assessment'],
                      ] as const).map(([field, label]) => (
                        <FormField key={field} label={label} required>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="1"
                            required
                            value={form[field]}
                            onChange={(event) => updateForm(field, event.target.value)}
                            className={inputClass}
                          />
                        </FormField>
                      ))}
                    </div>
                  </fieldset>
                </section>

                <section className="space-y-3 rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-slate-600">Job Description</h3>
                      <p className="mt-1 text-[10px] text-slate-400">Describe the role and its impact.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void generateJd()}
                      disabled={generatingJd || submitting}
                      aria-busy={generatingJd}
                      className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      {generatingJd
                        ? <LoaderCircle size={14} className="animate-spin" />
                        : <Sparkles size={14} />}
                      {generatingJd ? 'Generating JD...' : 'AI Generate JD'}
                    </button>
                  </div>
                  {aiNotice && (
                    <p
                      className={`rounded-lg border px-3 py-2 text-[10px] ${
                        aiNotice.kind === 'success'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-rose-200 bg-rose-50 text-rose-800'
                      }`}
                      role={aiNotice.kind === 'success' ? 'status' : 'alert'}
                    >
                      {aiNotice.message}
                    </p>
                  )}
                  <textarea rows={7} value={form.description} onChange={(event) => updateForm('description', event.target.value)} className={`${inputClass} mt-0 min-h-40 resize-y py-2.5`} />
                  <p className="text-[10px] leading-5 text-slate-400">Structured fields above are appended to this description because the verified Job Opening DocType has no dedicated columns for them.</p>
                </section>

                <details className="rounded-xl border border-slate-100 p-4">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-600">Additional posting details</summary>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Number of Vacancies">
                      <input type="number" min="0" step="1" value={form.vacancies} onChange={(event) => updateForm('vacancies', event.target.value)} className={inputClass} />
                    </FormField>
                    <FormField label="Application Deadline">
                      <input type="date" value={form.closes_on} onChange={(event) => updateForm('closes_on', event.target.value)} className={inputClass} />
                    </FormField>
                    <FormSelect label="Work Mode" value={form.work_mode} options={['Onsite', 'Hybrid', 'Remote']} onChange={(value) => updateForm('work_mode', value)} />
                    <FormSelect label="Job Status" value={form.status} options={['Draft', 'Published', 'Closed']} onChange={(value) => updateForm('status', value as PostingState)} />
                  </div>
                </details>

                {previewOpen && (
                  <section className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4" aria-label="Job posting preview">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-indigo-600">Preview</p>
                        <h3 className="mt-1 text-lg font-bold text-slate-900">{form.job_title || 'Job title'}</h3>
                        <p className="mt-1 text-[10px] text-slate-500">{[form.company, form.designation, form.department, form.location].filter(Boolean).join(' · ') || 'Company · Designation · Department · Location'}</p>
                        <p className="mt-1 text-[10px] text-slate-500">{[form.employment_type, form.job_level, form.work_mode].filter(Boolean).join(' · ')}</p>
                        <p className="mt-1 text-[10px] text-slate-500">
                          {form.min_experience || form.max_experience
                            ? `${form.min_experience || '0'}-${form.max_experience || 'Any'} years experience`
                            : 'Experience not specified'}
                          {(form.salary_min || form.salary_max) && ` · ${form.currency} ${form.salary_min || '—'}–${form.salary_max || '—'} / ${form.salary_per.toLowerCase()}`}
                        </p>
                      </div>
                      <button type="button" onClick={() => setPreviewOpen(false)} aria-label="Close preview" className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-white"><X size={15} /></button>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap text-xs leading-6 text-slate-600">{encodePostingDescription(form) || 'Your job description and requirements will appear here.'}</p>
                  </section>
                )}

                <p className="text-[10px] leading-5 text-slate-400">
                  Job Level uses the verified Job Opening Select options. No separate “Job Level” DocType is required.
                </p>
                <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-[10px] text-slate-400">Posting state: {form.status}</span>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={closeModal} disabled={submitting} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
                    <button type="button" onClick={() => setPreviewOpen((open) => !open)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-indigo-200 hover:text-indigo-700"><Eye size={14} /> Preview</button>
                    <button type="submit" data-action="save-jd" value={form.status} disabled={submitting || generatingJd} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-50">Save JD</button>
                    <button type="submit" name="saveState" value="Draft" disabled={submitting || generatingJd} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-50">Save as Draft</button>
                    <button type="submit" name="saveState" value="Closed" disabled={submitting || generatingJd} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300 disabled:opacity-50">Save as Closed</button>
                    {modal === 'edit' && (
                      <button type="submit" name="saveState" value={form.status} disabled={submitting || generatingJd} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">
                        Save Changes
                      </button>
                    )}
                    <button type="submit" name="saveState" value="Published" disabled={submitting || generatingJd} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                      {submitting ? <LoaderCircle size={14} className="animate-spin" /> : <ArrowUpRight size={14} />}
                      {modal === 'edit' ? 'Publish Job' : 'Publish Job'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const inputClass = 'mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100'

function FormField({
  label,
  required,
  children,
}: {
  label: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <label className="block min-w-0 text-[10px] font-semibold text-slate-600">
      {label}{required && <span className="ml-1 text-rose-500">*</span>}
      {children}
    </label>
  )
}

function FormSelect({
  label,
  value,
  options,
  required,
  onChange,
}: {
  label: string
  value: string
  options: string[]
  required?: boolean
  onChange: (value: string) => void
}) {
  return (
    <FormField label={label} required={required}>
      <select
        value={value}
        required={required}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      >
        <option value="">Select {label.toLowerCase()}</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </FormField>
  )
}

function FormDatalist({
  label,
  value,
  listId,
  required,
  onChange,
}: {
  label: string
  value: string
  listId: string
  required?: boolean
  onChange: (value: string) => void
}) {
  return (
    <FormField label={label} required={required}>
      <input
        value={value}
        list={listId}
        required={required}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </FormField>
  )
}

function Detail({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon
  label: string
  value?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-100 p-3">
      <Icon size={15} className="shrink-0 text-indigo-500" />
      <div className="min-w-0">
        <p className="text-[9px] text-slate-400">{label}</p>
        <p className="truncate text-[11px] font-semibold text-slate-700">{value || 'Not provided'}</p>
      </div>
    </div>
  )
}

function salaryLabel(job: JobPosting) {
  if (job.lower_range == null && job.upper_range == null) return undefined
  const amount = [job.lower_range, job.upper_range]
    .map((value) => value == null ? '—' : value.toLocaleString())
    .join(' - ')
  return `${job.currency ?? ''} ${amount} ${job.salary_per ? `/ ${job.salary_per.toLowerCase()}` : ''}`.trim()
}

export default JobOpeningsPage

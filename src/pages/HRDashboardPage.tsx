import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileText,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  UserRoundCheck,
  Users,
} from 'lucide-react'
import BackButton from '../components/BackButton'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import {
  AIRecruitmentApiError,
  fetchAIRecommendations,
  type AIRecommendation,
} from '../services/aiRecruitment'
import {
  fetchHRDashboardData,
  type CandidateApplication,
  type HRDashboardData,
} from '../services/hrDashboard'

type DateRange = '30d' | '90d' | 'all'

const emptyData: HRDashboardData = {
  openJobs: [],
  candidates: [],
  openJobCount: null,
  candidateCount: null,
  applicationCount: null,
  shortlistedCount: null,
  interviewedCount: null,
  selectedCount: null,
  resumeScreeningPendingCount: null,
  resumeShortlistedCount: null,
  resumeRejectedCount: null,
  aptitudeInvitationsSentCount: null,
  aptitudeCompletedCount: null,
  bffAvailable: true,
  publicJobsAvailable: true,
}

const rangeOptions: { value: DateRange; label: string }[] = [
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
]

function isValidScore(score: unknown): score is number {
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100
}

function formatDate(value?: string) {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  })
}

function formatEmailStatus(value?: string) {
  if (!value) return 'Not sent'
  if (value === 'sent' || value === 'accepted_by_provider') {
    return 'Accepted by provider; delivery unconfirmed'
  }
  if (value === 'delivered') return 'Delivered'
  if (value === 'failed') return 'Failed'
  if (value === 'pending' || value === 'sending' || value === 'retry_pending') {
    return 'Pending'
  }
  return value
}

function formatCount(value: number | null | undefined) {
  return value === null || value === undefined ? '—' : value.toLocaleString()
}

function statusIncludes(candidate: CandidateApplication, ...terms: string[]) {
  const status = (candidate.status ?? '').trim().toLowerCase()
  return terms.some((term) => status.includes(term))
}

function getApplicationDate(candidate: CandidateApplication) {
  if (!candidate.creation) return null
  const date = new Date(candidate.creation)
  return Number.isNaN(date.getTime()) ? null : date
}

function getRangeStart(range: DateRange) {
  if (range === 'all') return null
  const start = new Date()
  start.setDate(start.getDate() - (range === '30d' ? 30 : 90))
  start.setHours(0, 0, 0, 0)
  return start
}

function FinalRecommendationsPreview() {
  const { session } = useAuth()
  const isHr = Boolean(
    session?.roles.some((role) =>
      ['HR Admin', 'HR Manager', 'HR User', 'Recruitment Manager', 'System Manager', 'Administrator'].includes(role),
    ),
  )
  const [items, setItems] = useState<AIRecommendation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isHr) return
    let active = true
    fetchAIRecommendations()
      .then((recommendations) => {
        if (active) setItems(recommendations.slice(0, 4))
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof AIRecruitmentApiError
              ? caught.message
              : 'Final recommendations are unavailable.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [isHr])

  if (!isHr) return null
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_15px_rgba(15,23,42,0.035)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Final Recommendations</h3>
          <p className="mt-1 text-[10px] text-slate-400">
            Completed AI workflows only · HR retains final hiring authority
          </p>
        </div>
        <Link to="/ai-recruitment" className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800">
          Review all
        </Link>
      </div>
      {loading && <p className="mt-4 text-xs text-slate-500" role="status">Loading verified recommendations…</p>}
      {error && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-800" role="alert">{error}</p>}
      {!loading && !error && items.length === 0 && (
        <p className="mt-4 rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
          No candidates have completed the AI interview workflow.
        </p>
      )}
      {!loading && !error && items.length > 0 && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((item) => (
            <Link
              key={item.workflow_id}
              to="/ai-recruitment"
              className="rounded-xl border border-slate-200 p-3 transition hover:border-indigo-200 hover:bg-indigo-50/40"
            >
              <p className="truncate text-xs font-bold text-slate-800">{item.candidate_name}</p>
              <p className="mt-1 truncate text-[10px] text-slate-500">{item.job_title}</p>
              <p className="mt-2 text-[10px] font-semibold text-indigo-700">
                {item.recommendation} · {item.final_score}%
              </p>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

function makeTrendPoints(
  candidates: CandidateApplication[],
  range: DateRange,
) {
  const now = new Date()
  const intervals = range === '30d' ? 6 : range === '90d' ? 6 : 6
  const bucketUnit = range === '30d' ? 'week' : 'month'
  const start = new Date(now)
  if (bucketUnit === 'week') {
    start.setDate(start.getDate() - 35)
    start.setHours(0, 0, 0, 0)
  } else {
    start.setMonth(start.getMonth() - intervals + 1, 1)
    start.setHours(0, 0, 0, 0)
  }

  const points = Array.from({ length: intervals }, (_, index) => {
    const date = new Date(start)
    if (bucketUnit === 'week') date.setDate(start.getDate() + index * 7)
    else date.setMonth(start.getMonth() + index)
    return {
      date,
      label:
        bucketUnit === 'week'
          ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
          : date.toLocaleDateString(undefined, { month: 'short' }),
      count: 0,
    }
  })

  let hasDatedRecords = false
  candidates.forEach((candidate) => {
    const date = getApplicationDate(candidate)
    if (!date || date < start || date > now) return
    hasDatedRecords = true
    const pointIndex =
      bucketUnit === 'week'
        ? Math.min(
            intervals - 1,
            Math.floor((date.getTime() - start.getTime()) / (7 * 24 * 60 * 60 * 1000)),
          )
        : Math.min(
            intervals - 1,
            Math.max(
              0,
              (date.getFullYear() - start.getFullYear()) * 12 +
                date.getMonth() -
                start.getMonth(),
            ),
          )
    points[pointIndex].count += 1
  })

  return { points, hasDatedRecords }
}

function ApplicationsTrend({
  candidates,
  range,
}: {
  candidates: CandidateApplication[]
  range: DateRange
}) {
  const { points, hasDatedRecords } = useMemo(
    () => makeTrendPoints(candidates, range),
    [candidates, range],
  )

  if (!hasDatedRecords) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center">
        <FileText size={22} className="text-slate-300" />
        <p className="mt-3 text-xs font-semibold text-slate-600">Trend unavailable</p>
        <p className="mt-1 max-w-xs text-[11px] leading-5 text-slate-400">
          The protected applications response has no usable application dates for this period.
        </p>
      </div>
    )
  }

  const width = 620
  const height = 220
  const padding = { top: 14, right: 12, bottom: 34, left: 36 }
  const chartWidth = width - padding.left - padding.right
  const chartHeight = height - padding.top - padding.bottom
  const maximum = Math.max(1, ...points.map((point) => point.count))
  const coords = points.map((point, index) => ({
    x: padding.left + (index / Math.max(1, points.length - 1)) * chartWidth,
    y: padding.top + chartHeight - (point.count / maximum) * chartHeight,
    ...point,
  }))
  const path = coords
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ')
  const areaPath = `${path} L ${coords[coords.length - 1].x} ${padding.top + chartHeight} L ${coords[0].x} ${padding.top + chartHeight} Z`

  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-slate-800">Applications trend</p>
          <p className="mt-1 text-[10px] text-slate-400">
            Dated application records returned by HR service
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-indigo-600">
          <span className="size-1.5 rounded-full bg-indigo-500" />
          Applications
        </span>
      </div>
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Applications trend chart based on actual application records"
          className="h-[220px] w-full overflow-visible"
          preserveAspectRatio="none"
        >
          {[0, 1, 2, 3].map((line) => {
            const y = padding.top + (chartHeight / 3) * line
            return (
              <g key={line}>
                <line
                  x1={padding.left}
                  x2={width - padding.right}
                  y1={y}
                  y2={y}
                  stroke="#e9edf5"
                  strokeDasharray="3 5"
                />
                <text x="0" y={y + 4} fill="#94a3b8" fontSize="10">
                  {Math.ceil(maximum - (maximum / 3) * line)}
                </text>
              </g>
            )
          })}
          <path d={areaPath} fill="url(#trendFill)" />
          <path
            d={path}
            fill="none"
            stroke="#6255d9"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <defs>
            <linearGradient id="trendFill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#7469e6" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#7469e6" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {coords.map((point) => (
            <g key={point.label}>
              <circle
                cx={point.x}
                cy={point.y}
                r="4"
                fill="#fff"
                stroke="#6255d9"
                strokeWidth="2"
                className="cursor-pointer"
              >
                <title>{`${point.label}: ${point.count} applications`}</title>
              </circle>
              <text
                x={point.x}
                y={height - 7}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="9"
              >
                {point.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </div>
  )
}

function HRDashboardPage() {
  const [data, setData] = useState<HRDashboardData>(emptyData)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [range, setRange] = useState<DateRange>('30d')
  const [screeningFilter, setScreeningFilter] = useState('all')
  const [searchParams] = useSearchParams()
  const searchTerm = (searchParams.get('q') ?? '').trim().toLowerCase()

  useEffect(() => {
    const controller = new AbortController()

    fetchHRDashboardData()
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((caughtError: unknown) => {
        if (controller.signal.aborted) return
        setError(
          caughtError instanceof Error
            ? caughtError.message
            : 'HR dashboard data is unavailable.',
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [reload])

  const periodCandidates = useMemo(() => {
    const start = getRangeStart(range)
    return data.candidates.filter((candidate) => {
      if (!start) return true
      const date = getApplicationDate(candidate)
      return date !== null && date >= start
    })
  }, [data.candidates, range])

  const visibleApplications = useMemo(() => {
    const rows = [...periodCandidates].sort((a, b) => {
      const dateA = getApplicationDate(a)?.getTime() ?? 0
      const dateB = getApplicationDate(b)?.getTime() ?? 0
      return dateB - dateA
    })
    const filtered = screeningFilter === 'all'
      ? rows
      : rows.filter((candidate) => {
          const status = candidate.screening_status?.toLocaleLowerCase()
          if (screeningFilter === 'shortlisted') return status === 'passed'
          if (screeningFilter === 'rejected') return status === 'rejected'
          if (screeningFilter === 'needs_hr_review') return status === 'needs_hr_review'
          if (screeningFilter === 'pending') return status === 'pending'
          return false
        })
    if (!searchTerm) return filtered
    return filtered.filter((candidate) =>
      [
        candidate.applicant_name,
        candidate.email_id,
        candidate.job_title,
        candidate.status,
        candidate.recruitment_stage,
        candidate.screening_status,
      ]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(searchTerm)),
    )
  }, [periodCandidates, searchTerm, screeningFilter])

  const visibleJobs = useMemo(() => {
    if (!searchTerm) return data.openJobs
    return data.openJobs.filter((job) =>
      [job.job_title, job.company, job.designation]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(searchTerm)),
    )
  }, [data.openJobs, searchTerm])

  const shortlisted = periodCandidates.filter((candidate) =>
    statusIncludes(candidate, 'shortlist'),
  ).length
  const interviewed = periodCandidates.filter((candidate) =>
    statusIncludes(candidate, 'interview'),
  ).length
  const hired = periodCandidates.filter((candidate) =>
    statusIncludes(candidate, 'hired'),
  ).length
  const screeningScores = periodCandidates
    .map((candidate) => candidate.ai_match_score)
    .filter(isValidScore)
  const averageMatchRate =
    screeningScores.length > 0
      ? screeningScores.reduce((total, score) => total + score, 0) /
        screeningScores.length
      : null
  const highMatches = screeningScores.filter((score) => score >= 80).length
  const mediumMatches = screeningScores.filter((score) => score >= 50 && score < 80).length
  const lowMatches = screeningScores.filter((score) => score < 50).length
  const screeningTotal = screeningScores.length
  const highPercent = screeningTotal ? (highMatches / screeningTotal) * 100 : 0
  const mediumPercent = screeningTotal ? (mediumMatches / screeningTotal) * 100 : 0

  const stats = [
    {
      label: 'Active Jobs',
      value: formatCount(data.openJobCount),
      description: 'Currently open and published',
      icon: BriefcaseBusiness,
      iconTone: 'bg-indigo-50 text-indigo-600',
      accent: 'from-indigo-500 to-blue-500',
    },
    {
      label: 'Total Applications',
      value: data.bffAvailable ? formatCount(periodCandidates.length) : '—',
      description: 'Records received in selected period',
      icon: FileText,
      iconTone: 'bg-sky-50 text-sky-600',
      accent: 'from-sky-500 to-cyan-400',
    },
    {
      label: 'Shortlisted Candidates',
      value: data.bffAvailable ? formatCount(shortlisted) : '—',
      description: 'Based on application status',
      icon: UserRoundCheck,
      iconTone: 'bg-violet-50 text-violet-600',
      accent: 'from-violet-500 to-fuchsia-400',
    },
    {
      label: 'Interviews',
      value: '—',
      description: 'Interview schedule data unavailable',
      icon: CalendarDays,
      iconTone: 'bg-amber-50 text-amber-600',
      accent: 'from-amber-400 to-orange-400',
    },
    {
      label: 'Hired Candidates',
      value: data.bffAvailable ? formatCount(hired) : '—',
      description: 'Applications with Hired status',
      icon: Users,
      iconTone: 'bg-emerald-50 text-emerald-600',
      accent: 'from-emerald-500 to-teal-400',
    },
  ]

  const resumeMetrics = [
    {
      label: 'Resume Screening Pending',
      value: formatCount(data.resumeScreeningPendingCount),
    },
    {
      label: 'Resume Shortlisted',
      value: formatCount(data.resumeShortlistedCount),
    },
    {
      label: 'Resume Rejected',
      value: formatCount(data.resumeRejectedCount),
    },
    {
      label: 'Aptitude Invitations Sent',
      value: formatCount(data.aptitudeInvitationsSentCount),
    },
    {
      label: 'Aptitude Assessments Completed',
      value: formatCount(data.aptitudeCompletedCount),
    },
  ]

  const pipelineStages = [
    {
      label: 'Applications Received',
      count: data.bffAvailable ? periodCandidates.length : null,
      color: 'bg-indigo-500',
    },
    {
      label: 'Resume Screened (AI)',
      count: data.bffAvailable ? screeningTotal : null,
      color: 'bg-violet-500',
    },
    {
      label: 'Shortlisted',
      count: data.bffAvailable ? shortlisted : null,
      color: 'bg-blue-500',
    },
    {
      label: 'Interviewed',
      count: data.bffAvailable ? interviewed : null,
      color: 'bg-cyan-500',
    },
    {
      label: 'Hired',
      count: data.bffAvailable ? hired : null,
      color: 'bg-emerald-500',
    },
  ]
  const largestStage = Math.max(
    1,
    ...pipelineStages.map((stage) => stage.count ?? 0),
  )
  const conversionRate =
    data.bffAvailable && periodCandidates.length > 0
      ? (hired / periodCandidates.length) * 100
      : null

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3">
          <BackButton fallbackTo="/" home label="Homepage" />
          <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.17em] text-indigo-600">
            People operations
          </p>
          <h2 className="mt-1.5 text-[26px] font-bold tracking-tight text-slate-950">
            Dashboard
          </h2>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Welcome back! Here's what's happening in your recruitment pipeline.
          </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="dashboard-date-range" className="sr-only">
            Dashboard date range
          </label>
          <select
            id="dashboard-date-range"
            value={range}
            onChange={(event) => setRange(event.target.value as DateRange)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100"
          >
            {rangeOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              setError(null)
              setReload((value) => value + 1)
            }}
            disabled={loading}
            aria-label="Refresh dashboard data"
            title="Refresh dashboard data"
            className="grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-indigo-200 hover:text-indigo-600 disabled:opacity-50"
          >
            <LoaderCircle size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {!loading && (error || !data.bffAvailable) && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <CircleAlert className="mt-0.5 shrink-0 text-amber-700" size={17} />
            <div>
              <p className="text-xs font-semibold text-amber-900">
                Protected HR data is unavailable
              </p>
              <p className="mt-1 text-[11px] leading-5 text-amber-800">
                {error ??
                  'The BFF job-applicant service is unavailable. Applicant metrics are not estimated; public jobs may still be shown.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              setError(null)
              setReload((value) => value + 1)
            }}
            className="min-h-8 shrink-0 rounded-lg border border-amber-300 bg-white px-3 text-[11px] font-semibold text-amber-900"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex min-h-[360px] items-center justify-center rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <LoaderCircle size={17} className="animate-spin text-indigo-600" />
            Loading live recruitment records…
          </div>
        </div>
      ) : (
        <>
          <section aria-label="Recruitment statistics" className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-5">
            {stats.map((stat) => (
              <article
                key={stat.label}
                className="relative min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_15px_rgba(15,23,42,0.035)] transition duration-200 hover:-translate-y-0.5 hover:shadow-md sm:p-5"
              >
                <div className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${stat.accent}`} />
                <div className="flex items-start justify-between gap-2">
                  <div className={`grid size-10 place-items-center rounded-xl ${stat.iconTone}`}>
                    <stat.icon size={19} aria-hidden="true" />
                  </div>
                  <span className="rounded-full bg-slate-50 px-2 py-1 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                    Live data
                  </span>
                </div>
                <p className="mt-4 text-[26px] font-bold leading-none tracking-tight text-slate-900">
                  {stat.value}
                </p>
                <p className="mt-2 text-[11px] font-semibold text-slate-700">{stat.label}</p>
                <p className="mt-1 min-h-7 text-[10px] leading-4 text-slate-400">
                  {stat.description}
                </p>
              </article>
            ))}
          </section>

          <section
            aria-label="Automated resume screening metrics"
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
          >
            {resumeMetrics.map((metric) => (
              <article
                key={metric.label}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_15px_rgba(15,23,42,0.035)]"
              >
                <p className="text-[22px] font-bold tracking-tight text-slate-900">
                  {metric.value}
                </p>
                <p className="mt-2 text-[10px] font-semibold text-slate-600">
                  {metric.label}
                </p>
              </article>
            ))}
          </section>

          <section className="grid gap-4 xl:grid-cols-[1.12fr_0.88fr]">
            <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_15px_rgba(15,23,42,0.035)] sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="grid size-8 place-items-center rounded-lg bg-indigo-50 text-indigo-600">
                      <Sparkles size={16} />
                    </span>
                    <h3 className="text-sm font-bold text-slate-900">Recruitment pipeline</h3>
                  </div>
                  <p className="mt-2 text-[10px] text-slate-400">
                    Status counts from records in the selected period
                  </p>
                </div>
                <Link
                  to="/recruitment"
                  className="inline-flex min-h-8 items-center gap-1 self-start rounded-lg px-2 text-[10px] font-semibold text-indigo-600 transition hover:bg-indigo-50"
                >
                  Recruitment <ChevronRight size={14} />
                </Link>
              </div>

              {data.bffAvailable && periodCandidates.length > 0 ? (
                <div className="mt-5 grid gap-2.5">
                  {pipelineStages.map((stage, index) => {
                    const width =
                      stage.count === null || stage.count === 0
                        ? 0
                        : Math.max(7, (stage.count / largestStage) * 100)
                    return (
                      <div key={stage.label} className="grid grid-cols-[1fr_auto] items-center gap-x-3">
                        <div className="min-w-0">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="truncate text-[10px] font-semibold text-slate-600">
                              <span className="mr-2 text-slate-300">0{index + 1}</span>
                              {stage.label}
                            </span>
                            <span className="text-[11px] font-bold tabular-nums text-slate-800">
                              {formatCount(stage.count)}
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${stage.color} transition-all duration-500`}
                              style={{ width: `${width}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="mt-5 flex min-h-[185px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-5 text-center">
                  <Users size={23} className="text-slate-300" />
                  <p className="mt-2 text-xs font-semibold text-slate-600">
                    {data.bffAvailable ? 'No application records in this period' : 'Pipeline data unavailable'}
                  </p>
                  <p className="mt-1 max-w-sm text-[10px] leading-5 text-slate-400">
                    {data.bffAvailable
                      ? 'Choose a wider date range or wait for applications with valid dates.'
                      : 'The protected candidate API is required to populate recruitment stages.'}
                  </p>
                </div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
                <div className="rounded-xl bg-indigo-50/70 p-3">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-indigo-500">
                    Hired / applications
                  </p>
                  <p className="mt-1 text-lg font-bold text-indigo-950">
                    {conversionRate === null ? '—' : `${conversionRate.toFixed(1)}%`}
                  </p>
                  <p className="mt-0.5 text-[9px] text-indigo-500/80">Among loaded records</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                    Average time to hire
                  </p>
                  <p className="mt-1 text-lg font-bold text-slate-700">—</p>
                  <p className="mt-0.5 text-[9px] text-slate-400">
                    Hire date data unavailable
                  </p>
                </div>
              </div>
            </article>

            <article className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_15px_rgba(15,23,42,0.035)] sm:p-5">
              <ApplicationsTrend candidates={periodCandidates} range={range} />
            </article>
          </section>

          <section className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
            <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_15px_rgba(15,23,42,0.035)] sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="grid size-8 place-items-center rounded-lg bg-violet-50 text-violet-600">
                      <Bot size={17} />
                    </span>
                    <h3 className="text-sm font-bold text-slate-900">AI screening overview</h3>
                  </div>
                  <p className="mt-1.5 text-[10px] text-slate-400">
                    Calculated only from returned AI match scores
                  </p>
                </div>
                <span className="rounded-full bg-violet-50 px-2 py-1 text-[9px] font-semibold text-violet-600">
                  AI Match Rate
                </span>
              </div>
              {screeningTotal > 0 ? (
                <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:justify-around">
                  <div
                    className="relative grid size-36 shrink-0 place-items-center rounded-full"
                    style={{
                      background: `conic-gradient(#6558d9 0 ${highPercent}%, #a397f2 ${highPercent}% ${highPercent + mediumPercent}%, #e5e7eb ${highPercent + mediumPercent}% 100%)`,
                    }}
                    role="img"
                    aria-label={`${screeningTotal} applicants have actual AI screening scores`}
                  >
                    <div className="grid size-[104px] place-items-center rounded-full bg-white text-center">
                      <div>
                        <p className="text-[22px] font-bold tracking-tight text-slate-900">
                          {averageMatchRate?.toFixed(0)}%
                        </p>
                        <p className="mt-0.5 text-[9px] text-slate-400">Average match</p>
                      </div>
                    </div>
                  </div>
                  <div className="w-full space-y-3 sm:max-w-[210px]">
                    {[
                      { label: 'High match', rangeLabel: '80% and above', count: highMatches, color: 'bg-indigo-600' },
                      { label: 'Medium match', rangeLabel: '50–79%', count: mediumMatches, color: 'bg-violet-300' },
                      { label: 'Low match', rangeLabel: 'Below 50%', count: lowMatches, color: 'bg-slate-300' },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className={`size-2 shrink-0 rounded-full ${item.color}`} />
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold text-slate-700">{item.label}</p>
                            <p className="text-[9px] text-slate-400">{item.rangeLabel}</p>
                          </div>
                        </div>
                        <span className="text-xs font-bold tabular-nums text-slate-800">{item.count}</span>
                      </div>
                    ))}
                    <p className="border-t border-slate-100 pt-2 text-[9px] leading-4 text-slate-400">
                      {screeningTotal} scored applications returned by the HR service.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-5 flex min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-5 text-center">
                  <Bot size={24} className="text-slate-300" />
                  <p className="mt-2 text-xs font-semibold text-slate-600">AI screening data unavailable</p>
                  <p className="mt-1 max-w-sm text-[10px] leading-5 text-slate-400">
                    No AI match score field was returned. The dashboard does not infer AI scores from applicant ratings or status.
                  </p>
                </div>
              )}
            </article>

            <article className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_3px_15px_rgba(15,23,42,0.035)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Recent applications</h3>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {searchTerm ? `Filtered by “${searchParams.get('q')}”` : 'Latest records returned by the protected HR service'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-[10px] font-semibold text-slate-500">
                    Screening
                    <select
                      value={screeningFilter}
                      onChange={(event) => setScreeningFilter(event.target.value)}
                      className="ml-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] text-slate-700"
                    >
                      <option value="all">All</option>
                      <option value="shortlisted">Shortlisted</option>
                      <option value="rejected">Rejected</option>
                      <option value="needs_hr_review">Needs HR Review</option>
                      <option value="pending">Pending Screening</option>
                    </select>
                  </label>
                  <Link
                    to="/candidates"
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-indigo-600 transition hover:bg-indigo-50"
                  >
                    View all <ChevronRight size={14} />
                  </Link>
                </div>
              </div>

              {data.bffAvailable && visibleApplications.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1600px] text-left">
                    <thead>
                      <tr className="bg-slate-50/70 text-[9px] font-bold uppercase tracking-[0.1em] text-slate-400">
                        <th className="px-4 py-3 sm:px-5">Candidate</th>
                        <th className="px-4 py-3">Applied position</th>
                        <th className="px-4 py-3">AI match</th>
                        <th className="px-4 py-3">Screening</th>
                        <th className="px-4 py-3">Eligibility</th>
                        <th className="px-4 py-3">Matched skills</th>
                        <th className="px-4 py-3">Missing skills</th>
                        <th className="px-4 py-3">Screening explanation</th>
                        <th className="px-4 py-3">Screening error</th>
                        <th className="px-4 py-3">Application email</th>
                        <th className="px-4 py-3">Aptitude invitation</th>
                        <th className="px-4 py-3">Aptitude score</th>
                        <th className="px-4 py-3">Aptitude completed</th>
                        <th className="px-4 py-3">Resume email</th>
                        <th className="px-4 py-3">Applied</th>
                        <th className="px-4 py-3 sm:pr-5">Current stage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleApplications.slice(0, 6).map((candidate) => {
                        const score = candidate.ai_match_score
                        return (
                          <tr
                            key={`${candidate.job_id ?? ''}:${candidate.name}`}
                            className="transition hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-3 sm:px-5">
                              <div className="flex items-center gap-2.5">
                                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-100 to-violet-100 text-[10px] font-bold text-indigo-700">
                                  {(candidate.applicant_name?.trim().charAt(0) || '?').toUpperCase()}
                                </span>
                                <span className="min-w-0">
                                  <span className="block max-w-36 truncate text-[11px] font-semibold text-slate-800">
                                    {candidate.applicant_name || 'Name unavailable'}
                                  </span>
                                  <span className="block max-w-40 truncate text-[9px] text-slate-400">
                                    {candidate.email_id || 'Email unavailable'}
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td className="max-w-40 truncate px-4 py-3 text-[10px] font-medium text-slate-600">
                              {candidate.job_title || candidate.designation || 'Position unavailable'}
                            </td>
                            <td className="px-4 py-3">
                              {isValidScore(score) ? (
                                <span className="rounded-full bg-violet-50 px-2 py-1 text-[9px] font-bold text-violet-700">
                                  {score}%
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-[10px] text-slate-600">
                              {candidate.screening_status || 'Pending screening'}
                            </td>
                            <td className="px-4 py-3 text-[10px] text-slate-600">
                              {candidate.eligibility_status || 'Pending'}
                            </td>
                            <td className="px-4 py-3 text-[10px] text-slate-600">
                              {candidate.matched_skills?.map((item) => item.name).join(', ') || '—'}
                            </td>
                            <td className="max-w-44 px-4 py-3 text-[10px] text-slate-600">
                              {candidate.missing_skills?.join(', ') || '—'}
                            </td>
                            <td className="max-w-56 px-4 py-3 text-[10px] text-slate-600">
                              {candidate.screening_reasons?.join(' ') || '—'}
                            </td>
                            <td className="max-w-48 px-4 py-3 text-[10px] text-rose-700">
                              {candidate.screening_error || '—'}
                            </td>
                            <td className="max-w-48 px-4 py-3 text-[10px] text-slate-600">
                              {formatEmailStatus(candidate.application_confirmation_status)}
                            </td>
                            <td className="px-4 py-3 text-[10px] text-slate-600">
                              {candidate.assessment_invitation_status || 'Not generated'}
                            </td>
                            <td className="px-4 py-3">
                              {isValidScore(candidate.assessment_score) ? (
                                <span className="text-[10px] font-bold text-slate-700">
                                  {candidate.assessment_score}%
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-[10px] text-slate-600">
                              {candidate.aptitude_status || 'Not started'}
                            </td>
                            <td className="px-4 py-3 text-[10px] text-slate-600">
                              {formatEmailStatus(candidate.resume_email_status)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-[10px] text-slate-500">
                              {formatDate(candidate.creation)}
                            </td>
                            <td className="px-4 py-3 sm:pr-5">
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-600">
                                <span className="size-1.5 rounded-full bg-slate-400" />
                                {candidate.recruitment_stage || candidate.status || 'Status unavailable'}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex min-h-[190px] flex-col items-center justify-center px-5 text-center">
                  <Search size={22} className="text-slate-300" />
                  <p className="mt-2 text-xs font-semibold text-slate-600">
                    {data.bffAvailable
                      ? searchTerm
                        ? 'No matching applications'
                        : 'No applications in this period'
                      : 'Application records unavailable'}
                  </p>
                  <p className="mt-1 max-w-sm text-[10px] leading-5 text-slate-400">
                    {data.bffAvailable
                      ? 'Try another date range or search term.'
                      : 'Candidate details are available only through the protected HR/BFF service.'}
                  </p>
                </div>
              )}
            </article>
          </section>

          <section aria-label="Quick actions">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Quick actions</h3>
                <p className="mt-1 text-[10px] text-slate-400">
                  Open the relevant workspace to continue
                </p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  title: 'Post a Job',
                  detail: 'Open job openings workspace',
                  to: '/jobs',
                  icon: Plus,
                  tone: 'bg-indigo-50 text-indigo-600',
                  missing: false,
                },
                {
                  title: 'Upload Resumes',
                  detail: 'Resume upload workflow unavailable',
                  to: '/candidates',
                  icon: FileText,
                  tone: 'bg-sky-50 text-sky-600',
                  missing: true,
                },
                {
                  title: 'Run AI Screening',
                  detail: 'Configure job criteria and review results',
                  to: '/ai-recruitment',
                  icon: Bot,
                  tone: 'bg-violet-50 text-violet-600',
                  missing: false,
                },
                {
                  title: 'Review AI Interviews',
                  detail: 'Open text interview workflows',
                  to: '/interviews',
                  icon: CalendarDays,
                  tone: 'bg-amber-50 text-amber-600',
                  missing: false,
                },
              ].map((action) => (
                <Link
                  key={action.title}
                  to={action.to}
                  className="group flex min-h-[78px] items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_3px_15px_rgba(15,23,42,0.035)] transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${action.tone}`}>
                      <action.icon size={18} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-bold text-slate-800">
                        {action.title}
                      </span>
                      <span className={`mt-1 block truncate text-[9px] ${action.missing ? 'text-amber-600' : 'text-slate-400'}`}>
                        {action.detail}
                      </span>
                    </span>
                  </span>
                  {action.missing ? (
                    <ArrowDownRight className="shrink-0 text-slate-300 transition group-hover:text-indigo-500" size={16} />
                  ) : (
                    <ArrowUpRight className="shrink-0 text-slate-300 transition group-hover:text-indigo-500" size={16} />
                  )}
                </Link>
              ))}
            </div>
            {(data.openJobs.length > 0 || data.candidates.length > 0) && (
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200/70 bg-white/70 px-4 py-3 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
                  <Check size={13} className="text-emerald-600" />
                  Data loaded from existing services
                </span>
                <span>{formatCount(data.openJobCount)} published open jobs</span>
                <span>
                  {data.bffAvailable ? formatCount(data.candidates.length) : '—'} applicant records returned
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock3 size={12} />
                  Comparisons shown only when prior-period data is available
                </span>
              </div>
            )}
          </section>

          {visibleJobs.length > 0 && searchTerm && (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">Matching job openings</h3>
                  <p className="mt-1 text-[10px] text-slate-400">From the current open jobs response</p>
                </div>
                <Link to="/jobs" className="text-[10px] font-semibold text-indigo-600">View jobs</Link>
              </div>
              <div className="flex flex-wrap gap-2">
                {visibleJobs.slice(0, 8).map((job) => (
                  <Link
                    key={job.name}
                    to="/jobs"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-[10px] font-semibold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50"
                  >
                    {job.job_title || 'Job title unavailable'}
                  </Link>
                ))}
              </div>
            </section>
          )}
          <FinalRecommendationsPreview />
        </>
      )}
    </div>
  )
}

export default HRDashboardPage

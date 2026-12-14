import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  BriefcaseBusiness,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  LoaderCircle,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import BackButton from '../components/BackButton'
import {
  fetchHRApplications,
  type CandidateApplication,
} from '../services/hrDashboard'

const PAGE_SIZE = 100

function applicationStatus(application: CandidateApplication): string {
  return (
    application.custom_application_status ??
    application.status ??
    'Unknown'
  )
}

function formatDate(value?: string): string {
  if (!value) return 'Date unavailable'
  const includesTime = value.includes('T') || value.includes(' ')
  const date = new Date(includesTime ? value : `${value}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: includesTime ? 'short' : undefined,
      }).format(date)
}

function trustedResumeUrl(value?: string): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.toString()
      : undefined
  } catch {
    return undefined
  }
}

function ApplicationsPage() {
  const { session } = useAuth()
  const [applications, setApplications] = useState<CandidateApplication[]>([])
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [loadedRequest, setLoadedRequest] = useState<{
    page: number
    refreshVersion: number
  } | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [jobFilter, setJobFilter] = useState('')
  const [selected, setSelected] = useState<CandidateApplication | null>(null)

  const canReviewApplications =
    session?.roles.some((role) => /(hr|admin|recruit|system manager)/i.test(role)) ??
    false
  const loading =
    !loadedRequest ||
    loadedRequest.page !== page ||
    loadedRequest.refreshVersion !== refreshVersion

  const refresh = useCallback(() => {
    setError(null)
    setRefreshVersion((version) => version + 1)
  }, [])

  useEffect(() => {
    if (!canReviewApplications) return

    const controller = new AbortController()

    fetchHRApplications(page, PAGE_SIZE, controller.signal)
      .then((records) => {
        if (controller.signal.aborted) return
        setError(null)
        setApplications(records)
        setHasMore(records.length === PAGE_SIZE)
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return
        setError(
          caught instanceof Error
            ? caught.message
            : 'Applications could not be loaded from the HR service.',
        )
        setApplications([])
        setHasMore(false)
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadedRequest({ page, refreshVersion })
        }
      })

    return () => controller.abort()
  }, [canReviewApplications, page, refreshVersion])

  useEffect(() => {
    if (!canReviewApplications) return
    const refreshOnFocus = () => setRefreshVersion((version) => version + 1)
    window.addEventListener('focus', refreshOnFocus)
    return () => window.removeEventListener('focus', refreshOnFocus)
  }, [canReviewApplications])

  const statusOptions = useMemo(
    () => [...new Set(applications.map(applicationStatus))].sort(),
    [applications],
  )
  const jobOptions = useMemo(
    () =>
      [
        ...new Set(
          applications
            .map((application) => application.job_title)
            .filter((job): job is string => Boolean(job)),
        ),
      ].sort(),
    [applications],
  )
  const filteredApplications = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return applications.filter((application) => {
      const matchesSearch =
        !query ||
        [
          application.applicant_name,
          application.email_id,
          application.phone_number,
          application.job_title,
        ]
          .filter((value): value is string => Boolean(value))
          .join(' ')
          .toLocaleLowerCase()
          .includes(query)
      return (
        matchesSearch &&
        (!statusFilter || applicationStatus(application) === statusFilter) &&
        (!jobFilter || application.job_title === jobFilter)
      )
    })
  }, [applications, jobFilter, search, statusFilter])

  if (!canReviewApplications) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <ShieldCheck className="mx-auto text-amber-700" size={28} />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">
          HR access required
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Applications are available only to authorized HR and recruitment users.
        </p>
      </section>
    )
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3">
          <BackButton fallbackTo="/recruitment" />
          <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo-600">
            Recruitment
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Applications
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Review candidate applications submitted for published job openings.
          </p>
          </div>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-indigo-200 hover:text-indigo-700 disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? (
            <LoaderCircle className="animate-spin" size={16} />
          ) : (
            <RefreshCw size={16} />
          )}
          Refresh
        </button>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="grid gap-3 md:grid-cols-[minmax(240px,1fr)_190px_220px]">
          <label className="relative block">
            <span className="sr-only">Search applications</span>
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              size={17}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, email, phone, or job"
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-50"
            />
          </label>
          <label>
            <span className="sr-only">Filter by application status</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700 outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-50"
            >
              <option value="">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Filter by job opening</span>
            <select
              value={jobFilter}
              onChange={(event) => setJobFilter(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700 outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-50"
            >
              <option value="">All job openings</option>
              {jobOptions.map((job) => (
                <option key={job} value={job}>
                  {job}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error && (
          <div
            className="mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
            role="alert"
          >
            <AlertCircle className="mt-0.5 shrink-0" size={17} />
            <div className="flex-1">{error}</div>
            <button
              type="button"
              onClick={refresh}
              className="font-semibold underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex min-h-56 flex-col items-center justify-center text-sm text-slate-500">
            <LoaderCircle className="mb-3 animate-spin text-indigo-600" size={24} />
            Loading applications from the HR service…
          </div>
        ) : error ? null : filteredApplications.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-600">
              <FileText size={22} />
            </span>
            <h2 className="mt-3 text-sm font-semibold text-slate-800">
              {applications.length === 0
                ? 'No applications found'
                : 'No matching applications'}
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              {applications.length === 0
                ? 'New submissions will appear here after they are saved in Frappe HR.'
                : 'Change the search or filters to see other applications.'}
            </p>
          </div>
        ) : (
          <>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[900px] border-separate border-spacing-0 text-left">
                <thead>
                  <tr className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="border-b border-slate-200 px-3 py-3">Candidate</th>
                    <th className="border-b border-slate-200 px-3 py-3">Contact</th>
                    <th className="border-b border-slate-200 px-3 py-3">Applied job</th>
                    <th className="border-b border-slate-200 px-3 py-3">Application date</th>
                    <th className="border-b border-slate-200 px-3 py-3">Status</th>
                    <th className="border-b border-slate-200 px-3 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApplications.map((application) => (
                    <tr key={application.name} className="group">
                      <td className="border-b border-slate-100 px-3 py-4">
                        <button
                          type="button"
                          onClick={() => setSelected(application)}
                          className="text-left font-semibold text-slate-800 hover:text-indigo-700"
                        >
                          {application.applicant_name ?? 'Candidate name unavailable'}
                        </button>
                        <p className="mt-1 text-xs text-slate-500">
                          {application.name}
                        </p>
                      </td>
                      <td className="border-b border-slate-100 px-3 py-4 text-xs text-slate-600">
                        <p>{application.email_id ?? 'Email unavailable'}</p>
                        <p className="mt-1">{application.phone_number ?? 'Phone unavailable'}</p>
                      </td>
                      <td className="border-b border-slate-100 px-3 py-4 text-sm text-slate-700">
                        {application.job_title ?? 'Job opening unavailable'}
                      </td>
                      <td className="border-b border-slate-100 px-3 py-4 text-xs text-slate-600">
                        {formatDate(application.custom_application_date ?? application.creation)}
                      </td>
                      <td className="border-b border-slate-100 px-3 py-4">
                        <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                          {applicationStatus(application)}
                        </span>
                      </td>
                      <td className="border-b border-slate-100 px-3 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => setSelected(application)}
                          className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                        >
                          <Eye size={14} /> View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                {filteredApplications.length} shown on page {page}. Search and filters apply to this page.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={page === 1 || loading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft size={15} /> Previous
                </button>
                <button
                  type="button"
                  disabled={!hasMore || loading}
                  onClick={() => setPage((current) => current + 1)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelected(null)
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="application-detail-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.15em] text-indigo-600">
                  Candidate application
                </p>
                <h2
                  id="application-detail-title"
                  className="mt-1 text-xl font-bold text-slate-900"
                >
                  {selected.applicant_name ?? 'Candidate details'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close application details"
                className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <DetailItem icon={Mail} label="Email" value={selected.email_id} />
              <DetailItem icon={Phone} label="Phone" value={selected.phone_number} />
              <DetailItem icon={BriefcaseBusiness} label="Applied job" value={selected.job_title} />
              <DetailItem
                icon={CalendarDays}
                label="Application date"
                value={formatDate(selected.custom_application_date ?? selected.creation)}
              />
              <DetailItem icon={FileText} label="Status" value={applicationStatus(selected)} />
              <DetailItem
                icon={ShieldCheck}
                label="AI match score"
                value={
                  selected.ai_match_score === undefined
                    ? 'Not available'
                    : `${selected.ai_match_score}%`
                }
              />
            </div>

            <section className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h3 className="text-sm font-semibold text-slate-800">Cover letter</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                {selected.cover_letter || 'No cover letter was provided.'}
              </p>
            </section>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Application record: {selected.name}
              </p>
              {trustedResumeUrl(selected.resume_attachment) ? (
                <a
                  href={trustedResumeUrl(selected.resume_attachment)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700"
                >
                  <FileText size={16} /> Open resume
                </a>
              ) : (
                <span className="text-xs text-slate-500">
                  Resume link unavailable from the HR service.
                </span>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function DetailItem({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Mail
  label: string
  value?: string
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-200 p-3">
      <Icon className="mt-0.5 shrink-0 text-indigo-600" size={16} />
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-slate-500">{label}</p>
        <p className="mt-1 break-words text-sm font-medium text-slate-800">
          {value || 'Not provided'}
        </p>
      </div>
    </div>
  )
}

export default ApplicationsPage

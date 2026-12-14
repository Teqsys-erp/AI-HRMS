import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import BackButton from '../components/BackButton'
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import {
  AIRecruitmentApiError,
  fetchRecruitmentCandidateReport,
  fetchRecruitmentPipeline,
  retryAssessmentInvitation,
  retryCandidateScreening,
  saveRecruitmentDecision,
  type RecruitmentPipelineCandidate,
} from '../services/aiRecruitment'

const HR_ROLES = [
  'HR Admin',
  'HR Manager',
  'HR User',
  'Recruitment Manager',
  'System Manager',
  'Administrator',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function formatDate(value?: string | null): string {
  if (!value) return 'Not recorded'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function stageLabel(candidate: RecruitmentPipelineCandidate): string {
  if (candidate.recruitment_stage) return candidate.recruitment_stage
  if (candidate.decision) return candidate.decision
  if (candidate.status === 'aptitude_failed') return 'Aptitude failed'
  if (candidate.status === 'needs_hr_review') return 'HR review'
  if (candidate.status === 'completed') return 'Interview complete'
  if (candidate.aptitude_passed) return 'Aptitude passed'
  return candidate.status.replaceAll('_', ' ')
}

function CandidatesPage() {
  const { pathname } = useLocation()
  const isShortlistedPage = pathname === '/shortlisted'
  const { session } = useAuth()
  const authorized = Boolean(session?.roles.some((role) => HR_ROLES.includes(role)))
  const [candidates, setCandidates] = useState<RecruitmentPipelineCandidate[]>([])
  const [selected, setSelected] = useState<RecruitmentPipelineCandidate | null>(null)
  const [search, setSearch] = useState('')
  const [screeningFilter, setScreeningFilter] = useState('all')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [reportLoading, setReportLoading] = useState(false)
  const [decisionRemarks, setDecisionRemarks] = useState('')
  const [decisionPending, setDecisionPending] = useState(false)
  const [invitationRetryPending, setInvitationRetryPending] = useState(false)
  const [screeningRetryPending, setScreeningRetryPending] = useState(false)

  useEffect(() => {
    if (!authorized) {
      setLoading(false)
      return
    }
    let active = true
    fetchRecruitmentPipeline()
      .then((items) => {
        if (active) {
          setCandidates(items)
          setError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!active) return
        setCandidates([])
        setError(
          caught instanceof Error
            ? caught.message
            : 'The recruitment pipeline could not be loaded.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [authorized, refreshVersion])

  const visibleCandidates = useMemo(() => {
    const shortlist = isShortlistedPage
      ? candidates.filter(
          (candidate) => candidate.recruitment_stage?.toLocaleLowerCase() === 'shortlisted',
        )
      : candidates
    const filtered = screeningFilter === 'all'
      ? shortlist
      : shortlist.filter((candidate) => {
          if (screeningFilter === 'shortlisted') return candidate.screening_status === 'passed'
          if (screeningFilter === 'rejected') return candidate.screening_status === 'rejected'
          if (screeningFilter === 'needs_hr_review') {
            return candidate.screening_status === 'needs_hr_review'
          }
          if (screeningFilter === 'pending') return candidate.screening_status === 'pending'
          return candidate.screening_status === 'failed'
        })
    const query = search.trim().toLocaleLowerCase()
    if (!query) return filtered
    return filtered.filter((candidate) =>
      [
        candidate.candidate_name,
        candidate.email,
        candidate.phone,
        candidate.job_title,
        candidate.job_id,
        candidate.status,
        candidate.recruitment_stage,
        candidate.decision,
      ]
        .filter((value): value is string => Boolean(value))
        .join(' ')
        .toLocaleLowerCase()
        .includes(query),
    )
  }, [candidates, isShortlistedPage, search, screeningFilter])

  const openReport = async (workflowId: string) => {
    setReportLoading(true)
    setError(null)
    setNotice(null)
    try {
      const report = await fetchRecruitmentCandidateReport(workflowId)
      setSelected(report)
      setDecisionRemarks(report.decision_remarks ?? '')
    } catch (caught: unknown) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The candidate report could not be loaded.',
      )
    } finally {
      setReportLoading(false)
    }
  }

  const recordDecision = async (decision: 'accepted' | 'rejected') => {
    if (!selected) return
    setDecisionPending(true)
    setError(null)
    setNotice(null)
    try {
      const result = await saveRecruitmentDecision(
        selected.workflow_id,
        decision,
        decisionRemarks,
      )
      const report = await fetchRecruitmentCandidateReport(selected.workflow_id)
      setSelected(report)
      setDecisionRemarks(report.decision_remarks ?? '')
      setRefreshVersion((version) => version + 1)
      setNotice(
        result.email_status === 'sent'
          ? `Decision saved. The candidate status email was sent.`
          : 'Decision saved. Candidate email delivery was not confirmed.',
      )
    } catch (caught: unknown) {
      setError(
        caught instanceof AIRecruitmentApiError || caught instanceof Error
          ? caught.message
          : 'The HR decision could not be saved.',
      )
    } finally {
      setDecisionPending(false)
    }
  }

  const retryInvitation = async () => {
    if (!selected) return
    setInvitationRetryPending(true)
    setError(null)
    setNotice(null)
    try {
      const result = await retryAssessmentInvitation(selected.workflow_id)
      const report = await fetchRecruitmentCandidateReport(selected.workflow_id)
      setSelected(report)
      setRefreshVersion((version) => version + 1)
      setNotice(result.message)
    } catch (caught: unknown) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The assessment invitation retry could not be completed.',
      )
    } finally {
      setInvitationRetryPending(false)
    }
  }

  const retryScreening = async () => {
    if (!selected) return
    setScreeningRetryPending(true)
    setError(null)
    setNotice(null)
    try {
      const result = await retryCandidateScreening(selected.workflow_id)
      setRefreshVersion((version) => version + 1)
      setNotice(result.message)
    } catch (caught: unknown) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The resume screening retry could not be completed.',
      )
    } finally {
      setScreeningRetryPending(false)
    }
  }

  if (!authorized) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <ShieldCheck className="mx-auto text-amber-700" size={28} />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">HR access required</h1>
        <p className="mt-2 text-sm text-slate-600">
          Candidate reports and hiring decisions are available only to authorized HR users.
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
            {isShortlistedPage ? 'Shortlisted candidates' : 'Candidate pipeline'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isShortlistedPage
              ? 'Review candidates who completed the recruitment rounds and record the final HR decision.'
              : 'Review evidence and make the final human hiring decision.'}
          </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true)
            setRefreshVersion((version) => version + 1)
          }}
          disabled={loading}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm hover:border-indigo-200 hover:text-indigo-700 disabled:opacity-60"
        >
          {loading
            ? <LoaderCircle className="animate-spin" size={16} />
            : <RefreshCw size={16} />}
          Refresh
        </button>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap gap-3">
          <label className="relative block max-w-xl flex-1">
          <span className="sr-only">Search candidate pipeline</span>
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            size={17}
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search candidate, contact, or job opening"
            className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-800 outline-none focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-50"
          />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Screening filter
            <select
              value={screeningFilter}
              onChange={(event) => setScreeningFilter(event.target.value)}
              className="mt-1 min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
            >
              <option value="all">All screening statuses</option>
              <option value="shortlisted">Shortlisted</option>
              <option value="rejected">Rejected</option>
              <option value="needs_hr_review">Needs HR Review</option>
              <option value="pending">Pending Screening</option>
              <option value="failed">Failed</option>
            </select>
          </label>
        </div>

        {error && (
          <div
            className="mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
            role="alert"
          >
            <AlertCircle className="mt-0.5 shrink-0" size={17} />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={() => {
                setLoading(true)
                setRefreshVersion((version) => version + 1)
              }}
              className="font-semibold underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        )}
        {notice && (
          <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800" role="status">
            {notice}
          </p>
        )}

        {loading ? (
          <div className="flex min-h-56 items-center justify-center gap-3 text-sm text-slate-500" role="status">
            <LoaderCircle className="animate-spin text-indigo-600" size={22} />
            Loading candidates from PostgreSQL and Frappe HR…
          </div>
        ) : error ? null : visibleCandidates.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center text-center">
            <FileText className="text-indigo-500" size={26} />
            <h2 className="mt-3 text-sm font-semibold text-slate-800">
              {isShortlistedPage
                ? 'No shortlisted candidates'
                : candidates.length
                  ? 'No matching candidates'
                  : 'No recruitment workflows'}
            </h2>
            <p className="mt-1 max-w-md text-sm text-slate-500">
              {isShortlistedPage
                ? 'Candidates appear here when their Frappe application stage is Shortlisted.'
                : candidates.length
                  ? 'Change your search to see other candidates.'
                  : 'New applications appear here when the recruitment workflow is queued.'}
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[1050px] border-separate border-spacing-0 text-left">
              <thead>
                <tr className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="border-b border-slate-200 px-3 py-3">Candidate / contact</th>
                  <th className="border-b border-slate-200 px-3 py-3">Applied job</th>
                  <th className="border-b border-slate-200 px-3 py-3">Resume match</th>
                  <th className="border-b border-slate-200 px-3 py-3">
                    {isShortlistedPage ? 'Online assessment' : 'Aptitude'}
                  </th>
                  <th className="border-b border-slate-200 px-3 py-3">AI Interview</th>
                  <th className="border-b border-slate-200 px-3 py-3">Email status</th>
                  {isShortlistedPage && (
                    <th className="border-b border-slate-200 px-3 py-3">Final AI recommendation</th>
                  )}
                  <th className="border-b border-slate-200 px-3 py-3">HR decision</th>
                  <th className="border-b border-slate-200 px-3 py-3 text-right">Report</th>
                </tr>
              </thead>
              <tbody>
                {visibleCandidates.map((candidate) => (
                  <tr key={candidate.workflow_id}>
                    <td className="border-b border-slate-100 px-3 py-4">
                      <p className="font-semibold text-slate-800">{candidate.candidate_name}</p>
                      <p className="mt-1 text-xs text-slate-500">{candidate.email}</p>
                      <p className="mt-1 text-xs text-slate-500">{candidate.phone ?? 'Phone unavailable'}</p>
                    </td>
                    <td className="border-b border-slate-100 px-3 py-4">
                      <p className="text-sm font-medium text-slate-700">{candidate.job_title}</p>
                      <p className="mt-1 text-xs text-slate-500">{candidate.job_id}</p>
                    </td>
                    <td className="border-b border-slate-100 px-3 py-4 text-sm text-slate-700">
                      {candidate.resume_score === null
                        ? 'Pending screening'
                        : `${candidate.resume_score}%`}
                      <p className="mt-1 text-xs capitalize text-slate-500">
                        Screening: {candidate.screening_recommendation ?? candidate.screening_status.replaceAll('_', ' ')}
                      </p>
                    </td>
                    <td className="border-b border-slate-100 px-3 py-4">
                      <p className="text-sm text-slate-700">
                        {isShortlistedPage
                          ? candidate.assessment_score === null
                            ? 'Not available'
                            : `${candidate.assessment_score}%`
                          : candidate.aptitude_score === null
                            ? candidate.aptitude_status ?? 'Not started'
                            : `${candidate.aptitude_score} correct · ${candidate.aptitude_percentage}%`}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Invitation: {candidate.assessment_invitation_status ?? 'Not sent'}
                      </p>
                      {!isShortlistedPage && candidate.aptitude_passed !== null && (
                        <p className={`mt-1 text-xs font-semibold ${candidate.aptitude_passed ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {candidate.aptitude_passed ? 'Passed' : 'Failed'}
                        </p>
                      )}
                    </td>
                    <td className="border-b border-slate-100 px-3 py-4 text-sm text-slate-700">
                      {candidate.interview_score === null
                        ? candidate.interview_status ?? 'Locked until aptitude pass'
                        : `${candidate.interview_score}% · ${candidate.interview_status}`}
                    </td>
                    <td className="border-b border-slate-100 px-3 py-4 text-sm text-slate-700">
                      {candidate.resume_email_status === 'sent' ||
                        candidate.assessment_invitation_status === 'sent'
                        ? 'Accepted by Provider'
                        : candidate.resume_email_status ??
                          candidate.assessment_invitation_status ??
                          'Not sent'}
                    </td>
                    {isShortlistedPage && (
                      <td className="border-b border-slate-100 px-3 py-4 text-sm capitalize text-slate-700">
                        {candidate.recommendation ?? 'Not available'}
                      </td>
                    )}
                    <td className="border-b border-slate-100 px-3 py-4">
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold capitalize text-slate-700">
                        {stageLabel(candidate)}
                      </span>
                      {candidate.decision_maker && (
                        <p className="mt-1 text-[11px] text-slate-500">{candidate.decision_maker}</p>
                      )}
                    </td>
                    <td className="border-b border-slate-100 px-3 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => void openReport(candidate.workflow_id)}
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        <Eye size={14} /> View report
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {reportLoading && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/30" role="status">
          <div className="rounded-xl bg-white px-5 py-4 text-sm text-slate-600 shadow-xl">
            <LoaderCircle className="mr-2 inline animate-spin" size={16} />
            Loading the complete report…
          </div>
        </div>
      )}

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
            aria-labelledby="candidate-report-title"
            className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.15em] text-indigo-600">
                  Candidate evaluation
                </p>
                <h2 id="candidate-report-title" className="mt-1 text-xl font-bold text-slate-900">
                  {selected.candidate_name}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {selected.email} · {selected.phone ?? 'Phone unavailable'}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {selected.job_title} · {selected.job_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close candidate report"
                className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <ScoreCard label="Resume screening" value={selected.resume_score === null ? 'Pending' : `${selected.resume_score}%`} />
              <ScoreCard label="Total score" value={selected.total_score === null ? 'No scored rounds' : `${selected.total_score}%`} />
              <ScoreCard
                label="Assessment eligibility"
                value={selected.eligible_for_assessment === null
                  ? 'Not evaluated'
                  : selected.eligible_for_assessment
                    ? 'Eligible for assessment'
                    : 'HR review required'}
              />
              <ScoreCard
                label="Assessment invitation"
                value={selected.assessment_invitation_status ?? 'Not sent'}
              />
              <ScoreCard label="MCQ score" value={selected.aptitude_score === null ? 'Not completed' : `${selected.aptitude_score} correct · ${selected.aptitude_percentage}%`} />
              <ScoreCard label="Assessment total" value={selected.assessment_score === null ? 'Pending' : `${selected.assessment_score.toFixed(1)}% · ${selected.assessment_passed ? 'Passed' : 'Failed'}`} />
              <ScoreCard label="Coding score" value={selected.coding_score === null ? 'Pending' : `${selected.coding_score.toFixed(1)}%`} />
              <ScoreCard label="AI Interview" value={selected.interview_score === null ? selected.interview_status ?? 'Locked' : `${selected.interview_score}%`} />
              <ScoreCard label="AI recommendation" value={selected.recommendation ?? 'Not available'} />
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <ReportSection title="Resume-to-job match">
                <p className="text-sm text-slate-700">
                  Verified skills:{' '}
                  {Array.isArray(selected.resume_analysis.verified_skills)
                    ? selected.resume_analysis.verified_skills
                        .filter(isRecord)
                        .map((skill) => skill.name)
                        .filter((name): name is string => typeof name === 'string')
                        .join(', ') || 'No verified skills'
                    : 'No verified skills'}
                </p>
                <p className="mt-2 text-sm text-slate-700">
                  Required job skills: {stringList(selected.resume_analysis.criteria && isRecord(selected.resume_analysis.criteria)
                    ? selected.resume_analysis.criteria.required_skills
                    : undefined).join(', ') || 'Not available'}
                </p>
                <p className="mt-2 text-sm text-slate-700">
                  Verified matches: {stringList(selected.evaluation.strengths).join(', ') || 'Not available'}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  {selected.resume_analysis.experience_evidence
                    ? `Experience evidence: ${String(selected.resume_analysis.experience_evidence)}`
                    : 'No verified experience quote recorded.'}
                </p>
                {selected.screening_reasons.length > 0 && (
                  <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-slate-600">
                    {selected.screening_reasons.map((reason) => <li key={reason}>{reason}</li>)}
                  </ul>
                )}
                {selected.screening_error && (
                  <p className="mt-2 text-xs text-amber-800">
                    Screening requires review ({selected.screening_error.replaceAll('_', ' ')}).
                  </p>
                )}
                {selected.assessment_invitation_error && (
                  <p className="mt-2 text-xs text-rose-700">
                    Invitation delivery: {selected.assessment_invitation_error.replaceAll('_', ' ')}.
                  </p>
                )}
                {selected.resume_available && (
                  <a
                    href={`/api/hr/ai-recruitment/workflows/${encodeURIComponent(selected.workflow_id)}/resume`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-indigo-700 hover:text-indigo-900"
                  >
                    <FileText size={15} /> Download private resume
                  </a>
                )}
              </ReportSection>
              <ReportSection title="Strengths and weaknesses">
                <p className="text-sm font-semibold text-emerald-800">Strengths</p>
                <ul className="mt-1 list-inside list-disc text-sm text-slate-700">
                  {stringList(selected.evaluation.strengths).map((item) => <li key={item}>{item}</li>)}
                  {stringList(selected.evaluation.strengths).length === 0 && <li>No evaluated strengths recorded.</li>}
                </ul>
                <p className="mt-3 text-sm font-semibold text-amber-800">Areas for review</p>
                <ul className="mt-1 list-inside list-disc text-sm text-slate-700">
                  {stringList(selected.evaluation.weaknesses).map((item) => <li key={item}>{item}</li>)}
                  {stringList(selected.evaluation.weaknesses).length === 0 && <li>No evaluated weaknesses recorded.</li>}
                </ul>
              </ReportSection>
              <ReportSection title="Aptitude and interview feedback">
                <p className="text-sm text-slate-700">
                  Aptitude status: {selected.aptitude_passed === null
                    ? selected.aptitude_status ?? 'Not started'
                    : selected.aptitude_passed ? 'Passed' : 'Failed'}
                </p>
                <p className="mt-2 text-sm text-slate-700">
                  Technical skills assessment: {formatAssessment(selected.evaluation.technical_skills_assessment)}
                </p>
                <p className="mt-2 text-sm text-slate-700">
                  Communication assessment: {formatAssessment(selected.evaluation.communication_assessment)}
                </p>
                {selected.interview_transcript.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {selected.interview_transcript.map((item, index) => (
                      <div key={`${item.category}-${index}`} className="rounded-xl bg-slate-50 p-3">
                        <p className="text-xs font-semibold uppercase text-indigo-700">{item.category}</p>
                        <p className="mt-1 text-sm font-medium text-slate-800">{item.question}</p>
                        <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{item.answer}</p>
                        <p className="mt-2 text-xs text-slate-500">{item.evaluation || 'Feedback unavailable'}</p>
                      </div>
                    ))}
                  </div>
                )}
              </ReportSection>
              <ReportSection title="HR decision and audit trail">
                <p className="text-sm text-slate-700">
                  Current decision: <span className="font-semibold capitalize">{selected.decision ?? 'Pending'}</span>
                </p>
                {selected.decision_maker && (
                  <p className="mt-1 text-xs text-slate-500">
                    {selected.decision_maker} · {formatDate(selected.decided_at)}
                  </p>
                )}
                {selected.decision_remarks && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{selected.decision_remarks}</p>
                )}
                <label className="mt-4 block text-xs font-semibold text-slate-700">
                  Decision remarks
                  <textarea
                    rows={3}
                    maxLength={5000}
                    value={decisionRemarks}
                    onChange={(event) => setDecisionRemarks(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  />
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void recordDecision('accepted')}
                    disabled={decisionPending}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {decisionPending && <LoaderCircle className="animate-spin" size={14} />}
                    <CheckCircle2 size={14} /> Accept candidate
                  </button>
                  <button
                    type="button"
                    onClick={() => void recordDecision('rejected')}
                    disabled={decisionPending}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                  >
                    Reject candidate
                  </button>
                  {selected.eligible_for_assessment &&
                    selected.assessment_invitation_status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => void retryInvitation()}
                        disabled={invitationRetryPending}
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-amber-300 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60"
                      >
                        {invitationRetryPending && <LoaderCircle className="animate-spin" size={14} />}
                        Retry assessment invitation
                      </button>
                    )}
                  {(selected.screening_status === 'needs_hr_review' ||
                    selected.screening_status === 'failed') && (
                    <button
                      type="button"
                      onClick={() => void retryScreening()}
                      disabled={screeningRetryPending}
                      className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-amber-300 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-60"
                    >
                      {screeningRetryPending && (
                        <LoaderCircle className="animate-spin" size={14} />
                      )}
                      Retry resume screening
                    </button>
                  )}
                </div>
                {selected.audit_trail.length > 0 && (
                  <ul className="mt-4 space-y-2 border-t border-slate-200 pt-3">
                    {selected.audit_trail.map((event, index) => (
                      <li key={`${event.action}-${index}`} className="text-xs text-slate-600">
                        <span className="font-semibold">{event.action.replaceAll('_', ' ')}</span>
                        {' · '}{event.actor} · {formatDate(event.created_at)}
                      </li>
                    ))}
                  </ul>
                )}
              </ReportSection>
            </div>

            <p className="mt-5 rounded-xl bg-indigo-50 p-3 text-xs leading-5 text-indigo-900">
              AI output is decision support only. The authorized HR decision recorded above is the final hiring decision.
            </p>
            {error && <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>}
            {notice && <p className="mt-3 text-sm text-emerald-700" role="status">{notice}</p>}
          </section>
        </div>
      )}
    </div>
  )
}

function ScoreCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-sm font-semibold capitalize text-slate-800">{value}</p>
    </div>
  )
}

function ReportSection({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-slate-200 p-4">
      <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  )
}

function formatAssessment(value: unknown): string {
  if (typeof value === 'number') return `${value}%`
  if (typeof value === 'string') return value
  if (isRecord(value)) {
    return Object.entries(value)
      .map(([key, score]) => `${key.replaceAll('_', ' ')}: ${String(score ?? 'Not assessed')}`)
      .join(' · ')
  }
  return 'Not available'
}

export default CandidatesPage

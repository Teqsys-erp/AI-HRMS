import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  FileSearch,
  LoaderCircle,
  Sparkles,
  UserRoundCheck,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import BackButton from '../components/BackButton'
import {
  AIRecruitmentApiError,
  fetchAIInterviewOverview,
  fetchAIRecommendationDetail,
  fetchAIRecommendations,
  startAIInterview,
  type AIInterviewOverview,
  type AIRecommendation,
  type AIRecommendationDetail,
  type EligibleInterviewCandidate,
} from '../services/aiRecruitment'

const HR_ROLES = [
  'HR Admin',
  'HR Manager',
  'HR User',
  'Recruitment Manager',
  'System Manager',
  'Administrator',
]

const EMPTY_COUNTS = {
  eligible_candidates: 0,
  pending_interviews: 0,
  completed_interviews: 0,
  passed_interviews: 0,
  failed_interviews: 0,
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

function interviewStatus(candidate: EligibleInterviewCandidate) {
  if (candidate.interview_status === 'in_progress') return 'In Progress'
  if (candidate.interview_status === 'completed') return 'Completed'
  if (candidate.interview_status === 'invited') return 'Pending'
  if (candidate.interview_status === 'failed') return 'Invitation Failed'
  return 'Pending'
}

function statusStyle(status: string) {
  if (status === 'Completed') return 'bg-emerald-50 text-emerald-700'
  if (status === 'In Progress') return 'bg-indigo-50 text-indigo-700'
  if (status === 'Invitation Failed') return 'bg-rose-50 text-rose-700'
  return 'bg-amber-50 text-amber-800'
}

function AIRecruitmentPage() {
  const { session } = useAuth()
  const authorized = Boolean(session?.roles.some((role) => HR_ROLES.includes(role)))
  const [overview, setOverview] = useState<AIInterviewOverview>({
    counts: EMPTY_COUNTS,
    eligible_candidates: [],
  })
  const [recommendations, setRecommendations] = useState<AIRecommendation[]>([])
  const [loading, setLoading] = useState(true)
  const [recommendationsLoading, setRecommendationsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [recommendationsError, setRecommendationsError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [startingWorkflow, setStartingWorkflow] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [selectedDetail, setSelectedDetail] = useState<AIRecommendationDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  useEffect(() => {
    if (!authorized) {
      setLoading(false)
      setRecommendationsLoading(false)
      return
    }
    let active = true
    fetchAIInterviewOverview()
      .then((result) => {
        if (active) setOverview(result)
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : 'AI interview overview is unavailable.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    fetchAIRecommendations()
      .then((items) => {
        if (active) setRecommendations(items)
      })
      .catch((caught: unknown) => {
        if (active) {
          setRecommendationsError(
            caught instanceof Error
              ? caught.message
              : 'Final recommendations are unavailable.',
          )
        }
      })
      .finally(() => {
        if (active) setRecommendationsLoading(false)
      })
    return () => {
      active = false
    }
  }, [authorized, reload])

  const handleStartInterview = async (workflowId: string) => {
    setStartingWorkflow(workflowId)
    setActionMessage(null)
    setActionError(null)
    try {
      const result = await startAIInterview(workflowId)
      setActionMessage(result.message)
      setReload((current) => current + 1)
    } catch (caught: unknown) {
      setActionError(
        caught instanceof AIRecruitmentApiError || caught instanceof Error
          ? caught.message
          : 'The interview could not be started.',
      )
    } finally {
      setStartingWorkflow(null)
    }
  }

  const openDetail = async (workflowId: string) => {
    setSelectedDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    try {
      setSelectedDetail(await fetchAIRecommendationDetail(workflowId))
    } catch (caught: unknown) {
      setDetailError(
        caught instanceof Error
          ? caught.message
          : 'Interview results could not be loaded.',
      )
    } finally {
      setDetailLoading(false)
    }
  }

  if (!authorized) {
    return (
      <div className="mx-auto max-w-4xl rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <AlertCircle className="mx-auto text-rose-600" size={28} />
        <h2 className="mt-3 text-lg font-bold text-slate-900">HR access required</h2>
        <p className="mt-2 text-sm text-slate-600">
          AI interview management is available to authorized HR roles only.
        </p>
      </div>
    )
  }

  const overviewCards = [
    ['Eligible Candidates', overview.counts.eligible_candidates, 'text-indigo-700', 'bg-indigo-50'],
    ['Pending Interviews', overview.counts.pending_interviews, 'text-amber-700', 'bg-amber-50'],
    ['Completed Interviews', overview.counts.completed_interviews, 'text-sky-700', 'bg-sky-50'],
    ['Passed Interviews', overview.counts.passed_interviews, 'text-emerald-700', 'bg-emerald-50'],
    ['Failed Interviews', overview.counts.failed_interviews, 'text-rose-700', 'bg-rose-50'],
  ] as const

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="rounded-3xl bg-gradient-to-r from-[#101735] via-indigo-900 to-violet-800 p-6 text-white shadow-lg sm:p-8">
        <div className="flex items-start gap-4">
          <BackButton
            fallbackTo="/recruitment"
            label="Back"
          />
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/10">
            <Bot size={24} />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-200">
              Recruitment intelligence
            </p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">AI Interview Management</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-indigo-100/85">
              Start resume- and job-grounded interviews for candidates who have passed the configured resume and online assessment gates. Candidates receive a private interview link; HR retains final hiring authority.
            </p>
          </div>
        </div>
      </header>

      <section aria-labelledby="interview-overview-title">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="interview-overview-title" className="text-base font-bold text-slate-900">
            AI Interview Overview
          </h2>
          {loading && <LoaderCircle className="animate-spin text-slate-400" size={16} />}
        </div>
        {error && (
          <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
            {error}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {overviewCards.map(([label, count, textColor, background]) => (
            <article key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className={`mt-3 inline-flex min-w-12 items-center justify-center rounded-xl px-3 py-2 text-2xl font-bold ${textColor} ${background}`}>
                {count}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700">
              <UserRoundCheck size={19} />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">Eligible Candidates</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                Eligibility is rechecked by FastAPI when an interview is started.
              </p>
            </div>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
            {overview.counts.eligible_candidates}
          </span>
        </div>
        {actionMessage && (
          <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            {actionMessage}
          </p>
        )}
        {actionError && (
          <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
            {actionError}
          </p>
        )}
        {loading && (
          <p role="status" className="mt-6 flex items-center gap-2 text-sm text-slate-500">
            <LoaderCircle className="animate-spin" size={16} /> Loading server-verified candidates…
          </p>
        )}
        {!loading && !error && overview.eligible_candidates.length === 0 && (
          <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-7 text-center">
            <FileSearch className="mx-auto text-slate-300" size={25} />
            <p className="mt-3 text-sm font-semibold text-slate-700">No eligible candidates yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Candidates appear after passing their job-specific resume and online assessment thresholds.
            </p>
          </div>
        )}
        {!loading && overview.eligible_candidates.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-3 font-semibold">Candidate</th>
                  <th className="px-3 py-3 font-semibold">Applied Job</th>
                  <th className="px-3 py-3 text-right font-semibold">Resume Match</th>
                  <th className="px-3 py-3 text-right font-semibold">Assessment</th>
                  <th className="px-3 py-3 font-semibold">Interview Status</th>
                  <th className="px-3 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {overview.eligible_candidates.map((candidate) => {
                  const status = interviewStatus(candidate)
                  const completed = candidate.interview_status === 'completed'
                  const label = completed
                    ? 'View Result'
                    : candidate.interview_status === 'invited' ||
                        candidate.interview_status === 'in_progress'
                      ? 'Continue Interview'
                      : 'Start Interview'
                  return (
                    <tr key={candidate.workflow_id} className="border-b border-slate-50 last:border-0">
                      <td className="px-3 py-4">
                        <p className="font-semibold text-slate-900">{candidate.candidate_name}</p>
                        <p className="mt-1 text-[10px] text-slate-500">{candidate.email}</p>
                      </td>
                      <td className="px-3 py-4">
                        <p className="font-medium text-slate-800">{candidate.job_title}</p>
                        <p className="mt-1 text-[10px] text-slate-500">{candidate.job_id}</p>
                      </td>
                      <td className="px-3 py-4 text-right font-semibold text-slate-800">
                        {candidate.resume_score}%
                      </td>
                      <td className="px-3 py-4 text-right">
                        <p className="font-semibold text-slate-800">{candidate.assessment_score.toFixed(2)}%</p>
                        <p className="mt-1 text-[10px] text-slate-500">
                          MCQ {candidate.mcq_percentage.toFixed(1)}%
                          {candidate.coding_score === null
                            ? ' · code unscored'
                            : ` · code ${candidate.coding_score.toFixed(1)}%`}
                        </p>
                      </td>
                      <td className="px-3 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusStyle(status)}`}>
                          {status}
                        </span>
                        {candidate.interview_score !== null && (
                          <p className="mt-1 text-[10px] text-slate-500">
                            Score {candidate.interview_score}% · pass {candidate.interview_passing_percentage}%
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            completed
                              ? void openDetail(candidate.workflow_id)
                              : void handleStartInterview(candidate.workflow_id)
                          }
                          disabled={startingWorkflow !== null || loading}
                          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60"
                        >
                          {startingWorkflow === candidate.workflow_id && (
                            <LoaderCircle className="animate-spin" size={14} />
                          )}
                          {startingWorkflow === candidate.workflow_id
                            ? 'Starting…'
                            : label}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
            <CheckCircle2 size={19} />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900">Final Recommendations</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Completed interview evaluations are advisory. HR must explicitly accept a candidate before shortlist confirmation or congratulations email.
            </p>
          </div>
        </div>
        {recommendationsLoading && (
          <p role="status" className="mt-5 flex items-center gap-2 text-sm text-slate-500">
            <LoaderCircle className="animate-spin" size={16} /> Loading completed interview results…
          </p>
        )}
        {recommendationsError && (
          <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
            {recommendationsError}
          </p>
        )}
        {!recommendationsLoading && !recommendationsError && recommendations.length === 0 && (
          <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-7 text-center">
            <FileSearch className="mx-auto text-slate-300" size={25} />
            <p className="mt-3 text-sm font-semibold text-slate-700">No completed AI interviews</p>
            <p className="mt-1 text-xs text-slate-500">
              Final recommendations appear after interview answers have been evaluated.
            </p>
          </div>
        )}
        {!recommendationsLoading && recommendations.length > 0 && (
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {recommendations.map((item) => (
              <article key={item.workflow_id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{item.candidate_name}</h3>
                    <p className="mt-1 text-xs text-slate-500">{item.email}</p>
                    <p className="mt-1 text-xs font-medium text-indigo-700">{item.job_title}</p>
                  </div>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
                    {item.recommendation}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                  {[
                    ['Resume', `${item.resume_score}%`],
                    [
                      'Assessment',
                      item.assessment_score === null
                        ? '—'
                        : `${item.assessment_score.toFixed(1)}%`,
                    ],
                    ['Interview', `${item.interview_score}%`],
                    ['Final', `${item.final_score}%`],
                  ].map(([label, score]) => (
                    <div key={String(label)} className="rounded-lg bg-slate-50 p-2">
                      <p className="text-[10px] text-slate-500">{label}</p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">{score}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[10px] text-slate-500">
                  Assessment {item.assessment_passed === true
                    ? 'passed'
                    : item.assessment_passed === false
                      ? 'failed'
                      : 'not scored'}
                  {item.coding_score === null
                    ? ' · coding score pending'
                    : ` · coding ${item.coding_score.toFixed(1)}%`}
                </p>
                <p className="mt-1 text-[10px] text-slate-500">
                  Interview: {item.interview_status.replaceAll('_', ' ')} · Final recruitment:{' '}
                  {item.decision ? item.decision.replaceAll('_', ' ') : 'Pending HR decision'}
                </p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-500">{formatDate(item.completed_at)}</span>
                  <button
                    type="button"
                    onClick={() => void openDetail(item.workflow_id)}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                  >
                    View evaluation
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
        <Sparkles className="mt-0.5 shrink-0" size={15} />
        AI questions and evaluations are grounded in the uploaded resume and job data. AI recommendations do not make hiring decisions.
      </p>

      {(detailLoading || detailError || selectedDetail) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Interview result details">
          <section className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Completed AI interview</p>
                <h2 className="mt-1 text-xl font-bold text-slate-900">
                  {selectedDetail?.candidate_name ?? 'Interview evaluation'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedDetail(null)
                  setDetailError(null)
                }}
                aria-label="Close interview result"
                className="grid size-9 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <X size={17} />
              </button>
            </div>
            {detailLoading && <p className="mt-6 text-sm text-slate-500" role="status">Loading interview evaluation…</p>}
            {detailError && <p className="mt-6 rounded-xl bg-rose-50 p-4 text-sm text-rose-800" role="alert">{detailError}</p>}
            {selectedDetail && (
              <div className="mt-5 space-y-5">
                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="text-sm font-semibold text-slate-900">{selectedDetail.job_title}</p>
                  <p className="mt-1 text-xs text-slate-600">{selectedDetail.email}</p>
                  <p className="mt-3 text-sm font-bold text-indigo-700">
                    {selectedDetail.recommendation} · {selectedDetail.final_score}%
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Resume {selectedDetail.resume_score}% · Assessment {selectedDetail.assessment_score === null ? 'not scored' : `${selectedDetail.assessment_score.toFixed(1)}%`} · Interview {selectedDetail.interview_score}%
                  </p>
                </div>
                <section>
                  <h3 className="text-sm font-bold text-slate-900">Resume screening evidence</h3>
                  <ul className="mt-2 space-y-2">
                    {selectedDetail.matched_skills.map((skill) => (
                      <li key={skill.name} className="rounded-lg border border-emerald-100 bg-emerald-50/60 p-3 text-xs">
                        <strong className="text-emerald-800">Matched: {skill.name}</strong>
                        <p className="mt-1 text-slate-700">&ldquo;{skill.evidence}&rdquo;</p>
                      </li>
                    ))}
                    {selectedDetail.missing_skills.map((skill) => (
                      <li key={skill} className="rounded-lg border border-amber-100 bg-amber-50/60 p-3 text-xs text-amber-900">
                        No verified resume evidence found for: <strong>{skill}</strong>
                      </li>
                    ))}
                  </ul>
                </section>
                <section>
                  <h3 className="text-sm font-bold text-slate-900">Interview questions and answers</h3>
                  <div className="mt-2 space-y-3">
                    {selectedDetail.interview_transcript.map((entry, index) => (
                      <article key={`${entry.category}-${index}`} className="rounded-xl border border-slate-200 p-4">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">{entry.category}</p>
                        <p className="mt-1 text-sm font-semibold text-slate-900">{entry.question}</p>
                        <p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-slate-700">{entry.answer}</p>
                        {entry.evaluation && <p className="mt-3 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-600">{entry.evaluation}</p>}
                      </article>
                    ))}
                  </div>
                </section>
                <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                  <CheckCircle2 size={15} /> HR must review all rounds and make the final selection.
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

export default AIRecruitmentPage

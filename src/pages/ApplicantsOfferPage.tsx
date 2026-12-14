import { useEffect, useState } from 'react'
import { AlertCircle, LoaderCircle, RefreshCw, Send, ShieldCheck } from 'lucide-react'
import BackButton from '../components/BackButton'
import { useAuth } from '../auth/useAuth'
import {
  fetchRecruitmentPipeline,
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

function ApplicantsOfferPage() {
  const { session } = useAuth()
  const authorized = Boolean(session?.roles.some((role) => HR_ROLES.includes(role)))
  const [candidates, setCandidates] = useState<RecruitmentPipelineCandidate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (!authorized) return
    let active = true
    fetchRecruitmentPipeline()
      .then((items) => {
        if (active) {
          setCandidates(items.filter((candidate) => candidate.decision === 'accepted'))
          setError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!active) return
        setCandidates([])
        setError(
          caught instanceof Error
            ? caught.message
            : 'HR-approved candidates could not be loaded.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [authorized, refreshVersion])

  if (!authorized) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <ShieldCheck className="mx-auto text-amber-700" size={28} />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">HR access required</h1>
        <p className="mt-2 text-sm text-slate-600">
          Applicant offers are available only to authorized HR users.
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
            Appointment Letter
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            HR-approved candidates from the live recruitment pipeline.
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

      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
        Appointment letter creation and response status are not available from the connected
        backend. The existing recruitment decision endpoint does not expose offer
        management; no appointment letter or notification will be sent from this page.
      </section>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 shrink-0" size={17} />
          <span>{error}</span>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-900">HR-approved applicants</h2>
        </div>
        {loading ? (
          <div className="flex min-h-40 items-center justify-center gap-3 text-sm text-slate-500" role="status">
            <LoaderCircle className="animate-spin text-indigo-600" size={20} />
            Loading candidates…
          </div>
        ) : error ? null : candidates.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500">
            No HR-approved candidates are available.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="border-b border-slate-200 px-4 py-3">Candidate</th>
                  <th className="border-b border-slate-200 px-4 py-3">Job</th>
                  <th className="border-b border-slate-200 px-4 py-3">HR decision</th>
                  <th className="border-b border-slate-200 px-4 py-3">Offer status</th>
                  <th className="border-b border-slate-200 px-4 py-3">Management</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((candidate) => (
                  <tr key={candidate.workflow_id}>
                    <td className="border-b border-slate-100 px-4 py-4">
                      <p className="font-semibold text-slate-800">{candidate.candidate_name}</p>
                      <p className="mt-1 text-xs text-slate-500">{candidate.email}</p>
                    </td>
                    <td className="border-b border-slate-100 px-4 py-4 text-slate-700">
                      <p>{candidate.job_title}</p>
                      <p className="mt-1 text-xs text-slate-500">{candidate.job_id}</p>
                    </td>
                    <td className="border-b border-slate-100 px-4 py-4 capitalize text-slate-700">
                      {candidate.decision}
                    </td>
                    <td className="border-b border-slate-100 px-4 py-4 text-slate-500">
                      Not connected
                    </td>
                    <td className="border-b border-slate-100 px-4 py-4">
                      <button
                        type="button"
                        disabled
                        title="Offer management requires a backend offer integration"
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-400"
                      >
                        <Send size={14} /> Create offer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

export default ApplicantsOfferPage

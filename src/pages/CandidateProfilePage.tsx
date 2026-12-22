import { useEffect, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  Download,
  FileText,
  LoaderCircle,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import BackButton from '../components/BackButton'
import {
  fetchRecruitmentCandidateReport,
  fetchRecruitmentPipeline,
  retryCandidateEmail,
  type RecruitmentPipelineCandidate,
} from '../services/aiRecruitment'
import {
  fetchJobPosting,
  type JobPosting,
} from '../services/jobPostings'
import {
  fetchHRApplicationsForJob,
  type CandidateApplication,
} from '../services/hrDashboard'

const HR_ROLES = ['HR Manager', 'HR User', 'System Manager']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function formatData(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    const items = value.map(formatData).filter((item): item is string => Boolean(item))
    return items.length ? items.join('\n') : undefined
  }
  if (isRecord(value)) {
    const entries = Object.entries(value)
      .map(([key, item]) => {
        const content = formatData(item)
        return content ? `${key.replaceAll('_', ' ')}: ${content}` : ''
      })
      .filter(Boolean)
    return entries.length ? entries.join('\n') : undefined
  }
  return undefined
}

function verifiedSkills(value: unknown): Array<{ name: string; evidence: string }> {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!isRecord(item) || typeof item.name !== 'string') return []
    return [{
      name: item.name,
      evidence: typeof item.evidence === 'string' ? item.evidence : '',
    }]
  })
}

function formatDate(value?: string): string {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: value.includes('T') ? 'short' : undefined }).format(date)
}

function applicationStatus(application: CandidateApplication): string {
  return application.custom_application_status?.trim() || application.status || 'Unknown'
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

function ProfileSection({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function ProfileField({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">
        {value?.trim() || 'Not provided'}
      </p>
    </div>
  )
}

function CandidateProfilePage() {
  const { jobId = '', applicationId = '' } = useParams()
  const navigate = useNavigate()
  const { session } = useAuth()
  const authorized = Boolean(session?.roles.some((role) => HR_ROLES.includes(role)))
  const [job, setJob] = useState<JobPosting | null>(null)
  const [application, setApplication] = useState<CandidateApplication | null>(null)
  const [report, setReport] = useState<RecruitmentPipelineCandidate | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [emailRetryPending, setEmailRetryPending] = useState(false)
  const jobPath = `/recruitment/jobs/${encodeURIComponent(jobId)}`
  const returnToJob = () => navigate(jobPath, { replace: true })

  useEffect(() => {
    if (!authorized) return
    let active = true
    setLoading(true)
    setError(null)
    setAiError(null)
    setAiNotice(null)
    setJob(null)
    setApplication(null)
    setReport(null)

    const loadProfile = async () => {
      try {
        const [loadedJob, applications] = await Promise.all([
          fetchJobPosting(jobId),
          fetchHRApplicationsForJob(jobId),
        ])
        const selectedApplication = applications.find(
          (item) => item.name === applicationId && item.job_id === jobId,
        )
        if (!selectedApplication) {
          throw new Error('This application was not found for the selected job.')
        }
        if (!active) return
        setJob(loadedJob)
        setApplication(selectedApplication)

        try {
          const pipeline = await fetchRecruitmentPipeline()
          const workflow = pipeline.find(
            (item) => item.applicant_id === applicationId && item.job_id === jobId,
          )
          if (!workflow) {
            setAiNotice('No AI recruitment workflow is linked to this application yet.')
            return
          }
          const candidateReport = await fetchRecruitmentCandidateReport(workflow.workflow_id)
          if (
            candidateReport.applicant_id !== applicationId ||
            candidateReport.job_id !== jobId
          ) {
            throw new Error('The AI report did not match the selected application and job.')
          }
          if (active) setReport(candidateReport)
        } catch (caught: unknown) {
          if (active) {
            setAiError(
              caught instanceof Error
                ? caught.message
                : 'AI recruitment details could not be loaded.',
            )
          }
        }
      } catch (caught: unknown) {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : 'The selected candidate profile could not be loaded.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadProfile()
    return () => {
      active = false
    }
  }, [applicationId, authorized, jobId, refreshVersion])

  if (!authorized) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <ShieldCheck className="mx-auto text-amber-700" size={28} />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">HR access required</h1>
        <p className="mt-2 text-sm text-slate-600">
          Candidate profiles are available only to authorized HR users.
        </p>
      </section>
    )
  }

  if (loading) {
    return (
      <div className="flex min-h-72 items-center justify-center gap-3 text-sm text-slate-500" role="status">
        <LoaderCircle className="animate-spin text-indigo-600" size={22} />
        Loading candidate records…
      </div>
    )
  }

  if (error || !application || !job) {
    return (
      <section className="rounded-2xl border border-rose-200 bg-white p-6">
        <div role="alert" className="flex items-start gap-3 text-sm text-rose-800">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error ?? 'Candidate application details are unavailable.'}</span>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRefreshVersion((version) => version + 1)}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
          >
            Refresh
          </button>
          <BackButton fallbackTo={jobPath} label="Back to Job Details" />
        </div>
      </section>
    )
  }

  const analysis = report?.resume_analysis ?? {}
  const skills = verifiedSkills(analysis.verified_skills)
  const education = application.education ?? formatData(analysis.education)
  const experience = application.experience_years
    ? `${application.experience_years} years`
    : typeof analysis.experience_years === 'number'
      ? `${analysis.experience_years} years`
      : undefined
  const profileSkills = application.skills
    ?? (skills.length ? skills.map((skill) => skill.name).join(', ') : undefined)
  const resumePreviewUrl = trustedResumeUrl(application.resume_attachment)
  const resumeDownloadUrl = report?.resume_available
    ? `/api/hr/ai-recruitment/workflows/${encodeURIComponent(report.workflow_id)}/resume`
    : resumePreviewUrl

  const screeningStatusLabel =
    report?.screening_status === 'passed'
      ? 'Shortlisted'
      : report?.screening_status === 'rejected'
        ? 'Rejected'
        : report?.screening_status === 'needs_hr_review'
          ? 'Needs HR Review'
          : report?.screening_status === 'failed'
              ? 'Needs HR Review'
            : 'Pending Screening'

  const retryEmail = async (
    emailType: 'aptitude_invitation' | 'resume_rejection',
  ) => {
    if (!report) return
    setEmailRetryPending(true)
    setAiError(null)
    setAiNotice(null)
    try {
      const result = await retryCandidateEmail(
        report.workflow_id,
        emailType === 'aptitude_invitation' ? 'shortlisting' : 'rejection',
      )
      setAiNotice(result.message)
      setRefreshVersion((version) => version + 1)
    } catch (caught: unknown) {
      setAiError(
        caught instanceof Error
          ? caught.message
          : 'The failed email could not be retried.',
      )
    } finally {
      setEmailRetryPending(false)
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <BackButton fallbackTo={jobPath} label="Back to Job Details" />
        <button
          type="button"
          onClick={() => setRefreshVersion((version) => version + 1)}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700"
        >
          Refresh profile
        </button>
      </header>

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.15em] text-indigo-600">
          Candidate profile · Application {application.name}
        </p>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950">
              {report?.candidate_name ?? application.applicant_name ?? 'Candidate profile'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{job.job_title} · {job.name}</p>
          </div>
          <button
            type="button"
            onClick={returnToJob}
            aria-label="Close candidate profile"
            className="grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <X size={18} />
          </button>
        </div>
      </section>

      {aiError && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          AI recruitment details could not be fully loaded: {aiError}
        </p>
      )}
      {aiNotice && (
        <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          {aiNotice}
        </p>
      )}

      {report && !report.candidate_details_available && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Candidate details are unavailable from Frappe HR. Screening and email records
          from PostgreSQL remain visible.
          {report.candidate_details_error ? ` ${report.candidate_details_error}` : ''}
        </p>
      )}

      <ProfileSection title="Personal Details">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ProfileField label="Full Name" value={report?.candidate_name ?? application.applicant_name} />
          <ProfileField label="Email" value={report?.email ?? application.email_id} />
          <ProfileField label="Mobile" value={report?.phone ?? application.phone_number} />
          <ProfileField label="Address" value={application.address ?? application.current_location} />
        </div>
      </ProfileSection>

      <ProfileSection title="Professional Details">
        <div className="grid gap-3 sm:grid-cols-2">
          <ProfileField label="Education" value={education} />
          <ProfileField label="Experience" value={experience} />
          <ProfileField label="Skills" value={profileSkills} />
          <ProfileField
            label="Certifications"
            value={application.certifications ?? formatData(analysis.certifications)}
          />
          <div className="sm:col-span-2">
            <ProfileField
              label="Previous Employment"
              value={application.previous_employment ?? formatData(analysis.previous_employment)}
            />
          </div>
        </div>
        {skills.length > 0 && (
          <ul className="mt-4 space-y-2">
            {skills.map((skill, index) => (
              <li key={`${skill.name}-${index}`} className="rounded-xl bg-indigo-50/70 p-3">
                <p className="text-sm font-semibold text-indigo-900">{skill.name}</p>
                {skill.evidence && <p className="mt-1 text-xs leading-5 text-slate-600">{skill.evidence}</p>}
              </li>
            ))}
          </ul>
        )}
      </ProfileSection>

      <ProfileSection title="Application Details">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ProfileField label="Applied Job" value={`${job.job_title} (${job.name})`} />
          <ProfileField label="Application Date" value={formatDate(application.custom_application_date ?? application.creation)} />
          <ProfileField
            label="Application Status"
            value={report?.recruitment_stage ?? applicationStatus(application)}
          />
          <ProfileField
            label="Total Score"
            value={
              !report
                ? 'No AI scores'
                : report.total_score !== null
                  ? `${report.total_score}%`
                  : 'No scored rounds'
            }
          />
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Total Score is the rounded average of scored recruitment rounds; pending rounds are excluded.
        </p>
      </ProfileSection>

      <ProfileSection title="AI Resume Screening Details">
        {!report ? (
          <p className="text-sm text-slate-500">
            AI resume screening details are not available for this application.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <ProfileField
                label="Resume Matching Score"
                value={report.resume_score === null ? undefined : `${report.resume_score}%`}
              />
              <ProfileField label="Screening Status" value={screeningStatusLabel} />
              <ProfileField label="Screening Completed" value={formatDate(report.screening_completed_at ?? undefined)} />
              <ProfileField label="Workflow ID" value={report.workflow_id} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <ProfileField
                label="Job-specific Matching Details"
                value={formatData(analysis.criteria)}
              />
              <ProfileField
                label="Matched Skills"
                value={
                  report.matched_skills.length
                    ? report.matched_skills
                        .map((skill) => `${skill.name}: ${skill.evidence}`)
                        .join('\n')
                    : undefined
                }
              />
              <ProfileField
                label="Missing Skills"
                value={report.missing_skills.length ? report.missing_skills.join(', ') : undefined}
              />
              <ProfileField
                label="Education Evaluation"
                value={formatData(analysis.education)}
              />
              <ProfileField
                label="Experience Evaluation"
                value={
                  typeof analysis.experience_years === 'number'
                    ? `${analysis.experience_years} years${typeof analysis.experience_evidence === 'string' ? ` — ${analysis.experience_evidence}` : ''}`
                    : formatData(analysis.experience_evidence)
                }
              />
              <ProfileField
                label="Projects and Certifications"
                value={[
                  formatData(analysis.projects)
                    ? `Projects:\n${formatData(analysis.projects)}`
                    : '',
                  formatData(analysis.certifications)
                    ? `Certifications:\n${formatData(analysis.certifications)}`
                    : '',
                ].filter(Boolean).join('\n\n') || undefined}
              />
              <div className="sm:col-span-2">
                <ProfileField
                  label="AI Screening Summary"
                  value={
                    report.screening_reasons.length
                      ? report.screening_reasons.join('\n')
                      : report.screening_recommendation ?? undefined
                  }
                />
              </div>
            </div>
          </div>
        )}
      </ProfileSection>

      <ProfileSection title="Email Communication History">
        {!report || report.email_history.length === 0 ? (
          <p className="text-sm text-slate-500">
            No shortlist or rejection email communication has been recorded.
          </p>
        ) : (
          <div className="space-y-3">
            {report.email_history.map((email) => {
              const label =
                email.status === 'accepted_by_provider'
                  ? 'Accepted by Provider'
                  : email.status === 'delivered'
                    ? 'Delivered'
                    : email.status === 'retry_pending'
                      ? 'Retry Pending'
                    : email.status === 'failed'
                      ? 'Failed'
                      : 'Pending'
              return (
                <article
                  key={`${email.email_type}-${email.provider_reference ?? email.sent_at ?? email.status}`}
                  className="rounded-xl border border-slate-100 bg-slate-50/60 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                        <Mail size={15} className="text-indigo-600" />
                        {email.email_type === 'aptitude_invitation'
                          ? 'Shortlisting'
                          : email.email_type === 'resume_rejection'
                            ? 'Rejection'
                            : email.email_type === 'final_status_accepted'
                              ? 'Final acceptance'
                              : 'Final rejection'}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        Recipient: {email.recipient_email}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Subject: {email.subject}
                      </p>
                    </div>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-700">
                      {label}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-2">
                    <p>
                      {email.status === 'accepted_by_provider'
                        ? 'Accepted'
                        : 'Sent'}
                      : {formatDate(email.sent_at ?? undefined)}
                    </p>
                    <p>
                      {email.provider_reference?.startsWith('smtp-')
                        ? 'Internal SMTP reference'
                        : 'Provider reference'}
                      : {email.provider_reference ?? 'Not provided'}
                    </p>
                    {email.provider_response && (
                      <p className="sm:col-span-2">
                        Provider response: {email.provider_response}
                      </p>
                    )}
                    {email.error_code && (
                      <p className="text-rose-700">
                        Delivery error: {email.error_code.replaceAll('_', ' ')}
                      </p>
                    )}
                  </div>
                  {email.attempt_history.length > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-3">
                      <p className="text-xs font-semibold text-slate-600">
                        Email retry history
                      </p>
                      <ol className="mt-2 space-y-1">
                        {email.attempt_history.map((attempt) => (
                          <li
                            key={attempt.attempt_number}
                            className="text-xs text-slate-500"
                          >
                            Attempt {attempt.attempt_number}:{' '}
                            {attempt.status === 'accepted'
                              ? 'Accepted by Provider'
                              : attempt.status.replaceAll('_', ' ')}
                            {' · '}
                            {formatDate(attempt.started_at)}
                            {attempt.error_code
                              ? ` · ${attempt.error_code.replaceAll('_', ' ')}`
                              : ''}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {email.attempt_history.length === 0 && email.retry_count > 0 && (
                    <p className="mt-3 text-xs text-slate-500">
                      Per-attempt history is unavailable for this earlier email.
                    </p>
                  )}
                  {email.retryable &&
                    (email.email_type === 'aptitude_invitation' ||
                      email.email_type === 'resume_rejection') && (
                    <button
                      type="button"
                      onClick={() => void retryEmail(
                        email.email_type === 'aptitude_invitation'
                          ? 'aptitude_invitation'
                          : 'resume_rejection',
                      )}
                      disabled={emailRetryPending}
                      className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 disabled:opacity-60"
                    >
                      <RefreshCw size={14} />
                      Retry failed email
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </ProfileSection>

      <ProfileSection title="Resume">
        {resumePreviewUrl ? (
          <iframe
            title={`Resume preview for ${application.applicant_name ?? application.name}`}
            src={resumePreviewUrl}
            className="h-[520px] w-full rounded-xl border border-slate-200 bg-slate-50"
          />
        ) : (
          <div className="flex min-h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center">
            <FileText className="text-slate-400" size={25} />
            <p className="mt-2 text-sm font-semibold text-slate-700">Resume preview unavailable</p>
            <p className="mt-1 text-xs text-slate-500">
              The application service did not provide a previewable resume URL.
            </p>
          </div>
        )}
        {resumeDownloadUrl ? (
          <a
            href={resumeDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Download size={16} /> Download uploaded resume
          </a>
        ) : (
          <p className="mt-4 text-xs text-slate-500">Resume download is not available for this application.</p>
        )}
      </ProfileSection>

      <ProfileSection title="AI Recruitment">
        {!report ? (
          <p className="text-sm text-slate-500">
            AI recruitment scores and evaluations are not available for this application.
          </p>
        ) : (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <ProfileField label="Resume Screening" value={report.resume_score === null ? undefined : `${report.resume_score}%`} />
              <ProfileField label="Online Assessment" value={report.assessment_score === null ? undefined : `${report.assessment_score}%`} />
              <ProfileField label="Aptitude" value={report.aptitude_score === null ? undefined : `${report.aptitude_score} correct · ${report.aptitude_percentage ?? '—'}%`} />
              <ProfileField label="Coding" value={report.coding_score === null ? undefined : `${report.coding_score}%`} />
              <ProfileField label="AI Interview" value={report.interview_score === null ? undefined : `${report.interview_score}%`} />
              <ProfileField
                label="Aptitude Invitation"
                value={report.assessment_invitation_status ?? 'Not sent'}
              />
              <ProfileField
                label="Aptitude Link"
                value={
                  report.assessment_invitation_status === 'sent'
                    ? 'Secure link sent in the shortlist email'
                    : 'Link not sent'
                }
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-100 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Resume Analysis</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                  {formatData(analysis) ?? 'No resume analysis is available.'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Final Recommendation</h3>
                <p className="mt-2 text-sm font-semibold capitalize text-slate-800">
                  {report.recommendation ?? 'Not available'}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  HR decision: {report.decision ?? 'Pending'}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                AI Interview Evaluation
              </h3>
              {report.interview_transcript.length > 0 ? (
                <div className="mt-3 space-y-3">
                  {report.interview_transcript.map((entry, index) => (
                    <article key={`${entry.category}-${index}`} className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-indigo-700">{entry.category}</p>
                      <p className="mt-1 text-sm font-semibold text-slate-800">{entry.question}</p>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{entry.answer}</p>
                      <p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">
                        {entry.evaluation || 'Evaluation not provided'}
                      </p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-slate-500">No completed AI interview evaluation is available.</p>
              )}
              <p className="mt-4 whitespace-pre-wrap text-sm text-slate-700">
                {formatData(report.evaluation)}
              </p>
            </div>
          </div>
        )}
      </ProfileSection>
    </div>
  )
}

export default CandidateProfilePage

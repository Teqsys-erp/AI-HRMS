import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  AIRecruitmentApiError,
  startCandidateInterview,
  submitCandidateInterviewAnswer,
  type InterviewQuestion,
} from '../services/aiRecruitment'

function CandidateInterviewPage() {
  const [token] = useState(() => window.location.hash.slice(1))
  const [jobTitle, setJobTitle] = useState('')
  const [jobDescription, setJobDescription] = useState('')
  const [resumeProfile, setResumeProfile] = useState<Record<string, unknown>>({})
  const [questions, setQuestions] = useState<InterviewQuestion[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [savedQuestionIds, setSavedQuestionIds] = useState<Set<string>>(new Set())
  const [currentIndex, setCurrentIndex] = useState(0)
  const [loading, setLoading] = useState(Boolean(token))
  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState<string | null>(
    token ? null : 'This interview link is missing its private access token.',
  )

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    startCandidateInterview(token)
      .then((interview) => {
        if (controller.signal.aborted) return
        setJobTitle(interview.job_title)
        setJobDescription(interview.job_description)
        setResumeProfile(interview.resume_profile)
        setQuestions(interview.questions)
        const savedAnswers = Object.fromEntries(
          interview.saved_answers.map((answer) => [answer.question_id, answer.answer]),
        )
        setAnswers(savedAnswers)
        setSavedQuestionIds(
          new Set(interview.saved_answers.map((answer) => answer.question_id)),
        )
        const nextIndex = interview.questions.findIndex(
          (question) => !(question.id in savedAnswers),
        )
        setCurrentIndex(nextIndex === -1 ? interview.questions.length - 1 : nextIndex)
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return
        setError(
          caught instanceof AIRecruitmentApiError
            ? caught.message
            : 'The interview could not be loaded.',
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [token])

  const currentQuestion = questions[currentIndex]
  const currentAnswerSaved = currentQuestion
    ? savedQuestionIds.has(currentQuestion.id)
    : false
  const submitAnswer = async () => {
    if (!token || !currentQuestion) return
    const answer = answers[currentQuestion.id]?.trim() ?? ''
    if (!answer) {
      setError('Please enter an answer before continuing.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const result = await submitCandidateInterviewAnswer(
        token,
        currentQuestion.id,
        answer,
      )
      setSavedQuestionIds((current) => new Set(current).add(currentQuestion.id))
      if (result.status === 'completed') {
        setCompleted(true)
      } else {
        let updatedQuestions = questions
        const nextQuestion = result.next_question
        if (
          nextQuestion &&
          !questions.some((question) => question.id === nextQuestion.id)
        ) {
          updatedQuestions = [...questions, nextQuestion]
          setQuestions(updatedQuestions)
        }
        const next = updatedQuestions.findIndex(
          (question, index) =>
            index > currentIndex && !(question.id in answers),
        )
        if (next >= 0) setCurrentIndex(next)
        else if (currentIndex < updatedQuestions.length - 1) {
          setCurrentIndex(currentIndex + 1)
        }
      }
    } catch (caught: unknown) {
      if (
        caught instanceof AIRecruitmentApiError &&
        caught.code === 'interview_evaluation_pending'
      ) {
        setSavedQuestionIds((current) => new Set(current).add(currentQuestion.id))
      }
      setError(
        caught instanceof AIRecruitmentApiError
          ? caught.message
          : 'Your answer could not be saved. Please try again.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <Link to="/careers" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-indigo-700">
          <ArrowLeft size={16} /> Careers
        </Link>
        <section className="mt-6 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="bg-gradient-to-r from-[#101735] via-indigo-900 to-violet-800 px-6 py-7 text-white sm:px-9">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-200">AI-HRMS · Candidate interview</p>
            <h1 className="mt-3 text-2xl font-bold sm:text-3xl">Text-based role interview</h1>
            {jobTitle && <p className="mt-2 text-sm text-indigo-100">{jobTitle}</p>}
          </div>
          <div className="p-6 sm:p-9">
            {!loading && questions.length > 0 && (
              <section className="mb-6 grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Applied job
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    {jobDescription || 'Job description is not available.'}
                  </p>
                </div>
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Resume details used for this interview
                  </h2>
                  {Array.isArray(resumeProfile.verified_skills) &&
                    resumeProfile.verified_skills.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {resumeProfile.verified_skills.map((item, index) => {
                          if (
                            typeof item !== 'object' ||
                            item === null ||
                            !('name' in item) ||
                            typeof item.name !== 'string'
                          ) return null
                          return (
                            <span
                              key={`${item.name}-${index}`}
                              className="rounded-full bg-indigo-100 px-2.5 py-1 text-[10px] font-semibold text-indigo-800"
                            >
                              {item.name}
                            </span>
                          )
                        })}
                      </div>
                    )}
                  {Array.isArray(resumeProfile.projects) &&
                    resumeProfile.projects.map((item, index) => {
                      if (
                        typeof item !== 'object' ||
                        item === null ||
                        !('name' in item) ||
                        typeof item.name !== 'string'
                      ) return null
                      return (
                        <p key={`${item.name}-${index}`} className="mt-2 text-xs text-slate-600">
                          Project: <strong>{item.name}</strong>
                        </p>
                      )
                    })}
                  {!Array.isArray(resumeProfile.verified_skills) &&
                    !Array.isArray(resumeProfile.projects) && (
                      <p className="mt-2 text-xs text-slate-500">
                        No extracted resume profile was available.
                      </p>
                    )}
                </div>
              </section>
            )}
            {loading && (
              <div className="flex min-h-48 items-center justify-center gap-3 text-sm text-slate-500" role="status">
                <LoaderCircle className="animate-spin" size={18} /> Verifying your private interview link…
              </div>
            )}
            {!loading && error && questions.length === 0 && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800" role="alert">
                {error}
              </div>
            )}
            {!loading && !error && completed && (
              <div className="py-8 text-center" role="status">
                <CheckCircle2 className="mx-auto text-emerald-600" size={42} />
                <h2 className="mt-4 text-xl font-bold text-slate-900">Interview complete</h2>
                <p className="mt-2 text-sm text-slate-600">Your responses were saved. The hiring team will review the results.</p>
              </div>
            )}
            {!loading && !completed && currentQuestion && (
              <>
                <div className="flex items-center justify-between gap-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
                    Question {currentIndex + 1} of {questions.length} · {currentQuestion.category}
                  </p>
                  <span className="text-xs text-slate-500">{savedQuestionIds.size} saved</span>
                </div>
                <div
                  className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={questions.length}
                  aria-valuenow={savedQuestionIds.size}
                  aria-label="Interview progress"
                >
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{
                      width: `${Math.min(100, (savedQuestionIds.size / questions.length) * 100)}%`,
                    }}
                  />
                </div>
                <div className="mt-5 rounded-2xl bg-slate-50 p-5 sm:p-6">
                  <h2 className="text-lg font-semibold leading-7 text-slate-900">{currentQuestion.question}</h2>
                </div>
                <label className="mt-6 block text-sm font-semibold text-slate-800" htmlFor="candidate-answer">
                  Your answer
                  <textarea
                    id="candidate-answer"
                    rows={8}
                    maxLength={6000}
                    value={answers[currentQuestion.id] ?? ''}
                    disabled={currentAnswerSaved}
                    onChange={(event) =>
                      setAnswers((current) => ({
                        ...current,
                        [currentQuestion.id]: event.target.value,
                      }))
                    }
                    className="mt-2 w-full resize-y rounded-xl border border-slate-300 px-4 py-3 text-sm font-normal leading-6 text-slate-800 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-100 disabled:text-slate-500"
                    placeholder="Write your response…"
                  />
                </label>
                {error && <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <p className="inline-flex items-center gap-2 text-xs text-slate-500">
                    <ShieldCheck size={15} /> Your responses are private to the hiring team.
                  </p>
                  <button
                    type="button"
                    onClick={() => void submitAnswer()}
                    disabled={saving}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {saving ? <LoaderCircle className="animate-spin" size={16} /> : null}
                    {saving
                      ? 'Saving…'
                      : currentIndex === questions.length - 1
                        ? currentAnswerSaved
                          ? 'Retry final evaluation'
                          : 'Submit interview'
                        : 'Save and continue'}
                    {!saving && <ArrowRight size={16} />}
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}

export default CandidateInterviewPage

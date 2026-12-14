import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CheckCircle2, Clock3, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  AIRecruitmentApiError,
  saveCandidateAptitudeAnswer,
  saveCandidateCodingAnswer,
  startCandidateAptitude,
  submitCandidateAptitude,
  type CodingQuestion,
  type AptitudeQuestion,
} from '../services/aiRecruitment'

type AptitudeResult = Awaited<ReturnType<typeof submitCandidateAptitude>>

function CandidateAptitudePage() {
  const [token] = useState(() => window.location.hash.slice(1))
  const [jobTitle, setJobTitle] = useState('')
  const [questions, setQuestions] = useState<AptitudeQuestion[]>([])
  const [codingQuestions, setCodingQuestions] = useState<CodingQuestion[]>([])
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [codingAnswers, setCodingAnswers] = useState<Record<string, string>>({})
  const [savedCodingAnswers, setSavedCodingAnswers] = useState<Record<string, string>>({})
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [loading, setLoading] = useState(Boolean(token))
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null)
  const [savingCodingQuestionId, setSavingCodingQuestionId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<AptitudeResult | null>(null)
  const [error, setError] = useState<string | null>(
    token ? null : 'This assessment link is missing its private access token.',
  )
  const answersRef = useRef<Record<string, number>>({})
  const pendingSave = useRef<Promise<void> | null>(null)
  const submissionStarted = useRef(false)
  const expiryHandled = useRef(false)

  useEffect(() => {
    if (!token) return
    let active = true
    startCandidateAptitude(token)
      .then((exam) => {
        if (!active) return
        setJobTitle(exam.job_title)
        setQuestions(exam.questions)
        setCodingQuestions(exam.coding_questions)
        answersRef.current = exam.saved_answers
        setAnswers(exam.saved_answers)
        setCodingAnswers(
          Object.fromEntries(
            exam.coding_questions.map((question) => [
              question.id,
              exam.saved_coding_answers[question.id] ?? question.starter_code,
            ]),
          ),
        )
        setSavedCodingAnswers(exam.saved_coding_answers)
        setRemainingSeconds(exam.remaining_seconds)
      })
      .catch((caught: unknown) => {
        if (!active) return
        setError(
          caught instanceof AIRecruitmentApiError
            ? caught.message
            : 'The aptitude assessment could not be loaded.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [token])

  const submitExam = useCallback(async () => {
    if (!token || submissionStarted.current || result) return
    submissionStarted.current = true
    setSubmitting(true)
    setError(null)
    try {
      if (pendingSave.current) await pendingSave.current
      const submitted = await submitCandidateAptitude(token)
      setResult(submitted)
    } catch (caught: unknown) {
      submissionStarted.current = false
      setError(
        caught instanceof AIRecruitmentApiError
          ? caught.message
          : 'Your aptitude assessment could not be submitted. Please retry.',
      )
    } finally {
      setSubmitting(false)
    }
  }, [result, token])

  useEffect(() => {
    if (loading || !questions.length || result || submitting) return
    if (remainingSeconds <= 0) {
      if (!expiryHandled.current) {
        expiryHandled.current = true
        void submitExam()
      }
      return
    }
    const timer = window.setTimeout(
      () => setRemainingSeconds((remaining) => Math.max(0, remaining - 1)),
      1000,
    )
    return () => window.clearTimeout(timer)
  }, [loading, questions.length, remainingSeconds, result, submitExam, submitting])

  const selectAnswer = async (
    questionId: string,
    selectedOption: number,
  ) => {
    if (!token || savingQuestionId) return
    const updatedAnswers = {
      ...answersRef.current,
      [questionId]: selectedOption,
    }
    answersRef.current = updatedAnswers
    setAnswers(updatedAnswers)
    setSavingQuestionId(questionId)
    setError(null)
    const request = saveCandidateAptitudeAnswer(
      token,
      questionId,
      selectedOption,
    )
    pendingSave.current = request
    try {
      await request
    } catch (caught: unknown) {
      setError(
        caught instanceof AIRecruitmentApiError
          ? caught.message
          : 'Your answer could not be saved. Check your connection and retry.',
      )
    } finally {
      pendingSave.current = null
      setSavingQuestionId(null)
    }
  }

  const saveCode = async (questionId: string) => {
    if (!token || savingCodingQuestionId) return
    const sourceCode = codingAnswers[questionId] ?? ''
    if (!sourceCode.trim()) {
      setError('Enter a Python response before saving this coding answer.')
      return
    }
    setSavingCodingQuestionId(questionId)
    setError(null)
    try {
      await saveCandidateCodingAnswer(token, questionId, sourceCode)
      setSavedCodingAnswers((current) => ({ ...current, [questionId]: sourceCode }))
    } catch (caught: unknown) {
      setError(
        caught instanceof AIRecruitmentApiError
          ? caught.message
          : 'The coding answer could not be saved. Please retry.',
      )
    } finally {
      setSavingCodingQuestionId(null)
    }
  }

  const allCodingAnswersSaved = codingQuestions.every(
    (question) =>
      savedCodingAnswers[question.id] === codingAnswers[question.id],
  )

  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = remainingSeconds % 60

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-4xl">
        <Link
          to="/careers"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-indigo-700"
        >
          <ArrowLeft size={16} /> Careers
        </Link>
        <section className="mt-6 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-[#101735] via-indigo-900 to-violet-800 px-6 py-7 text-white sm:px-9">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-200">
                AI-HRMS · Aptitude assessment
              </p>
              <h1 className="mt-3 text-2xl font-bold sm:text-3xl">
                Role-specific aptitude examination
              </h1>
              {jobTitle && <p className="mt-2 text-sm text-indigo-100">{jobTitle}</p>}
            </div>
            {!loading && questions.length > 0 && !result && (
              <div
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold ${
                  remainingSeconds < 60 ? 'bg-rose-500/25 text-rose-100' : 'bg-white/10'
                }`}
                aria-live="polite"
                aria-label="Time remaining"
              >
                <Clock3 size={17} />
                {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
              </div>
            )}
          </div>
          <div className="space-y-5 p-6 sm:p-9">
            {loading && (
              <div
                className="flex min-h-48 items-center justify-center gap-3 text-sm text-slate-500"
                role="status"
              >
                <LoaderCircle className="animate-spin" size={18} />
                Verifying your private assessment link…
              </div>
            )}
            {!loading && error && questions.length === 0 && (
              <div
                className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800"
                role="alert"
              >
                {error}
              </div>
            )}
            {!loading && result && (
              <div className="py-8 text-center" role="status">
                <CheckCircle2
                  className={`mx-auto ${result.passed === true ? 'text-emerald-600' : 'text-amber-600'}`}
                  size={42}
                />
                <h2 className="mt-4 text-xl font-bold text-slate-900">
                  {result.status === 'awaiting_code_scoring'
                    ? 'Coding responses saved'
                    : result.status === 'failed'
                      ? 'Assessment incomplete'
                      : result.passed
                        ? 'Assessment passed'
                        : 'Assessment submitted'}
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  MCQ score: {result.mcq_score}/{questions.length} (
                  {result.mcq_percentage.toFixed(2)}%).
                </p>
                <p className="mt-2 text-sm text-slate-600">
                  {result.status === 'awaiting_code_scoring'
                    ? 'Your Python answers are stored but have not been executed or scored. The assessment cannot pass or unlock an interview until isolated coding scoring is available.'
                    : result.status === 'failed'
                      ? 'The assessment time ended before every required response was saved. The recruitment team can review the record.'
                      : result.passed
                        ? result.interview_status === 'invited'
                          ? 'You passed the assessment. The AI interview invitation has been sent.'
                          : 'You passed. The recruitment team will review the interview invitation status.'
                        : 'The recruitment team will review your result. You cannot retake this assessment.'}
                </p>
                {result.total_score !== null && (
                  <p className="mt-2 text-sm font-semibold text-slate-700">
                    Total assessment score: {result.total_score.toFixed(2)}%
                  </p>
                )}
                {result.email_status !== 'sent' && (
                  <p className="mt-2 text-xs text-amber-700">
                    Result email delivery was not confirmed.
                  </p>
                )}
              </div>
            )}
            {!loading && questions.length > 0 && !result && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
                  <span>{questions.length} multiple-choice questions · {codingQuestions.length} Python coding questions</span>
                  <span>{Object.keys(answers).length}/{questions.length} MCQ answers saved</span>
                </div>
                {questions.map((question, index) => (
                  <fieldset
                    key={question.id}
                    className="rounded-2xl border border-slate-200 p-5 sm:p-6"
                    disabled={submitting}
                  >
                    <legend className="px-1 text-sm font-semibold text-slate-900">
                      Question {index + 1} of {questions.length}
                    </legend>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {question.question}
                    </p>
                    <div className="mt-4 grid gap-2">
                      {question.options.map((option, optionIndex) => (
                        <label
                          key={`${question.id}-${optionIndex}`}
                          className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-3 py-3 text-sm text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/50"
                        >
                          <input
                            type="radio"
                            name={question.id}
                            value={optionIndex}
                            checked={answers[question.id] === optionIndex}
                            disabled={savingQuestionId !== null || submitting}
                            onChange={() =>
                              void selectAnswer(question.id, optionIndex)
                            }
                            className="mt-0.5 accent-indigo-600"
                          />
                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
                {codingQuestions.map((question, index) => (
                  <section
                    key={question.id}
                    className="rounded-2xl border border-indigo-100 bg-indigo-50/30 p-5 sm:p-6"
                  >
                    <h2 className="text-sm font-bold text-slate-900">
                      Python coding question {index + 1} of {codingQuestions.length}
                    </h2>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                      {question.prompt}
                    </p>
                    <label className="mt-4 block text-xs font-semibold text-slate-700">
                      Python answer
                      <textarea
                        rows={10}
                        maxLength={100_000}
                        value={codingAnswers[question.id] ?? question.starter_code}
                        disabled={submitting}
                        onChange={(event) => {
                          const code = event.target.value
                          setCodingAnswers((current) => ({
                            ...current,
                            [question.id]: code,
                          }))
                        }}
                        className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-slate-950 px-4 py-3 font-mono text-xs leading-5 text-slate-100 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                        spellCheck={false}
                      />
                    </label>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">
                        {savedCodingAnswers[question.id] === codingAnswers[question.id]
                          ? 'Answer saved · execution deferred'
                          : 'Not saved'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void saveCode(question.id)}
                        disabled={
                          savingCodingQuestionId !== null ||
                          submitting ||
                          !codingAnswers[question.id]?.trim()
                        }
                        className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 text-xs font-semibold text-indigo-700 disabled:opacity-50"
                      >
                        {savingCodingQuestionId === question.id && (
                          <LoaderCircle className="animate-spin" size={14} />
                        )}
                        {savingCodingQuestionId === question.id ? 'Saving…' : 'Save Python answer'}
                      </button>
                    </div>
                  </section>
                ))}
                {codingQuestions.length > 0 && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                    Python answers are persisted but are not executed in the FastAPI process. Assessment completion remains pending until isolated code scoring is deployed.
                  </p>
                )}
                {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <p className="inline-flex items-center gap-2 text-xs text-slate-500">
                    <ShieldCheck size={15} /> Answers are saved securely. You can resume before the timer expires.
                  </p>
                  <button
                    type="button"
                    onClick={() => void submitExam()}
                    disabled={
                      submitting ||
                      savingQuestionId !== null ||
                      savingCodingQuestionId !== null ||
                      !allCodingAnswersSaved
                    }
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting && <LoaderCircle className="animate-spin" size={16} />}
                    {submitting
                      ? 'Submitting…'
                      : allCodingAnswersSaved
                        ? 'Submit examination'
                        : 'Save all coding answers to submit'}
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

export default CandidateAptitudePage

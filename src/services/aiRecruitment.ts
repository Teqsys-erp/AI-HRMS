export type JobCriteria = {
  job_id: string
  required_skills: string[]
  minimum_experience_years: number | null
  required_education: string | null
  resume_score_threshold: number
  aptitude_passing_percentage: number
  interview_passing_percentage: number
  mcq_question_count: number
  coding_question_count: number
  coding_language: 'Python'
  enable_resume_based_interview: boolean
  final_recommendation_thresholds: {
    strongly_recommended: number
    recommended: number
    further_assessment: number
  }
  enabled: boolean
}

export type JobCriteriaInput = Omit<JobCriteria, 'job_id' | 'enabled'>

export type AIRecommendation = {
  workflow_id: string
  applicant_id: string
  candidate_name: string
  email: string
  job_id: string
  job_title: string
  resume_score: number
  assessment_score: number | null
  assessment_passed: boolean | null
  coding_score: number | null
  interview_status: string
  interview_score: number
  final_score: number
  recommendation: string
  decision: string | null
  completed_at: string
}

export type InterviewOverviewCounts = {
  eligible_candidates: number
  pending_interviews: number
  completed_interviews: number
  passed_interviews: number
  failed_interviews: number
}

export type EligibleInterviewCandidate = {
  workflow_id: string
  applicant_id: string
  candidate_name: string
  email: string
  job_id: string
  job_title: string
  resume_score: number
  mcq_score: number
  mcq_percentage: number
  coding_score: number | null
  assessment_score: number
  interview_status: string | null
  interview_score: number | null
  interview_passed: boolean | null
  interview_passing_percentage: number
}

export type AIInterviewOverview = {
  counts: InterviewOverviewCounts
  eligible_candidates: EligibleInterviewCandidate[]
}

export type InterviewQuestion = {
  id: string
  category: string
  question: string
}

export type AptitudeQuestion = {
  id: string
  question: string
  options: string[]
}

export type CodingQuestion = {
  id: string
  language: 'Python'
  prompt: string
  starter_code: string
}

export type AIRecommendationDetail = AIRecommendation & {
  resume_analysis: Record<string, unknown>
  matched_skills: Array<{ name: string; evidence: string }>
  missing_skills: string[]
  screening_reasons: string[]
  interview_transcript: Array<{
    question: string
    category: string
    answer: string
    evaluation: string
  }>
  evaluation: Record<string, unknown>
}

export type RecruitmentPipelineCandidate = {
  workflow_id: string
  applicant_id: string
  candidate_name: string
  email: string
  candidate_details_available: boolean
  candidate_details_error: string | null
  phone: string | null
  application_date: string | null
  resume_available: boolean
  job_id: string
  job_title: string
  status: string
  recruitment_stage: string | null
  resume_score: number | null
  total_score: number | null
  screening_status: string
  screening_completed_at: string | null
  eligible_for_assessment: boolean | null
  screening_recommendation: string | null
  screening_reasons: string[]
  screening_error: string | null
  matched_skills: Array<{ name: string; evidence: string }>
  missing_skills: string[]
  assessment_invitation_status: string | null
  assessment_invitation_error: string | null
  application_confirmation_status: string | null
  application_confirmation_error: string | null
  resume_email_status: string | null
  resume_email_error: string | null
  email_history: EmailCommunicationHistory[]
  resume_analysis: Record<string, unknown>
  aptitude_status: string | null
  aptitude_score: number | null
  aptitude_percentage: number | null
  aptitude_passed: boolean | null
  assessment_score: number | null
  assessment_passed: boolean | null
  coding_score: number | null
  interview_status: string | null
  interview_score: number | null
  final_score: number | null
  recommendation: string | null
  evaluation: Record<string, unknown>
  interview_transcript: Array<{
    question: string
    category: string
    answer: string
    evaluation: string
  }>
  audit_trail: Array<{
    actor: string
    action: string
    details: Record<string, unknown>
    created_at: string
  }>
  decision: string | null
  decision_maker: string | null
  decision_remarks: string | null
  decided_at: string | null
  created_at: string
}

export type EmailCommunicationAttempt = {
  attempt_number: number
  status: 'sending' | 'accepted' | 'failed'
  provider_status: 'accepted' | 'delivered' | 'failed' | null
  provider_reference: string | null
  provider_response: string | null
  error_code: string | null
  started_at: string
  completed_at: string | null
}

export type EmailCommunicationHistory = {
  email_type: string
  recipient_email: string
  subject: string
  status: 'pending' | 'retry_pending' | 'accepted_by_provider' | 'delivered' | 'failed'
  provider_reference: string | null
  provider_response: string | null
  error_code: string | null
  sent_at: string | null
  retry_count: number
  retryable: boolean
  attempt_history: EmailCommunicationAttempt[]
}

export class AIRecruitmentApiError extends Error {
  public readonly status?: number
  public readonly code?: string

  constructor(message: string, status?: number, code?: string) {
    super(message)
    this.name = 'AIRecruitmentApiError'
    this.status = status
    this.code = code
  }
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredString(record: JsonRecord, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || !value.trim()) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid data.')
  }
  return value
}

function requiredScore(record: JsonRecord, key: string): number {
  const value = record[key]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) {
    throw new AIRecruitmentApiError('AI recruitment service returned an invalid score.')
  }
  return value
}

function requiredInteger(
  record: JsonRecord,
  key: string,
  minimum: number,
  maximum: number,
  fallback: number,
): number {
  const value = record[key] === undefined ? fallback : record[key]
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid criteria.')
  }
  return value
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid data.')
  }
  return value
}

function parseCriteria(value: unknown): JobCriteria {
  if (
    !isRecord(value) ||
    !Array.isArray(value.required_skills) ||
    !isRecord(value.final_recommendation_thresholds)
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid criteria.')
  }
  const thresholds = value.final_recommendation_thresholds
  return {
    job_id: requiredString(value, 'job_id'),
    required_skills: stringArray(value.required_skills),
    minimum_experience_years:
      typeof value.minimum_experience_years === 'number'
        ? value.minimum_experience_years
        : null,
    required_education:
      typeof value.required_education === 'string' ? value.required_education : null,
    resume_score_threshold: requiredScore(value, 'resume_score_threshold'),
    aptitude_passing_percentage: requiredInteger(
      value,
      'aptitude_passing_percentage',
      0,
      100,
      70,
    ),
    interview_passing_percentage: requiredInteger(
      value,
      'interview_passing_percentage',
      0,
      100,
      70,
    ),
    mcq_question_count: requiredInteger(value, 'mcq_question_count', 1, 50, 20),
    coding_question_count: requiredInteger(
      value,
      'coding_question_count',
      1,
      10,
      2,
    ),
    coding_language:
      value.coding_language === undefined || value.coding_language === 'Python'
        ? 'Python'
        : (() => {
            throw new AIRecruitmentApiError('AI recruitment service returned invalid criteria.')
          })(),
    enable_resume_based_interview:
      value.enable_resume_based_interview === undefined
        ? true
        : typeof value.enable_resume_based_interview === 'boolean'
          ? value.enable_resume_based_interview
          : (() => {
              throw new AIRecruitmentApiError('AI recruitment service returned invalid criteria.')
            })(),
    final_recommendation_thresholds: {
      strongly_recommended: requiredScore(thresholds, 'strongly_recommended'),
      recommended: requiredScore(thresholds, 'recommended'),
      further_assessment: requiredScore(thresholds, 'further_assessment'),
    },
    enabled: value.enabled === true,
  }
}

function parseRecommendation(value: unknown): AIRecommendation {
  if (!isRecord(value)) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid data.')
  }
  const optionalPercentage = (key: string) => {
    const raw = value[key]
    if (raw === null || raw === undefined) return null
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 100) {
      throw new AIRecruitmentApiError('AI recruitment service returned an invalid score.')
    }
    return raw
  }
  const assessmentPassed = value.assessment_passed
  if (
    assessmentPassed !== null &&
    assessmentPassed !== undefined &&
    typeof assessmentPassed !== 'boolean'
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid assessment status.')
  }
  return {
    workflow_id: requiredString(value, 'workflow_id'),
    applicant_id: requiredString(value, 'applicant_id'),
    candidate_name: requiredString(value, 'candidate_name'),
    email: requiredString(value, 'email'),
    job_id: requiredString(value, 'job_id'),
    job_title: requiredString(value, 'job_title'),
    resume_score: requiredScore(value, 'resume_score'),
    assessment_score: optionalPercentage('assessment_score'),
    assessment_passed:
      typeof assessmentPassed === 'boolean' ? assessmentPassed : null,
    coding_score: optionalPercentage('coding_score'),
    interview_status: requiredString(value, 'interview_status'),
    interview_score: requiredScore(value, 'interview_score'),
    final_score: requiredScore(value, 'final_score'),
    recommendation: requiredString(value, 'recommendation'),
    decision: optionalString(value.decision),
    completed_at: requiredString(value, 'completed_at'),
  }
}

async function requestJson(
  path: string,
  init?: RequestInit,
  credentials: RequestCredentials = 'include',
  apiPrefix = '/api',
): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`${apiPrefix}${path}`, {
      ...init,
      credentials,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new AIRecruitmentApiError('Unable to reach the AI recruitment service.')
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid data.')
  }
  if (!response.ok) {
    const responseDetail = isRecord(payload)
      ? payload.detail ?? payload.error
      : undefined
    const detail = typeof responseDetail === 'string'
      ? responseDetail
      : isRecord(responseDetail) && typeof responseDetail.message === 'string'
        ? responseDetail.message
      : response.status === 401
        ? 'Sign in with an authorized HR account.'
        : response.status === 403
          ? 'Your account is not authorized to use AI recruitment.'
          : 'The AI recruitment request could not be completed.'
    const code =
      isRecord(responseDetail) && typeof responseDetail.code === 'string'
        ? responseDetail.code
        : undefined
    throw new AIRecruitmentApiError(detail, response.status, code)
  }
  return payload
}

export async function fetchJobCriteria(jobId: string): Promise<JobCriteria> {
  return parseCriteria(
    await requestJson(
      `/portal/recruitment/job-openings/${encodeURIComponent(jobId)}/ai-criteria`,
      undefined,
      'include',
      '/bff/api',
    ),
  )
}

export async function saveJobCriteria(
  jobId: string,
  criteria: JobCriteriaInput,
): Promise<JobCriteria> {
  return parseCriteria(
    await requestJson(
      `/portal/recruitment/job-openings/${encodeURIComponent(jobId)}/ai-criteria`,
      {
        method: 'PUT',
        body: JSON.stringify(criteria),
      },
      'include',
      '/bff/api',
    ),
  )
}

export async function fetchAIRecommendations(): Promise<AIRecommendation[]> {
  const payload = await requestJson('/hr/ai-recruitment/recommendations')
  if (!Array.isArray(payload)) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid data.')
  }
  return payload.map(parseRecommendation)
}

function parseEligibleInterviewCandidate(value: unknown): EligibleInterviewCandidate {
  if (!isRecord(value)) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid candidate data.')
  }
  const optionalNumber = (key: string) => {
    const raw = value[key]
    if (raw === null || raw === undefined) return null
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 100) {
      throw new AIRecruitmentApiError('AI recruitment service returned an invalid score.')
    }
    return raw
  }
  const interviewPassed = value.interview_passed
  const mcqPercentage = optionalNumber('mcq_percentage')
  const assessmentScore = optionalNumber('assessment_score')
  if (mcqPercentage === null || assessmentScore === null) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid candidate data.')
  }
  if (
    interviewPassed !== null &&
    interviewPassed !== undefined &&
    typeof interviewPassed !== 'boolean'
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid candidate data.')
  }
  return {
    workflow_id: requiredString(value, 'workflow_id'),
    applicant_id: requiredString(value, 'applicant_id'),
    candidate_name: requiredString(value, 'candidate_name'),
    email: requiredString(value, 'email'),
    job_id: requiredString(value, 'job_id'),
    job_title: requiredString(value, 'job_title'),
    resume_score: requiredScore(value, 'resume_score'),
    mcq_score: requiredScore(value, 'mcq_score'),
    mcq_percentage: mcqPercentage,
    coding_score: optionalNumber('coding_score'),
    assessment_score: assessmentScore,
    interview_status: optionalString(value.interview_status),
    interview_score: optionalNumber('interview_score'),
    interview_passed:
      typeof interviewPassed === 'boolean' ? interviewPassed : null,
    interview_passing_percentage: requiredScore(
      value,
      'interview_passing_percentage',
    ),
  }
}

export async function fetchAIInterviewOverview(): Promise<AIInterviewOverview> {
  const payload = await requestJson('/hr/ai-recruitment/interviews/overview')
  if (!isRecord(payload) || !Array.isArray(payload.eligible_candidates)) {
    throw new AIRecruitmentApiError('AI interview overview is unavailable.')
  }
  const rawCounts = payload.counts
  if (!isRecord(rawCounts)) {
    throw new AIRecruitmentApiError('AI interview overview returned invalid counts.')
  }
  const countKeys = [
    'eligible_candidates',
    'pending_interviews',
    'completed_interviews',
    'passed_interviews',
    'failed_interviews',
  ] as const
  const counts = Object.fromEntries(
    countKeys.map((key) => {
      const count = rawCounts[key]
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
        throw new AIRecruitmentApiError('AI interview overview returned invalid counts.')
      }
      return [key, count]
    }),
  ) as InterviewOverviewCounts
  return {
    counts,
    eligible_candidates: payload.eligible_candidates.map(parseEligibleInterviewCandidate),
  }
}

export async function startAIInterview(
  workflowId: string,
): Promise<{ status: string; email_status: string; message: string }> {
  const payload = await requestJson(
    `/hr/ai-recruitment/workflows/${encodeURIComponent(workflowId)}/interview/start`,
    { method: 'POST', body: JSON.stringify({}) },
  )
  if (!isRecord(payload)) {
    throw new AIRecruitmentApiError('The AI interview could not be started.')
  }
  return {
    status: requiredString(payload, 'status'),
    email_status: requiredString(payload, 'email_status'),
    message: requiredString(payload, 'message'),
  }
}

export async function fetchAIRecommendationDetail(
  workflowId: string,
): Promise<AIRecommendationDetail> {
  const payload = await requestJson(
    `/hr/ai-recruitment/recommendations/${encodeURIComponent(workflowId)}`,
  )
  if (!isRecord(payload)) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid details.')
  }
  const summary = parseRecommendation(payload)
  if (
    !isRecord(payload.resume_analysis) ||
    !Array.isArray(payload.matched_skills) ||
    !Array.isArray(payload.interview_transcript) ||
    !isRecord(payload.evaluation)
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid details.')
  }
  const matchedSkills = payload.matched_skills.map((item) => {
    if (!isRecord(item)) {
      throw new AIRecruitmentApiError('AI recruitment service returned invalid details.')
    }
    return {
      name: requiredString(item, 'name'),
      evidence: requiredString(item, 'evidence'),
    }
  })
  const transcript = payload.interview_transcript.map((item) => {
    if (!isRecord(item)) {
      throw new AIRecruitmentApiError('AI recruitment service returned invalid details.')
    }
    return {
      question: requiredString(item, 'question'),
      category: requiredString(item, 'category'),
      answer: requiredString(item, 'answer'),
      evaluation: typeof item.evaluation === 'string' ? item.evaluation : '',
    }
  })
  return {
    ...summary,
    resume_analysis: payload.resume_analysis,
    matched_skills: matchedSkills,
    missing_skills: stringArray(payload.missing_skills),
    screening_reasons: stringArray(payload.screening_reasons),
    interview_transcript: transcript,
    evaluation: payload.evaluation,
  }
}

export async function startCandidateInterview(token: string): Promise<{
  job_title: string
  job_description: string
  resume_profile: Record<string, unknown>
  questions: InterviewQuestion[]
  saved_answers: Array<{ question_id: string; answer: string }>
}> {
  const payload = await requestJson(
    '/candidate/interviews/start',
    { method: 'POST', body: JSON.stringify({ token }) },
    'omit',
  )
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.questions) ||
    !Array.isArray(payload.saved_answers) ||
    !isRecord(payload.resume_profile)
  ) {
    throw new AIRecruitmentApiError('The interview could not be loaded.')
  }
  const questions = payload.questions.map((item) => {
    if (!isRecord(item)) {
      throw new AIRecruitmentApiError('The interview returned invalid questions.')
    }
    return {
      id: requiredString(item, 'id'),
      category: requiredString(item, 'category'),
      question: requiredString(item, 'question'),
    }
  })
  const savedAnswers = payload.saved_answers.map((item) => {
    if (!isRecord(item)) {
      throw new AIRecruitmentApiError('The interview returned invalid saved answers.')
    }
    return {
      question_id: requiredString(item, 'question_id'),
      answer: requiredString(item, 'answer'),
    }
  })
  return {
    job_title: requiredString(payload, 'job_title'),
    job_description:
      typeof payload.job_description === 'string' ? payload.job_description : '',
    resume_profile: payload.resume_profile,
    questions,
    saved_answers: savedAnswers,
  }
}

export async function submitCandidateInterviewAnswer(
  token: string,
  questionId: string,
  answer: string,
): Promise<{
  status: 'in_progress' | 'completed'
  answered?: number
  total?: number
  next_question?: InterviewQuestion
}> {
  const payload = await requestJson(
    '/candidate/interviews/answers',
    {
      method: 'POST',
      body: JSON.stringify({ token, question_id: questionId, answer }),
    },
    'omit',
  )
  if (!isRecord(payload) || (payload.status !== 'in_progress' && payload.status !== 'completed')) {
    throw new AIRecruitmentApiError('The interview answer could not be saved.')
  }
  return {
    status: payload.status,
    answered: typeof payload.answered === 'number' ? payload.answered : undefined,
    total: typeof payload.total === 'number' ? payload.total : undefined,
    next_question:
      isRecord(payload.next_question)
        ? {
            id: requiredString(payload.next_question, 'id'),
            category: requiredString(payload.next_question, 'category'),
            question: requiredString(payload.next_question, 'question'),
          }
        : undefined,
  }
}

export async function startCandidateAptitude(token: string): Promise<{
  job_title: string
  duration_seconds: number
  remaining_seconds: number
  questions: AptitudeQuestion[]
  coding_questions: CodingQuestion[]
  saved_answers: Record<string, number>
  saved_coding_answers: Record<string, string>
}> {
  const payload = await requestJson(
    '/candidate/aptitude/start',
    { method: 'POST', body: JSON.stringify({ token }) },
    'omit',
  )
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.questions) ||
    !Array.isArray(payload.coding_questions) ||
    !isRecord(payload.saved_answers) ||
    !isRecord(payload.saved_coding_answers) ||
    typeof payload.duration_seconds !== 'number' ||
    typeof payload.remaining_seconds !== 'number'
  ) {
    throw new AIRecruitmentApiError('The aptitude assessment could not be loaded.')
  }
  const questions = payload.questions.map((item) => {
    if (
      !isRecord(item) ||
      !Array.isArray(item.options) ||
      item.options.length !== 4 ||
      !item.options.every((option) => typeof option === 'string')
    ) {
      throw new AIRecruitmentApiError('The aptitude assessment returned invalid questions.')
    }
    return {
      id: requiredString(item, 'id'),
      question: requiredString(item, 'question'),
      options: item.options,
    }
  })
  if (questions.length < 1 || questions.length > 50) {
    throw new AIRecruitmentApiError('The aptitude assessment question count is invalid.')
  }
  const codingQuestions = payload.coding_questions.map((item) => {
    if (
      !isRecord(item) ||
      item.language !== 'Python' ||
      typeof item.starter_code !== 'string'
    ) {
      throw new AIRecruitmentApiError('The coding assessment returned invalid questions.')
    }
    return {
      id: requiredString(item, 'id'),
      language: 'Python' as const,
      prompt: requiredString(item, 'prompt'),
      starter_code: item.starter_code,
    }
  })
  const savedAnswers: Record<string, number> = {}
  for (const [questionId, option] of Object.entries(payload.saved_answers)) {
    if (
      typeof option !== 'number' ||
      !Number.isInteger(option) ||
      option < 0 ||
      option > 3
    ) {
      throw new AIRecruitmentApiError('The saved aptitude answers are invalid.')
    }
    savedAnswers[questionId] = option
  }
  const savedCodingAnswers: Record<string, string> = {}
  for (const [questionId, code] of Object.entries(payload.saved_coding_answers)) {
    if (typeof code !== 'string') {
      throw new AIRecruitmentApiError('The saved coding answers are invalid.')
    }
    savedCodingAnswers[questionId] = code
  }
  return {
    job_title: requiredString(payload, 'job_title'),
    duration_seconds: payload.duration_seconds,
    remaining_seconds: payload.remaining_seconds,
    questions,
    coding_questions: codingQuestions,
    saved_answers: savedAnswers,
    saved_coding_answers: savedCodingAnswers,
  }
}

export async function saveCandidateAptitudeAnswer(
  token: string,
  questionId: string,
  selectedOption: number,
): Promise<void> {
  await requestJson(
    '/candidate/aptitude/answers',
    {
      method: 'POST',
      body: JSON.stringify({
        token,
        question_id: questionId,
        selected_option: selectedOption,
      }),
    },
    'omit',
  )
}

export async function saveCandidateCodingAnswer(
  token: string,
  questionId: string,
  sourceCode: string,
): Promise<void> {
  await requestJson(
    '/candidate/aptitude/coding-answers',
    {
      method: 'POST',
      body: JSON.stringify({
        token,
        question_id: questionId,
        source_code: sourceCode,
      }),
    },
    'omit',
  )
}

export async function submitCandidateAptitude(token: string): Promise<{
  status: 'completed' | 'awaiting_code_scoring' | 'failed'
  score: number
  mcq_score: number
  mcq_percentage: number
  percentage: number | null
  total_score: number | null
  passed: boolean | null
  email_status: string
  interview_status: string
}> {
  const payload = await requestJson(
    '/candidate/aptitude/submit',
    { method: 'POST', body: JSON.stringify({ token }) },
    'omit',
  )
  if (
    !isRecord(payload) ||
    (payload.status !== 'completed' &&
      payload.status !== 'awaiting_code_scoring' &&
      payload.status !== 'failed') ||
    typeof payload.score !== 'number' ||
    !Number.isInteger(payload.score) ||
    payload.score < 0 ||
    payload.score > 50 ||
    typeof payload.mcq_score !== 'number' ||
    !Number.isInteger(payload.mcq_score) ||
    payload.mcq_score < 0 ||
    payload.mcq_score > 50 ||
    typeof payload.mcq_percentage !== 'number' ||
    !Number.isFinite(payload.mcq_percentage) ||
    payload.mcq_percentage < 0 ||
    payload.mcq_percentage > 100 ||
    (payload.percentage !== null &&
      (typeof payload.percentage !== 'number' ||
        !Number.isFinite(payload.percentage) ||
        payload.percentage < 0 ||
        payload.percentage > 100)) ||
    (payload.total_score !== null &&
      (typeof payload.total_score !== 'number' ||
        !Number.isFinite(payload.total_score) ||
        payload.total_score < 0 ||
        payload.total_score > 100)) ||
    (payload.passed !== null && typeof payload.passed !== 'boolean')
  ) {
    throw new AIRecruitmentApiError('The aptitude assessment result is invalid.')
  }
  return {
    status: payload.status,
    score: payload.score,
    mcq_score: payload.mcq_score,
    mcq_percentage: payload.mcq_percentage,
    percentage: payload.percentage,
    total_score: payload.total_score,
    passed: payload.passed,
    email_status: requiredString(payload, 'email_status'),
    interview_status: requiredString(payload, 'interview_status'),
  }
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function optionalScore(value: unknown, key: string, maximum = 100): number | null {
  if (value === null || value === undefined) return null
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > maximum
  ) {
    throw new AIRecruitmentApiError(`AI recruitment service returned an invalid ${key}.`)
  }
  return value
}

function parsePipelineCandidate(value: unknown): RecruitmentPipelineCandidate {
  if (
    !isRecord(value) ||
    !isRecord(value.resume_analysis) ||
    !isRecord(value.evaluation) ||
    typeof value.resume_available !== 'boolean'
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned invalid candidate data.')
  }
  const aptitudePercentage =
    value.aptitude_percentage === null || value.aptitude_percentage === undefined
      ? null
      : value.aptitude_percentage
  const optionalPercentage = (key: string) => {
    const raw = value[key]
    if (raw === null || raw === undefined) return null
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 100) {
      throw new AIRecruitmentApiError('AI recruitment service returned an invalid score.')
    }
    return raw
  }
  const assessmentPassed = value.assessment_passed
  if (
    aptitudePercentage !== null &&
    (typeof aptitudePercentage !== 'number' ||
      !Number.isFinite(aptitudePercentage) ||
      aptitudePercentage < 0 ||
      aptitudePercentage > 100)
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned an invalid aptitude percentage.')
  }
  if (
    value.aptitude_passed !== null &&
    value.aptitude_passed !== undefined &&
    typeof value.aptitude_passed !== 'boolean'
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned an invalid aptitude result.')
  }
  if (
    assessmentPassed !== null &&
    assessmentPassed !== undefined &&
    typeof assessmentPassed !== 'boolean'
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned an invalid assessment result.')
  }
  const eligibleForAssessment = value.eligible_for_assessment
  if (
    eligibleForAssessment !== null &&
    eligibleForAssessment !== undefined &&
    typeof eligibleForAssessment !== 'boolean'
  ) {
    throw new AIRecruitmentApiError('AI recruitment service returned an invalid screening result.')
  }
  const parseTranscript = (raw: unknown) => {
    if (!Array.isArray(raw)) {
      throw new AIRecruitmentApiError('AI recruitment service returned an invalid interview report.')
    }
    return raw.map((item) => {
      if (!isRecord(item)) {
        throw new AIRecruitmentApiError('AI recruitment service returned an invalid interview report.')
      }
      return {
        question: requiredString(item, 'question'),
        category: requiredString(item, 'category'),
        answer: requiredString(item, 'answer'),
        evaluation: typeof item.evaluation === 'string' ? item.evaluation : '',
      }
    })
  }
  const auditTrail = value.audit_trail ?? []
  if (!Array.isArray(auditTrail)) {
    throw new AIRecruitmentApiError('AI recruitment service returned an invalid audit trail.')
  }
  return {
    workflow_id: requiredString(value, 'workflow_id'),
    applicant_id: requiredString(value, 'applicant_id'),
    candidate_name: requiredString(value, 'candidate_name'),
    email: requiredString(value, 'email'),
    candidate_details_available: value.candidate_details_available !== false,
    candidate_details_error: optionalString(value.candidate_details_error),
    phone: optionalString(value.phone),
    application_date: optionalString(value.application_date),
    resume_available: value.resume_available,
    job_id: requiredString(value, 'job_id'),
    job_title: requiredString(value, 'job_title'),
    status: requiredString(value, 'status'),
    recruitment_stage: optionalString(value.recruitment_stage),
    resume_score: optionalScore(value.resume_score, 'resume score'),
    total_score: optionalScore(value.total_score, 'total score'),
    screening_status: requiredString(value, 'screening_status'),
    screening_completed_at: optionalString(value.screening_completed_at),
    eligible_for_assessment:
      typeof eligibleForAssessment === 'boolean' ? eligibleForAssessment : null,
    screening_recommendation: optionalString(value.screening_recommendation),
    screening_reasons: stringArray(value.screening_reasons),
    screening_error: optionalString(value.screening_error),
    matched_skills: Array.isArray(value.matched_skills)
      ? value.matched_skills.map((item) => {
          if (!isRecord(item)) {
            throw new AIRecruitmentApiError(
              'AI recruitment service returned invalid matched skills.',
            )
          }
          return {
            name: requiredString(item, 'name'),
            evidence: requiredString(item, 'evidence'),
          }
        })
      : [],
    missing_skills: stringArray(value.missing_skills),
    assessment_invitation_status: optionalString(value.assessment_invitation_status),
    assessment_invitation_error: optionalString(value.assessment_invitation_error),
    application_confirmation_status: optionalString(
      value.application_confirmation_status,
    ),
    application_confirmation_error: optionalString(
      value.application_confirmation_error,
    ),
    resume_email_status: optionalString(value.resume_email_status),
    resume_email_error: optionalString(value.resume_email_error),
    email_history: Array.isArray(value.email_history)
      ? value.email_history.map((item) => {
          if (
            !isRecord(item) ||
            typeof item.email_type !== 'string' ||
            typeof item.recipient_email !== 'string' ||
            typeof item.subject !== 'string' ||
            typeof item.status !== 'string'
          ) {
            throw new AIRecruitmentApiError(
              'AI recruitment service returned invalid email history.',
            )
          }
          if (
            item.status !== 'pending' &&
            item.status !== 'retry_pending' &&
            item.status !== 'accepted_by_provider' &&
            item.status !== 'delivered' &&
            item.status !== 'failed'
          ) {
            throw new AIRecruitmentApiError(
              'AI recruitment service returned an invalid email status.',
            )
          }
          return {
            email_type: item.email_type,
            recipient_email: item.recipient_email,
            subject: item.subject,
            status: item.status,
            provider_reference: optionalString(item.provider_reference),
            provider_response: optionalString(item.provider_response),
            error_code: optionalString(item.error_code),
            sent_at: optionalString(item.sent_at),
            retry_count:
              typeof item.retry_count === 'number' &&
              Number.isInteger(item.retry_count)
                ? item.retry_count
                : 0,
            retryable: item.retryable === true,
            attempt_history: Array.isArray(item.attempt_history)
              ? item.attempt_history.map((attempt) => {
                  if (
                    !isRecord(attempt) ||
                    typeof attempt.attempt_number !== 'number' ||
                    !Number.isInteger(attempt.attempt_number) ||
                    typeof attempt.status !== 'string' ||
                    !['sending', 'accepted', 'failed'].includes(attempt.status) ||
                    typeof attempt.started_at !== 'string'
                  ) {
                    throw new AIRecruitmentApiError(
                      'AI recruitment service returned invalid email attempt history.',
                    )
                  }
                  const providerStatus = optionalString(attempt.provider_status)
                  if (
                    providerStatus !== null &&
                    !['accepted', 'delivered', 'failed'].includes(providerStatus)
                  ) {
                    throw new AIRecruitmentApiError(
                      'AI recruitment service returned an invalid provider status.',
                    )
                  }
                  return {
                    attempt_number: attempt.attempt_number,
                    status: attempt.status as 'sending' | 'accepted' | 'failed',
                    provider_status:
                      providerStatus as 'accepted' | 'delivered' | 'failed' | null,
                    provider_reference: optionalString(attempt.provider_reference),
                    provider_response: optionalString(attempt.provider_response),
                    error_code: optionalString(attempt.error_code),
                    started_at: attempt.started_at,
                    completed_at: optionalString(attempt.completed_at),
                  }
                })
              : [],
          }
        })
      : [],
    resume_analysis: value.resume_analysis,
    aptitude_status: optionalString(value.aptitude_status),
    aptitude_score: optionalScore(value.aptitude_score, 'aptitude score', 50),
    aptitude_percentage: aptitudePercentage,
    aptitude_passed:
      typeof value.aptitude_passed === 'boolean' ? value.aptitude_passed : null,
    assessment_score: optionalPercentage('assessment_score'),
    assessment_passed:
      typeof assessmentPassed === 'boolean' ? assessmentPassed : null,
    coding_score: optionalPercentage('coding_score'),
    interview_status: optionalString(value.interview_status),
    interview_score: optionalScore(value.interview_score, 'interview score'),
    final_score: optionalScore(value.final_score, 'final score'),
    recommendation: optionalString(value.recommendation),
    evaluation: value.evaluation,
    interview_transcript: parseTranscript(value.interview_transcript ?? []),
    audit_trail: auditTrail.map((item) => {
      if (!isRecord(item) || !isRecord(item.details)) {
        throw new AIRecruitmentApiError('AI recruitment service returned an invalid audit trail.')
      }
      return {
        actor: requiredString(item, 'actor'),
        action: requiredString(item, 'action'),
        details: item.details,
        created_at: requiredString(item, 'created_at'),
      }
    }),
    decision: optionalString(value.decision),
    decision_maker: optionalString(value.decision_maker),
    decision_remarks: optionalString(value.decision_remarks),
    decided_at: optionalString(value.decided_at),
    created_at: requiredString(value, 'created_at'),
  }
}

export async function fetchRecruitmentPipeline(): Promise<RecruitmentPipelineCandidate[]> {
  const payload = await requestJson('/hr/ai-recruitment/workflows')
  if (!Array.isArray(payload)) {
    throw new AIRecruitmentApiError('AI recruitment service returned an invalid pipeline.')
  }
  return payload.map(parsePipelineCandidate)
}

export async function fetchRecruitmentCandidateReport(
  workflowId: string,
): Promise<RecruitmentPipelineCandidate> {
  return parsePipelineCandidate(
    await requestJson(
      `/hr/ai-recruitment/workflows/${encodeURIComponent(workflowId)}`,
    ),
  )
}

export async function retryAssessmentInvitation(
  workflowId: string,
): Promise<{ status: string; message: string }> {
  const payload = await requestJson(
    `/hr/ai-recruitment/workflows/${encodeURIComponent(workflowId)}/assessment-invitation/retry`,
    { method: 'POST', body: JSON.stringify({}) },
  )
  if (!isRecord(payload)) {
    throw new AIRecruitmentApiError('The assessment invitation retry could not be completed.')
  }

  return {
    status: requiredString(payload, 'status'),
    message: requiredString(payload, 'message'),
  }
}

export async function retryCandidateEmail(
  workflowId: string,
  emailType: 'shortlisting' | 'rejection',
): Promise<{ status: string; message: string }> {
  const payload = await requestJson(
    `/hr/ai-recruitment/workflows/${encodeURIComponent(workflowId)}/email/retry`,
    {
      method: 'POST',
      body: JSON.stringify({ email_type: emailType }),
    },
  )
  if (
    !isRecord(payload) ||
    typeof payload.status !== 'string' ||
    typeof payload.message !== 'string'
  ) {
    throw new AIRecruitmentApiError(
      'AI recruitment service returned an invalid email retry response.',
    )
  }
  return { status: payload.status, message: payload.message }
}

export async function retryCandidateScreening(
  workflowId: string,
): Promise<{ status: string; message: string }> {
  const payload = await requestJson(
    `/hr/ai-recruitment/workflows/${encodeURIComponent(workflowId)}/screening/retry`,
    { method: 'POST' },
  )
  if (
    !isRecord(payload) ||
    typeof payload.status !== 'string' ||
    typeof payload.message !== 'string'
  ) {
    throw new AIRecruitmentApiError(
      'The resume screening retry could not be confirmed.',
    )
  }
  return { status: payload.status, message: payload.message }
}

export async function saveRecruitmentDecision(
  workflowId: string,
  decision: 'accepted' | 'rejected',
  remarks: string,
): Promise<{ decision: string; decision_maker: string; decided_at: string; email_status: string }> {
  const payload = await requestJson(
    `/hr/ai-recruitment/workflows/${encodeURIComponent(workflowId)}/decision`,
    {
      method: 'PUT',
      body: JSON.stringify({ decision, remarks }),
    },
  )
  if (!isRecord(payload)) {
    throw new AIRecruitmentApiError('The HR decision could not be saved.')
  }
  return {
    decision: requiredString(payload, 'decision'),
    decision_maker: requiredString(payload, 'decision_maker'),
    decided_at: requiredString(payload, 'decided_at'),
    email_status: requiredString(payload, 'email_status'),
  }
}

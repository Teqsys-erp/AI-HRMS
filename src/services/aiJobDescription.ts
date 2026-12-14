export type JobDescriptionGenerationInput = {
  job_title: string
  department: string
  designation: string
  job_level: string
  location: string
  employment_type: string
  minimum_experience: number | null
  maximum_experience: number | null
  required_skills: string
  preferred_skills: string
  education_requirements: string
  salary_range: string
  additional_requirements: string
  approved_what_we_offer: string
}

export class JobDescriptionGenerationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'JobDescriptionGenerationError'
  }
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getApiBaseUrl(): string {
  const configuredUrl = import.meta.env.VITE_CAREERS_API_BASE_URL?.trim()
  if (!configuredUrl) {
    throw new JobDescriptionGenerationError(
      'AI job description service is not configured. Set VITE_CAREERS_API_BASE_URL.',
    )
  }
  return configuredUrl.replace(/\/+$/, '')
}

function errorMessage(payload: unknown, status: number): string {
  if (isRecord(payload) && typeof payload.detail === 'string') {
    return payload.detail
  }
  if (isRecord(payload) && Array.isArray(payload.detail)) {
    const messages = payload.detail
      .filter(isRecord)
      .map((item) => item.msg)
      .filter((message): message is string => typeof message === 'string')
    if (messages.length) return messages.join(' ')
  }
  if (status === 503) {
    return 'Ollama is unavailable or the configured model is not installed. Check the FastAPI and Ollama services.'
  }
  if (status === 502) {
    return 'Ollama could not produce a valid job description. Please try again.'
  }
  return 'The job description could not be generated. Please check the job details and try again.'
}

export async function generateJobDescription(
  input: JobDescriptionGenerationInput,
): Promise<string> {
  const apiBaseUrl = getApiBaseUrl()
  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}/api/ai/job-description`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
      credentials: 'omit',
      cache: 'no-store',
    })
  } catch {
    throw new JobDescriptionGenerationError(
      'Unable to reach the AI job description service.',
    )
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new JobDescriptionGenerationError(
      'The AI job description service returned an invalid response.',
    )
  }

  if (!response.ok) {
    throw new JobDescriptionGenerationError(
      errorMessage(payload, response.status),
    )
  }
  if (
    !isRecord(payload) ||
    typeof payload.job_description !== 'string' ||
    !payload.job_description.trim()
  ) {
    throw new JobDescriptionGenerationError(
      'The AI service did not return a job description.',
    )
  }
  return payload.job_description.trim()
}

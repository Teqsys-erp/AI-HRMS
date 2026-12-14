export type RegistrationPayload = {
  fullName: string
  username: string
  email: string
  password: string
  confirmPassword: string
  acceptTerms: boolean
}

export type RegistrationResult = {
  status: string
  account: string
}

export class RegistrationApiError extends Error {
  public status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'RegistrationApiError'
    this.status = status
  }
}

export async function registerAccount(
  payload: RegistrationPayload,
): Promise<RegistrationResult> {
  let response: Response

  try {
    response = await fetch('/api/public/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      body: JSON.stringify({
        full_name: payload.fullName,
        username: payload.username,
        email: payload.email,
        password: payload.password,
        confirm_password: payload.confirmPassword,
        accept_terms: payload.acceptTerms,
      }),
    })
  } catch {
    throw new RegistrationApiError(
      'Unable to reach the registration service. Please try again.',
    )
  }

  let result: { status?: string; account?: string; detail?: string } | null = null
  try {
    result = (await response.json()) as {
      status?: string
      account?: string
      detail?: string
    }
  } catch {
    result = null
  }

  if (!response.ok) {
    throw new RegistrationApiError(
      typeof result?.detail === 'string'
        ? result.detail
        : 'Unable to create your account.',
      response.status,
    )
  }

  if (response.status !== 201 || !result?.account) {
    throw new RegistrationApiError(
      'The backend did not confirm account creation.',
      response.status,
    )
  }

  return {
    status: result.status ?? 'Account created',
    account: result.account,
  }
}

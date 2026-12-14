export type AuthSession = {
  authenticated: boolean
  user?: string
  fullName?: string
  roles: string[]
}

export class AuthApiError extends Error {
  public status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'AuthApiError'
    this.status = status
  }
}

async function readJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

export async function login(
  identifier: string,
  password: string,
): Promise<{ fullName: string; roles: string[] }> {
  const response = await fetch('/bff/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usr: identifier, pwd: password }),
  })

  const payload = await readJson<{ fullName?: string; roles?: string[]; error?: string }>(
    response,
  )

  if (!response.ok) {
    throw new AuthApiError(
      payload?.error ?? 'Unable to sign in. Please try again.',
      response.status,
    )
  }

  return {
    fullName: payload?.fullName ?? identifier,
    roles: Array.isArray(payload?.roles) ? payload.roles : [],
  }
}

export async function getSession(): Promise<AuthSession> {
  const response = await fetch('/bff/api/auth/session', {
    credentials: 'include',
    cache: 'no-store',
  })

  if (response.status === 401) {
    return { authenticated: false, roles: [] }
  }

  const payload = await readJson<{
    authenticated?: boolean
    user?: string
    roles?: string[]
  }>(response)

  if (!response.ok || !payload?.authenticated) {
    throw new AuthApiError('Unable to verify the signed-in session.', response.status)
  }

  return {
    authenticated: true,
    user: payload.user,
    roles: Array.isArray(payload.roles) ? payload.roles : [],
  }
}

export async function logout(): Promise<void> {
  const response = await fetch('/bff/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  })

  if (!response.ok) {
    throw new AuthApiError('Unable to sign out. Please try again.', response.status)
  }
}

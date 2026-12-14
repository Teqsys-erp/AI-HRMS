import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  getSession,
  login,
  logout,
  type AuthSession,
} from '../services/auth'
import { AuthContext } from './AuthContextType'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [loginError, setLoginError] = useState<string | null>(null)

  const refreshSession = useCallback(async () => {
    setLoading(true)
    try {
      const nextSession = await getSession()
      setSession(nextSession.authenticated ? nextSession : null)
      return nextSession
    } catch {
      setSession(null)
      return { authenticated: false, roles: [] } satisfies AuthSession
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshSession()
  }, [refreshSession])

  const signIn = useCallback(async (identifier: string, password: string) => {
    setLoginError(null)
    const loginResult = await login(identifier, password)
    const nextSession = await getSession()
    if (!nextSession.authenticated) {
      throw new Error('Authentication succeeded, but the session could not be verified.')
    }
    setSession({
      ...nextSession,
      fullName: loginResult.fullName,
      roles: loginResult.roles.length > 0 ? loginResult.roles : nextSession.roles,
    })
    return nextSession
  }, [])

  const signOut = useCallback(async () => {
    await logout()
    setSession(null)
  }, [])

  const clearLoginError = useCallback(() => setLoginError(null), [])

  const value = useMemo(
    () => ({
      session,
      loading,
      loginError,
      signIn,
      signOut,
      refreshSession,
      clearLoginError,
    }),
    [session, loading, loginError, signIn, signOut, refreshSession, clearLoginError],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}


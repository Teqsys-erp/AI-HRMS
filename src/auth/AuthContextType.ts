import { createContext } from 'react'
import type { AuthSession } from '../services/auth'

export type AuthContextValue = {
  session: AuthSession | null
  loading: boolean
  loginError: string | null
  signIn: (identifier: string, password: string) => Promise<AuthSession>
  signOut: () => Promise<void>
  refreshSession: () => Promise<AuthSession>
  clearLoginError: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

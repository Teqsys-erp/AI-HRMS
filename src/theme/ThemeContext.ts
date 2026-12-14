import { createContext } from 'react'

export type AppTheme = 'light' | 'dark'

export type ThemeContextValue = {
  theme: AppTheme
  setTheme: (theme: AppTheme) => void
  persistenceError: string | null
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

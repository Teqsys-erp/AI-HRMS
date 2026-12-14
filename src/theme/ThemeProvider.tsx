import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext, type AppTheme } from './ThemeContext'

const THEME_STORAGE_KEY = 'ai-hrms.theme'

function getInitialTheme(): AppTheme {
  const documentTheme = document.documentElement.dataset.theme
  if (documentTheme === 'dark' || documentTheme === 'light') return documentTheme

  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(getInitialTheme)
  const [persistenceError, setPersistenceError] = useState<string | null>(null)

  const setTheme = useCallback((nextTheme: AppTheme) => {
    document.documentElement.dataset.theme = nextTheme
    document.documentElement.style.colorScheme = nextTheme
    setThemeState(nextTheme)
    setPersistenceError(null)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme)
    } catch {
      setPersistenceError('Theme changed for this session, but could not be saved in this browser.')
    }
  }, [])

  const value = useMemo(
    () => ({ theme, setTheme, persistenceError }),
    [theme, setTheme, persistenceError],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

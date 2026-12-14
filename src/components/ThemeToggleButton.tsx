import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../theme/useTheme'

type ThemeToggleButtonProps = {
  className?: string
}

function ThemeToggleButton({ className = '' }: ThemeToggleButtonProps) {
  const { theme, setTheme } = useTheme()
  const nextTheme = theme === 'dark' ? 'light' : 'dark'

  return (
    <button
      type="button"
      className={`theme-toggle-button ${className}`}
      onClick={() => setTheme(nextTheme)}
      aria-label={`Switch to ${nextTheme} mode`}
      aria-pressed={theme === 'dark'}
      title={`Switch to ${nextTheme} mode`}
    >
      {theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  )
}

export default ThemeToggleButton

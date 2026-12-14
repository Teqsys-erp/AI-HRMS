import { useState, type FormEvent } from 'react'
import {
  Check,
  CircleHelp,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  UserRound,
  X,
} from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useTheme } from '../theme/useTheme'
import NotificationCenter from './NotificationCenter'

type AppHeaderProps = {
  onMenuClick: () => void
}

const pageTitles: Record<string, string> = {
  '/workspace': 'Home',
  '/hr-dashboard': 'Dashboard',
  '/recruitment': 'Recruitment',
  '/jobs': 'Job Openings',
  '/candidates': 'Candidates',
  '/shortlisted': 'Shortlisted',
  '/background-verification': 'Background Verification',
  '/applicants-offer': 'Appointment Letter',
  '/interviews': 'Interview Management',
  '/ai-recruitment': 'AI Screening & Recommendations',
  '/employees': 'Employee Dashboard',
  '/assistant': 'AI HR Assistant',
  '/help': 'Help Center',
}

function AppHeader({ onMenuClick }: AppHeaderProps) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const { session, signOut } = useAuth()
  const { theme, setTheme, persistenceError } = useTheme()
  const [query, setQuery] = useState(
    new URLSearchParams(search).get('q') ?? '',
  )
  const [activePanel, setActivePanel] = useState<'notifications' | 'theme' | 'profile' | null>(null)
  const title = pathname.includes('/applicants/')
    ? 'Candidate Profile'
    : pathname.startsWith('/recruitment/jobs/') || pathname.startsWith('/jobs/')
      ? 'Job Details'
      : pageTitles[pathname] ?? 'Workspace'
  const displayName = session?.fullName ?? session?.user ?? 'Workspace user'
  const initials = displayName
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setActivePanel(null)
    const trimmed = query.trim()
    navigate(trimmed ? `/hr-dashboard?q=${encodeURIComponent(trimmed)}` : '/hr-dashboard')
  }

  const handleLogout = async () => {
    try {
      await signOut()
    } finally {
      window.location.assign('/login')
    }
  }

  const togglePanel = (panel: 'notifications' | 'theme' | 'profile') => {
    setActivePanel((current) => current === panel ? null : panel)
  }

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex min-h-[72px] items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation"
          className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
        >
          <Menu size={19} />
        </button>
        <div className="hidden min-w-32 sm:block">
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-400">
            People360 HRMS
          </p>
          <h1 className="mt-0.5 text-sm font-bold text-slate-900">{title}</h1>
        </div>

        <form
          role="search"
          onSubmit={handleSearch}
          className="relative ml-auto w-full min-w-0 max-w-[440px]"
        >
          <Search
            size={17}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search candidates or job openings..."
            aria-label="Search candidates or job openings"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-10 pr-10 text-xs text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X size={15} />
            </button>
          )}
        </form>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <NotificationCenter
            open={activePanel === 'notifications'}
            onToggle={() => togglePanel('notifications')}
            onClose={() => setActivePanel(null)}
          />
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePanel('theme')}
              aria-label={`Theme options. Current theme: ${theme}`}
              aria-expanded={activePanel === 'theme'}
              title={`Current theme: ${theme}`}
              className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              {theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            {activePanel === 'theme' && (
              <div
                role="group"
                aria-label="Choose color theme"
                className="absolute right-0 top-12 z-30 w-48 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
              >
                {([
                  { name: 'light', label: 'Light mode', Icon: Sun },
                  { name: 'dark', label: 'Dark mode', Icon: Moon },
                ] as const).map(({ name, label, Icon }) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setTheme(name)
                      setActivePanel(null)
                    }}
                    aria-pressed={theme === name}
                    className={`flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-xs font-semibold transition ${
                      theme === name
                        ? 'bg-violet-50 text-violet-800'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {label}
                    {theme === name && <Check size={14} className="ml-auto" />}
                  </button>
                ))}
                {persistenceError && (
                  <p role="status" className="px-3 py-2 text-[10px] leading-4 text-amber-800">
                    {persistenceError}
                  </p>
                )}
              </div>
            )}
          </div>
          <div>
            <button
              type="button"
              onClick={() => {
                setActivePanel(null)
                navigate('/help')
              }}
              aria-label="Help"
              title="Help Center"
              className="grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <CircleHelp size={18} />
            </button>
          </div>
          <span className="mx-1 hidden h-7 w-px bg-slate-200 sm:block" />
          <div className="relative">
            <button
              type="button"
              onClick={() => togglePanel('profile')}
              aria-expanded={activePanel === 'profile'}
              aria-label="Open user profile menu"
              className="flex min-h-10 items-center gap-2 rounded-xl pl-1 pr-1.5 transition hover:bg-slate-50 sm:pr-2"
            >
              <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-[10px] font-bold text-white">
                {initials || 'HR'}
              </span>
              <span className="hidden max-w-28 truncate text-left text-[11px] font-semibold text-slate-700 md:block">
                {displayName}
              </span>
            </button>
            {activePanel === 'profile' && (
              <div className="absolute right-0 top-12 z-30 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                <div className="border-b border-slate-100 px-3 py-2">
                  <p className="truncate text-xs font-semibold text-slate-900">{displayName}</p>
                  <p className="mt-0.5 truncate text-[10px] text-slate-500">
                    {session?.user ?? 'Signed-in workspace account'}
                  </p>
                </div>
                <p className="flex items-center gap-2 px-3 py-2 text-[10px] text-slate-500">
                  <UserRound size={14} /> Account
                  <ShieldCheck className="ml-auto text-emerald-600" size={14} />
                </p>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <LogOut size={15} />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}

export default AppHeader

import {
  BriefcaseBusiness,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Menu,
  Send,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'

type AppSidebarProps = {
  collapsed: boolean
  mobileOpen: boolean
  onToggle: () => void
  onClose: () => void
}

type NavigationLink = {
  label: string
  to: string
  icon: LucideIcon
}

const navigationLinks: NavigationLink[] = [
  { label: 'Dashboard', to: '/hr-dashboard', icon: LayoutDashboard },
  { label: 'Recruitment', to: '/recruitment', icon: BriefcaseBusiness },
  { label: 'Background Verification', to: '/background-verification', icon: ShieldCheck },
  { label: 'Appointment Letter', to: '/applicants-offer', icon: Send },
]

function AppSidebar({
  collapsed,
  mobileOpen,
  onToggle,
  onClose,
}: AppSidebarProps) {
  const { pathname } = useLocation()
  const { session } = useAuth()

  const displayName = session?.fullName ?? session?.user ?? 'Workspace user'
  const roleLabel = session?.roles.find((role) =>
    /hr|admin|recruit/i.test(role),
  ) ?? 'People operations'
  const initials = displayName
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  const linkClass = (active: boolean) =>
    `group flex min-h-12 items-center gap-3 rounded-xl border px-3 text-[13px] font-semibold shadow-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 ${
      active
        ? 'border-white/20 bg-white/12 text-white'
        : 'border-white/10 bg-white/5 text-indigo-100/75 hover:border-white/15 hover:bg-white/10 hover:text-white'
    }`

  const isItemActive = (item: NavigationLink) => {
    if (item.to === '/recruitment') {
      return pathname === '/recruitment' ||
        pathname.startsWith('/recruitment/') ||
        pathname === '/jobs' ||
        pathname.startsWith('/jobs/')
    }
    return pathname === item.to
  }

  const renderLink = (item: NavigationLink) => {
    const active = isItemActive(item)
    return (
      <NavLink
        key={`${item.label}-${item.to}`}
        to={item.to}
        end
        title={collapsed ? item.label : undefined}
        onClick={onClose}
        aria-current={active ? 'page' : undefined}
        className={`${linkClass(active)} ${
          collapsed && !mobileOpen ? 'justify-center px-0' : ''
        }`}
      >
        <item.icon className="shrink-0" size={18} aria-hidden="true" />
        {(!collapsed || mobileOpen) && <span className="truncate">{item.label}</span>}
      </NavLink>
    )
  }

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={onClose}
          className="fixed inset-0 z-30 bg-slate-950/45 lg:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col bg-[#101735] text-white shadow-2xl transition-[width,transform] duration-200 lg:translate-x-0 ${
          collapsed ? 'lg:w-[84px]' : 'lg:w-[272px]'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex min-h-[78px] items-center justify-between border-b border-white/10 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-blue-400 to-violet-500 shadow-lg shadow-blue-950/30">
              <span className="text-sm font-extrabold tracking-tight text-white">P</span>
            </div>
            {(!collapsed || mobileOpen) && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-wide">AI-HRMS</p>
                <p className="truncate text-[10px] font-medium text-indigo-200/65">
                  People360 HRMS
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-lg text-indigo-100 hover:bg-white/10 lg:hidden"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
          <button
            type="button"
            onClick={onToggle}
            className="hidden size-8 place-items-center rounded-lg text-indigo-100 hover:bg-white/10 lg:grid"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          </button>
        </div>

        {(!collapsed || mobileOpen) && (
          <div className="mx-3 mt-4 flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-full bg-indigo-400/20 text-xs font-bold text-indigo-100">
              {initials || 'HR'}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{displayName}</p>
              <p className="mt-0.5 truncate text-[10px] text-indigo-200/65">
                {roleLabel}
              </p>
            </div>
          </div>
        )}

        <nav
          aria-label="Main navigation"
          className="app-scrollbar flex-1 space-y-2 overflow-y-auto px-3 py-5"
        >
          {navigationLinks.map(renderLink)}
        </nav>

        {(!collapsed || mobileOpen) && (
          <div className="border-t border-white/10 p-4 text-[10px] text-indigo-200/50">
            AI-HRMS · People &amp; Talent
          </div>
        )}
        {collapsed && !mobileOpen && (
          <button
            type="button"
            onClick={onToggle}
            className="m-auto mb-4 hidden size-9 place-items-center rounded-lg text-indigo-200 hover:bg-white/10 lg:grid"
            aria-label="Expand sidebar"
          >
            <Menu size={17} />
          </button>
        )}
      </aside>
    </>
  )
}

export default AppSidebar

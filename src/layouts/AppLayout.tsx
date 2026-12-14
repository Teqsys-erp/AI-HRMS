import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import AppHeader from '../components/AppHeader'
import AppSidebar from '../components/AppSidebar'
import { NotificationProvider } from '../notifications/NotificationProvider'

function AppLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  return (
    <NotificationProvider>
      <div className="app-shell min-h-screen bg-[#f5f6fb] text-slate-900">
        <AppSidebar
          collapsed={sidebarCollapsed}
          mobileOpen={mobileSidebarOpen}
          onToggle={() => setSidebarCollapsed((collapsed) => !collapsed)}
          onClose={() => setMobileSidebarOpen(false)}
        />
        <div
          className={`app-content min-h-screen transition-[padding] duration-200 ${
            sidebarCollapsed ? 'lg:pl-[84px]' : 'lg:pl-[272px]'
          }`}
        >
          <AppHeader onMenuClick={() => setMobileSidebarOpen(true)} />
          <main className="mx-auto max-w-[1720px] px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
            <Outlet />
          </main>
        </div>
      </div>
    </NotificationProvider>
  )
}

export default AppLayout

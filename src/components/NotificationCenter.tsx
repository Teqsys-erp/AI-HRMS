import { Bell, Check, CheckCheck, RefreshCw, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useNotifications } from '../notifications/useNotifications'

type NotificationCenterProps = {
  open: boolean
  onToggle: () => void
  onClose: () => void
}

function formatTime(value?: string): string {
  if (!value) return 'Time unavailable'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Time unavailable'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function NotificationCenter({ open, onToggle, onClose }: NotificationCenterProps) {
  const {
    notifications,
    unreadCount,
    hasNewNotification,
    isRefreshing,
    lastCheckedAt,
    syncError,
    refresh,
    markAsRead,
    markAllAsRead,
    clearNotifications,
  } = useNotifications()

  const handleClear = () => {
    if (notifications.length && window.confirm('Clear all notifications from this browser?')) {
      clearNotifications()
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
        className="relative grid size-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
      >
        <Bell
          size={18}
          className={hasNewNotification ? 'animate-bell-shake' : ''}
          aria-hidden="true"
        />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-h-4 min-w-4 place-items-center rounded-full bg-rose-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section
          aria-label="Notification center"
          className="absolute right-0 top-12 z-30 flex max-h-[min(75vh,36rem)] w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Notifications</h2>
              <p className="mt-1 text-[10px] text-slate-500">
                Recruitment activity · saved on this device
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={refresh}
                disabled={isRefreshing}
                aria-label="Refresh notifications"
                title="Check for new activity"
                className="grid size-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
              >
                <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={!notifications.length}
                aria-label="Clear notifications"
                title="Clear notifications"
                className="grid size-8 place-items-center rounded-lg text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </header>

          {unreadCount > 0 && (
            <div className="flex justify-end border-b border-slate-100 px-4 py-2">
              <button
                type="button"
                onClick={markAllAsRead}
                className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-indigo-600 hover:text-indigo-800"
              >
                <CheckCheck size={14} />
                Mark all as read
              </button>
            </div>
          )}

          {syncError && (
            <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-[10px] leading-4 text-amber-900">
              {syncError}
            </p>
          )}

          <div className="app-scrollbar min-h-24 flex-1 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-5 py-9 text-center">
                <Bell className="mx-auto text-slate-300" size={22} />
                <p className="mt-3 text-xs font-semibold text-slate-700">No notifications yet</p>
                <p className="mt-1.5 text-[10px] leading-5 text-slate-500">
                  New application and workflow activity will appear here when available.
                </p>
              </div>
            ) : (
              <ul>
                {notifications.map((notification) => (
                  <li
                    key={notification.id}
                    className={`border-b border-slate-100 px-4 py-3 last:border-b-0 ${
                      notification.read ? '' : 'bg-indigo-50/50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        aria-label={notification.read ? 'Read' : 'Unread'}
                        className={`mt-1.5 size-2 shrink-0 rounded-full ${
                          notification.read ? 'bg-slate-300' : 'bg-indigo-500'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        {notification.href ? (
                          <Link
                            to={notification.href}
                            onClick={() => {
                              markAsRead(notification.id)
                              onClose()
                            }}
                            className="text-xs font-semibold text-slate-900 hover:text-indigo-700"
                          >
                            {notification.title}
                          </Link>
                        ) : (
                          <p className="text-xs font-semibold text-slate-900">
                            {notification.title}
                          </p>
                        )}
                        <p className="mt-1 text-[11px] leading-5 text-slate-600">
                          {notification.description}
                        </p>
                        <p className="mt-1.5 flex flex-wrap items-center gap-x-1 text-[10px] text-slate-400">
                          <span>{notification.read ? 'Read' : 'Unread'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTime(notification.occurredAt)}</span>
                        </p>
                        {!notification.read && (
                          <button
                            type="button"
                            onClick={() => markAsRead(notification.id)}
                            className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:text-indigo-800"
                          >
                            <Check size={12} />
                            Mark as read
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="border-t border-slate-100 px-4 py-2 text-[9px] text-slate-400">
            {lastCheckedAt
              ? `Last checked ${formatTime(lastCheckedAt)} · Updates are polled every minute`
              : syncError
                ? 'Recruitment sources are unavailable'
                : 'Checking connected recruitment sources…'}
          </p>
        </section>
      )}
    </div>
  )
}

export default NotificationCenter

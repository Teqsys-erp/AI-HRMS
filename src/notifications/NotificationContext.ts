import { createContext } from 'react'

export type HRNotification = {
  id: string
  title: string
  description: string
  occurredAt?: string
  href?: string
  read: boolean
}

export type NotificationContextValue = {
  notifications: HRNotification[]
  unreadCount: number
  hasNewNotification: boolean
  isRefreshing: boolean
  lastCheckedAt: string | null
  syncError: string | null
  refresh: () => void
  markAsRead: (id: string) => void
  markAllAsRead: () => void
  clearNotifications: () => void
}

export const NotificationContext =
  createContext<NotificationContextValue | null>(null)

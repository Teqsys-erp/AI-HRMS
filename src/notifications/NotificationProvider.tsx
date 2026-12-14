import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  NotificationContext,
  type HRNotification,
} from './NotificationContext'
import {
  fetchRecruitmentPipeline,
  type RecruitmentPipelineCandidate,
} from '../services/aiRecruitment'
import {
  fetchHRApplications,
  type CandidateApplication,
} from '../services/hrDashboard'
import { useAuth } from '../auth/useAuth'

type NotificationStore = {
  notifications: HRNotification[]
  seenApplicationIds: string[]
  seenAuditIds: string[]
  applicationsInitialized: boolean
  auditInitialized: boolean
}

const STORAGE_KEY = 'ai-hrms.notifications.v1'
const PAGE_SIZE = 100
const MAX_SAVED_ITEMS = 100
const MAX_SEEN_IDS = 5000

const EMPTY_STORE: NotificationStore = {
  notifications: [],
  seenApplicationIds: [],
  seenAuditIds: [],
  applicationsInitialized: false,
  auditInitialized: false,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNotification(value: unknown): value is HRNotification {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.description === 'string' &&
    typeof value.read === 'boolean' &&
    (value.occurredAt === undefined || typeof value.occurredAt === 'string') &&
    (value.href === undefined || typeof value.href === 'string')
  )
}

function loadStore(): NotificationStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return EMPTY_STORE
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) return EMPTY_STORE

    return {
      notifications: Array.isArray(value.notifications)
        ? value.notifications.filter(isNotification).slice(0, MAX_SAVED_ITEMS)
        : [],
      seenApplicationIds: Array.isArray(value.seenApplicationIds)
        ? value.seenApplicationIds.filter((id): id is string => typeof id === 'string').slice(-MAX_SEEN_IDS)
        : [],
      seenAuditIds: Array.isArray(value.seenAuditIds)
        ? value.seenAuditIds.filter((id): id is string => typeof id === 'string').slice(-MAX_SEEN_IDS)
        : [],
      applicationsInitialized: value.applicationsInitialized === true,
      auditInitialized: value.auditInitialized === true,
    }
  } catch {
    return EMPTY_STORE
  }
}

async function fetchAllApplications(): Promise<CandidateApplication[]> {
  const applications: CandidateApplication[] = []
  for (let page = 1; ; page += 1) {
    const currentPage = await fetchHRApplications(page, PAGE_SIZE)
    applications.push(...currentPage)
    if (currentPage.length < PAGE_SIZE) return applications
  }
}

function applicationNotification(application: CandidateApplication): HRNotification {
  const jobId =
    application.job_id && application.job_id !== application.job_title
      ? application.job_id
      : undefined
  return {
    id: `application:${application.name}`,
    title: 'New candidate application',
    description: `${application.applicant_name || 'A candidate'} applied for ${application.job_title || 'a job posting'}.`,
    occurredAt: application.creation ?? application.custom_application_date,
    href: jobId
      ? `/recruitment/jobs/${encodeURIComponent(jobId)}/applicants/${encodeURIComponent(application.name)}`
      : undefined,
    read: false,
  }
}

function getAuditNotificationTitle(
  action: string,
  details: Record<string, unknown>,
): string {
  const statusFields = ['status', 'decision', 'stage', 'result']
    .map((key) => details[key])
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
    .toLowerCase()
  const searchable = `${action} ${statusFields}`.toLowerCase().replace(/[_-]+/g, ' ')

  if (searchable.includes('background')) return 'Background verification updated'
  if (searchable.includes('offer')) return 'Applicant offer updated'
  if (searchable.includes('shortlist')) return 'Candidate shortlisted'
  if (searchable.includes('interview')) return 'AI interview updated'
  if (/(assessment|aptitude|coding)/.test(searchable)) {
    return 'Online assessment updated'
  }
  if (/(resume|screening)/.test(searchable)) return 'Resume screening updated'
  if (searchable.includes('decision')) return 'HR candidate decision updated'
  return 'Recruitment workflow updated'
}

function auditNotification(
  candidate: RecruitmentPipelineCandidate,
  audit: RecruitmentPipelineCandidate['audit_trail'][number],
): HRNotification {
  const action = audit.action.replace(/[_-]+/g, ' ').trim()
  return {
    id: `audit:${candidate.workflow_id}:${audit.action}:${audit.created_at}`,
    title: getAuditNotificationTitle(audit.action, audit.details),
    description: `${candidate.candidate_name} · ${candidate.job_title} · ${action}`,
    occurredAt: audit.created_at,
    href: `/recruitment/jobs/${encodeURIComponent(candidate.job_id)}/applicants/${encodeURIComponent(candidate.applicant_id)}`,
    read: false,
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const canReadRecruitmentEvents = Boolean(
    session?.roles.some((role) =>
      [
        'HR Admin',
        'HR Manager',
        'HR User',
        'Recruitment Manager',
        'System Manager',
        'Administrator',
      ].includes(role),
    ),
  )
  const [store, setStore] = useState<NotificationStore>(loadStore)
  const storeRef = useRef(store)
  const [hasNewNotification, setHasNewNotification] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [storageError, setStorageError] = useState<string | null>(null)
  const syncInProgress = useRef(false)
  const shakeTimeout = useRef<number | null>(null)

  const saveStore = useCallback((nextStore: NotificationStore) => {
    storeRef.current = nextStore
    setStore(nextStore)
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextStore))
      setStorageError(null)
    } catch {
      setStorageError('Notifications are available for this session but could not be saved in this browser.')
    }
  }, [])

  useEffect(() => {
    if (!canReadRecruitmentEvents) return
    let active = true

    const sync = async () => {
      if (syncInProgress.current) return
      syncInProgress.current = true
      setIsRefreshing(true)

      const [applicationsResult, pipelineResult] = await Promise.allSettled([
        fetchAllApplications(),
        fetchRecruitmentPipeline(),
      ])
      if (!active) {
        syncInProgress.current = false
        return
      }

      const current = storeRef.current
      const notifications: HRNotification[] = []
      const errors: string[] = []
      let nextStore = current

      if (applicationsResult.status === 'fulfilled') {
        const seen = new Set(current.seenApplicationIds)
        const applications = applicationsResult.value
        if (!current.applicationsInitialized) {
          for (const application of applications) seen.add(application.name)
          nextStore = {
            ...nextStore,
            applicationsInitialized: true,
            seenApplicationIds: [...seen].slice(-MAX_SEEN_IDS),
          }
        } else {
          for (const application of applications) {
            if (seen.has(application.name)) continue
            seen.add(application.name)
            notifications.push(applicationNotification(application))
          }
          nextStore = {
            ...nextStore,
            seenApplicationIds: [...seen].slice(-MAX_SEEN_IDS),
          }
        }
      } else {
        errors.push('Candidate application updates could not be checked.')
      }

      if (pipelineResult.status === 'fulfilled') {
        const seen = new Set(current.seenAuditIds)
        const candidates = pipelineResult.value
        if (!current.auditInitialized) {
          for (const candidate of candidates) {
            for (const audit of candidate.audit_trail) {
              seen.add(`audit:${candidate.workflow_id}:${audit.action}:${audit.created_at}`)
            }
          }
          nextStore = {
            ...nextStore,
            auditInitialized: true,
            seenAuditIds: [...seen].slice(-MAX_SEEN_IDS),
          }
        } else {
          for (const candidate of candidates) {
            for (const audit of candidate.audit_trail) {
              const id = `audit:${candidate.workflow_id}:${audit.action}:${audit.created_at}`
              if (seen.has(id)) continue
              seen.add(id)
              notifications.push(auditNotification(candidate, audit))
            }
          }
          nextStore = {
            ...nextStore,
            seenAuditIds: [...seen].slice(-MAX_SEEN_IDS),
          }
        }
      } else {
        errors.push('AI recruitment workflow updates could not be checked.')
      }

      if (notifications.length) {
        const existingIds = new Set(nextStore.notifications.map((item) => item.id))
        const uniqueNotifications = notifications.filter((item) => !existingIds.has(item.id))
        nextStore = {
          ...nextStore,
          notifications: [...uniqueNotifications, ...nextStore.notifications].slice(
            0,
            MAX_SAVED_ITEMS,
          ),
        }
        if (uniqueNotifications.length) {
          setHasNewNotification(true)
          if (shakeTimeout.current !== null) window.clearTimeout(shakeTimeout.current)
          shakeTimeout.current = window.setTimeout(
            () => setHasNewNotification(false),
            800,
          )
        }
      }

      saveStore(nextStore)
      setSyncError(errors.length ? errors.join(' ') : storageError)
      setLastCheckedAt(new Date().toISOString())
      setIsRefreshing(false)
      syncInProgress.current = false
    }

    void sync()
    const intervalId = window.setInterval(() => void sync(), 60_000)
    return () => {
      active = false
      window.clearInterval(intervalId)
      if (shakeTimeout.current !== null) window.clearTimeout(shakeTimeout.current)
    }
  }, [canReadRecruitmentEvents, refreshVersion, saveStore, storageError])

  const refresh = useCallback(() => setRefreshVersion((version) => version + 1), [])

  const markAsRead = useCallback((id: string) => {
    const current = storeRef.current
    saveStore({
      ...current,
      notifications: current.notifications.map((item) =>
        item.id === id ? { ...item, read: true } : item,
      ),
    })
  }, [saveStore])

  const markAllAsRead = useCallback(() => {
    const current = storeRef.current
    saveStore({
      ...current,
      notifications: current.notifications.map((item) => ({ ...item, read: true })),
    })
  }, [saveStore])

  const clearNotifications = useCallback(() => {
    saveStore({ ...storeRef.current, notifications: [] })
  }, [saveStore])

  const unreadCount = store.notifications.filter((item) => !item.read).length
  const value = useMemo(
    () => ({
      notifications: store.notifications,
      unreadCount,
      hasNewNotification,
      isRefreshing,
      lastCheckedAt,
      syncError: canReadRecruitmentEvents
        ? syncError ?? storageError
        : 'Recruitment activity notifications are restricted to HR roles.',
      refresh,
      markAsRead,
      markAllAsRead,
      clearNotifications,
    }),
    [
      store.notifications,
      unreadCount,
      hasNewNotification,
      isRefreshing,
      lastCheckedAt,
      syncError,
      storageError,
      canReadRecruitmentEvents,
      refresh,
      markAsRead,
      markAllAsRead,
      clearNotifications,
    ],
  )

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>
}

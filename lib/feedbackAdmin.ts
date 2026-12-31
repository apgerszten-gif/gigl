import type { FeedbackKind, FeedbackMessage, FeedbackStatus } from './feedback'

// What /api/admin/feedback hands /admin/feedback: each "Talk to Gigl" thread
// with who sent it, a signed link to its screenshot and the conversation so
// far. The person's own side is lib/feedback.ts.

export interface AdminFeedbackPerson {
  id:          string
  username:    string | null
  displayName: string | null
  avatarUrl:   string | null
}

export interface AdminFeedbackThread {
  id:        string
  kind:      FeedbackKind
  body:      string
  // The pathname the chat was opened on, and the browser's user agent.
  page:      string | null
  userAgent: string | null
  rating:    number | null
  status:    FeedbackStatus
  createdAt: string
  // The last message either way; the list is sorted on it.
  updatedAt: string
  // Signed for an hour; null when there's no screenshot or it couldn't be signed.
  shotUrl:   string | null
  // null if the profile is gone.
  person:    AdminFeedbackPerson | null
  // Oldest first.
  messages:  FeedbackMessage[]
}

export type AdminFeedbackCounts = Record<FeedbackStatus, number>

export const FEEDBACK_STATUSES: FeedbackStatus[] = ['new', 'replied', 'done']

export const KIND_LABEL: Record<FeedbackKind, string> = { bug: 'Bug', idea: 'Idea', love: 'Love' }

// The tab a pathname belongs to ("Feed"), or the path itself.
const PAGE_NAMES: [string, string][] = [
  ['/feed', 'Discovery'],
  ['/upcoming', 'Upcoming'],
  ['/leaders', 'Leaders'],
  ['/rankings', 'Rankings'],
  ['/profile', 'You'],
]

export function pageName(page: string | null): string | null {
  if (!page) return null
  const match = PAGE_NAMES.find(([path]) => page === path || page.startsWith(`${path}/`))
  return match ? match[1] : page
}

// A short guess at the device from its user agent ("iPhone"), or null.
// An iPad on iPadOS says it's a Mac.
export function deviceOf(userAgent: string | null): string | null {
  if (!userAgent) return null
  if (/iPhone|iPod/.test(userAgent)) return 'iPhone'
  if (/iPad/.test(userAgent)) return 'iPad'
  if (/Android/.test(userAgent)) return 'Android'
  if (/CrOS/.test(userAgent)) return 'Chromebook'
  if (/Macintosh|Mac OS X/.test(userAgent)) return 'Mac'
  if (/Windows/.test(userAgent)) return 'Windows'
  if (/Linux/.test(userAgent)) return 'Linux'
  return null
}

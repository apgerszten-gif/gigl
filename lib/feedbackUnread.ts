'use client'

import { useEffect, useState } from 'react'
import { createClient } from './supabase/client'
import type { FeedbackThread } from './feedback'

// The amber dot on the "Talk to Gigl" bubble (components/FeedbackChat.tsx).
// Its own module, apart from lib/feedback.ts, because it needs React's hooks
// and /api/admin/feedback imports values from lib/feedback.ts: Next refuses
// to build a route handler that imports a module importing useEffect.
//
// The bubble carries a dot while the newest team reply is newer than the
// newest one the chat has shown on this phone (localStorage). Shared
// through globalThis and a window event rather than module state, because
// Next gives each route its own copy of this module (see
// useNotificationCount in lib/notifications.ts). The newest reply is re-read
// at most every couple of minutes; any error, the tables missing included,
// just means no dot.

const SEEN_KEY = 'gigl_feedback_seen_at:'
const FEEDBACK_EVENT = 'gigl:feedback-seen'
const LATEST_TTL_MS = 2 * 60_000

declare global {
  // eslint-disable-next-line no-var
  var __giglFeedbackLatestReply: { userId: string; latest: string | null; at: number } | undefined
  // eslint-disable-next-line no-var
  var __giglFeedbackLatestLoading: string | undefined
}

function readSeen(userId: string): string | null {
  try { return window.localStorage.getItem(SEEN_KEY + userId) } catch { return null }
}

function writeSeen(userId: string, iso: string) {
  try { window.localStorage.setItem(SEEN_KEY + userId, iso) } catch { /* private mode */ }
}

function later(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return Date.parse(a) >= Date.parse(b) ? a : b
}

function isUnread(userId: string): boolean {
  const cached = globalThis.__giglFeedbackLatestReply
  if (!cached || cached.userId !== userId || !cached.latest) return false
  const seen = readSeen(userId)
  return !seen || Date.parse(cached.latest) > Date.parse(seen)
}

function announce(userId: string) {
  window.dispatchEvent(new CustomEvent(FEEDBACK_EVENT, { detail: { userId } }))
}

async function refreshLatest(userId: string) {
  if (globalThis.__giglFeedbackLatestLoading === userId) return
  globalThis.__giglFeedbackLatestLoading = userId
  try {
    const { data, error } = await createClient()
      .from('feedback_messages')
      .select('created_at, feedback!inner(user_id)')
      .eq('from_team', true)
      .eq('feedback.user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const latest = error ? null : ((data?.created_at as string | undefined) ?? null)
    globalThis.__giglFeedbackLatestReply = { userId, latest, at: Date.now() }
    announce(userId)
  } catch {
    globalThis.__giglFeedbackLatestReply = { userId, latest: null, at: Date.now() }
  } finally {
    globalThis.__giglFeedbackLatestLoading = undefined
  }
}

// Whether the team has replied since this person last opened the chat.
// false when signed out.
export function useFeedbackUnread(userId: string | null): boolean {
  const [unread, setUnread] = useState(false)

  useEffect(() => {
    if (!userId) { setUnread(false); return }
    const update = () => setUnread(isUnread(userId))
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string }>).detail
      if (detail?.userId === userId) update()
    }
    // Opened in another tab.
    const onStorage = (event: StorageEvent) => {
      if (event.key === SEEN_KEY + userId) update()
    }
    window.addEventListener(FEEDBACK_EVENT, onEvent)
    window.addEventListener('storage', onStorage)

    update()
    const cached = globalThis.__giglFeedbackLatestReply
    if (!cached || cached.userId !== userId || Date.now() - cached.at > LATEST_TTL_MS) void refreshLatest(userId)

    return () => {
      window.removeEventListener(FEEDBACK_EVENT, onEvent)
      window.removeEventListener('storage', onStorage)
    }
  }, [userId])

  return userId ? unread : false
}

// The chat's history has loaded, replies on screen: clears the dot
// everywhere. Not before (a load that fails must leave it on). Pass the
// newest team reply the chat has shown. That server time is what's stored,
// never the phone's clock, which may run ahead of the server's (or behind),
// and never a reply that wasn't on screen: one saved after the history was
// read keeps the dot. Never moved back, so a slower load elsewhere showing
// fewer replies doesn't bring the dot back for one already seen.
export function markFeedbackSeen(userId: string, newestReplyAt?: string | null): void {
  const cached = globalThis.__giglFeedbackLatestReply
  const known = cached && cached.userId === userId ? cached.latest : null
  const latest = later(known, newestReplyAt ?? null)
  if (cached && cached.userId === userId) globalThis.__giglFeedbackLatestReply = { ...cached, latest }
  if (newestReplyAt) writeSeen(userId, later(readSeen(userId), newestReplyAt) as string)
  announce(userId)
}

// The newest team reply across these threads, for markFeedbackSeen().
export function newestTeamReplyAt(threads: FeedbackThread[] | null | undefined): string | null {
  let newest: string | null = null
  for (const thread of threads ?? []) {
    for (const message of thread.messages) {
      if (message.fromTeam) newest = later(newest, message.createdAt)
    }
  }
  return newest
}

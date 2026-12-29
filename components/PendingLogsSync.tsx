'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { flushPendingLogs, hasGuestDraft, queueGuestDraft, saveStashedShow } from '@/lib/pendingLogs'
import { hasPickedUsername, USERNAME_SET_EVENT } from '@/lib/usernameSet'
import { useAuth } from '@/components/AuthProvider'

// Mounted once at the root of the app (no UI). Retries any locally-queued,
// not-yet-synced ratings on mount, on reconnect, whenever the app comes
// back to the foreground, and on every move between screens — so a rating
// queued while offline eventually reaches Supabase without the user having
// to do anything.
export function PendingLogsSync() {
  const { user } = useAuth()
  const pathname = usePathname()

  // A log written before signing up posts once there is an account with a
  // username, wherever that account was made. The log screen saves its own
  // draft, with any photos still attached, so it's left to do that there.
  //
  // The screen change is also the retry: straight after sign-up the new
  // profile row may not exist yet, so the first attempt can fail and wait
  // for the next screen.
  useEffect(() => {
    let here = true

    async function sync() {
      flushPendingLogs()
      if (!user || pathname.startsWith('/log-show') || !hasGuestDraft()) return
      if (!(await hasPickedUsername(user.id)) || !here) return
      if (queueGuestDraft(user.id)) flushPendingLogs()
    }
    function onVisibility() { if (!document.hidden) sync() }

    sync()
    window.addEventListener('online', sync)
    window.addEventListener(USERNAME_SET_EVENT, sync)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      here = false
      window.removeEventListener('online', sync)
      window.removeEventListener(USERNAME_SET_EVENT, sync)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [user, pathname])

  useEffect(() => {
    if (user) saveStashedShow(user.id, !!user.phone)
  }, [user, pathname])

  return null
}

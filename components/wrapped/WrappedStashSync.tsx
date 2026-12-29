'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/components/AuthProvider'
import { flushStash, hasStash } from '@/lib/wrapped/stash'
import { hasPickedUsername, USERNAME_SET_EVENT } from '@/lib/usernameSet'

// Mounted once at the root (no UI). Whatever someone kept in the Wrapped
// flow before they had an account goes onto it as soon as they have one,
// with a username. Sign-up writes it itself on the way to You
// (lib/afterSignIn.ts, the username screen); this catches every other way of
// signing in, and retries anything that failed, on each move between screens.
export function WrappedStashSync() {
  const { user } = useAuth()
  const pathname = usePathname()

  useEffect(() => {
    let here = true

    async function sync() {
      // The username screen writes it once the username is saved.
      if (!user || pathname.startsWith('/choose-username') || !hasStash()) return
      if (await hasPickedUsername(user.id) && here) void flushStash(user.id)
    }

    sync()
    window.addEventListener(USERNAME_SET_EVENT, sync)
    return () => {
      here = false
      window.removeEventListener(USERNAME_SET_EVENT, sync)
    }
  }, [user, pathname])

  return null
}

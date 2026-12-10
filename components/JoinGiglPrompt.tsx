'use client'

import Link from 'next/link'
import { useAuth } from '@/components/AuthProvider'
import { btnPrimary } from '@/components/ui'

// The sign-up prompt at the foot of a public profile, for visitors only.
// The page around it is a server component that reads Supabase without the
// viewer's session, so only the browser knows who is looking. Nothing is
// drawn until the session has been read, so a member never sees it flash.
export function JoinGiglPrompt() {
  const { user, loading } = useAuth()
  if (loading || user) return null

  return (
    <div className="pt-4 text-center">
      <p className="text-[11px] text-ink-faint mb-3">Want to rank the shows you&apos;ve seen?</p>
      <Link href="/" className={`${btnPrimary} px-6 py-3 text-xs`}>Join Gigl →</Link>
    </div>
  )
}

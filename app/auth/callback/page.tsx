'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { AuthError } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { pathAfterSignIn } from '@/lib/afterSignIn'
import { LoadingLabel } from '@/components/ui'

// Why there's no session, in words that say what to do next. getSession()
// answers "no session" without a reason; initialize() has the one Supabase put
// on this page's address.
//
// The usual refusal: accounts from before phone sign-up are banned
// (retire_email_accounts in supabase-schema.sql), and a Google account with
// the same email address opens that old account.
function whyNot(refused: AuthError | null): string {
  const details = (refused as { details?: { code?: string } | null } | null)?.details
  if (details?.code === 'user_banned' || /banned/i.test(refused?.message ?? '')) {
    return 'That goes with an older Gigl account, from before phone sign-up. Sign in with your phone number instead.'
  }
  if (details?.code === 'otp_expired') return 'That link has expired. Sign in again to get a new one.'
  return "That didn't work. Try again, or sign in with your phone number."
}

export default function AuthCallbackPage() {
  const router   = useRouter()
  const supabase = createClient()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function run() {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession()
      if (sessionError || !session) {
        const { error: refused } = await supabase.auth.initialize()
        if (refused) console.error('[auth] sign-in refused:', refused)
        setError(whyNot(refused))
        return
      }

      router.replace(await pathAfterSignIn(supabase, session.user.id))
    }
    run()
  }, [])

  return (
    <div className="min-h-screen bg-paper text-ink p-6 flex items-center justify-center">
      {error ? (
        <div className="max-w-[300px] text-center">
          <p className="mb-3 text-[13px] text-danger">{error}</p>
          <Link href="/auth" className="text-[13px] text-accent underline underline-offset-[3px]">Back to sign in</Link>
        </div>
      ) : (
        <LoadingLabel>Signing you in&hellip;</LoadingLabel>
      )}
    </div>
  )
}

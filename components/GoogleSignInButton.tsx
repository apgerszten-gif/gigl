'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

// "Continue with Google" on /auth. Google's own button colours (their
// branding guidelines: the light theme, and the dark one for the app's dark
// look), not the app's palette, so this is the one place a colour is written
// out.
const googleButton =
  'inline-flex w-full items-center justify-center gap-2.5 rounded-full border border-[#747775] bg-white py-3.5 ' +
  'text-sm font-semibold text-[#1F1F1F] disabled:opacity-60 ' +
  '[[data-theme=dark]_&]:border-[#8E918F] [[data-theme=dark]_&]:bg-[#131314] [[data-theme=dark]_&]:text-[#E3E3E3]'

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

// Signing in with Google is Supabase's OAuth flow: this sends the browser to
// Google, Google sends it back to Supabase, and Supabase sends it on to
// /auth/callback with a session, which routes the person the same way a texted
// code does (lib/afterSignIn.ts). A new account gets its placeholder profile
// from handle_new_user() and fills in a name and username on /choose-username.
//
// The Google provider is switched on in the Supabase dashboard (Authentication
// → Providers), and the site's address, preview deployments included, has to be
// in its list of redirect URLs. Neither is code.
export function GoogleSignInButton({ onError }: { onError: (message: string | null) => void }) {
  const [busy, setBusy] = useState(false)

  // Someone can move on to their phone or email while Google is still being
  // checked, and then mustn't be sent off to it.
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => { gone.current = true }
  }, [])

  // Back from Google's page can bring this one back exactly as it was left,
  // still saying "Opening Google…".
  useEffect(() => {
    function onPageShow(e: PageTransitionEvent) { if (e.persisted) setBusy(false) }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  async function start() {
    onError(null)
    setBusy(true)
    const { data, error } = await createClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback`, skipBrowserRedirect: true },
    })
    if (gone.current) return
    if (error || !data.url) {
      console.error('[auth] starting Google sign-in failed:', error)
      onError("We couldn't start Google sign-in. Try again in a minute.")
      setBusy(false)
      return
    }

    // A provider that isn't switched on gets an error page (JSON) from
    // Supabase instead of a redirect to Google. Ask first, so that shows up as
    // a message here. The normal answer is a redirect, which comes back
    // opaque; a browser that won't let us look at the answer just goes on.
    try {
      const probe = await fetch(data.url, { redirect: 'manual' })
      if (gone.current) return
      if (probe.type !== 'opaqueredirect' && !probe.ok) {
        onError("Google sign-in isn't switched on yet. Use your phone number or email for now.")
        setBusy(false)
        return
      }
    } catch {
      // go on to Google
    }
    if (gone.current) return
    window.location.assign(data.url)
  }

  return (
    <button type="button" onClick={start} disabled={busy} className={googleButton}>
      <GoogleMark />
      {busy ? 'Opening Google…' : 'Continue with Google'}
    </button>
  )
}

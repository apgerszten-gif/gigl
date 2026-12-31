'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { emailRefusal } from '@/lib/emailRefusal'
import {
  normalizeUsername, isValidFullName, isValidUsername, normalizeFullName, FULL_NAME_MAX, NAME_RULES_TEXT, USERNAME_RULES_TEXT,
} from '@/lib/username'
import { PhoneCodeForm } from '@/components/PhoneCodeForm'
import { EmailSignUpSheet } from '@/components/EmailSignUpSheet'
import { useAuth } from '@/components/AuthProvider'
import { useSignupMethod } from '@/lib/signupMethod'
import { USERNAME_SET_EVENT } from '@/lib/usernameSet'
import { ErrorNote, Field, Label, btnPrimary, fieldInput } from '@/components/ui'

type Step = 'phone' | 'email' | 'username' | 'retry'

type SheetProps = {
  // Rendered with the accent full stop, so pass it without one.
  title: string
  blurb: string
  // Which tab the email sheet opens on. Phone needs no such choice: the same
  // number and code sign people up or back in.
  initialMode?: 'signup' | 'signin'
  signInLabel?: string
  finishLabel?: string
  onClose: () => void
  onSignedIn: (userId: string) => void
}

// Asks for an account in place, over whatever the visitor was doing, rather
// than sending them off to /auth. Signed-out visitors can browse and write a
// whole log; this only opens when they try to post, react, comment or follow,
// and hands back the user id so the caller can finish what they started.
// Staying on the page is the point: the log screen holds attached photos in
// memory, and navigating away would drop them.
//
// Phone by default. The admin page's sign-up switch (app/admin) can put the
// older email sheet back if texts stop getting through.
export function SignUpSheet(props: SheetProps) {
  return useSignupMethod() === 'email' ? <EmailSignUpSheet {...props} /> : <PhoneSignUpSheet {...props} />
}

// The same phone number and code as /auth, which makes a new account or
// signs a returning one in (components/PhoneCodeForm.tsx). A new account
// then picks its username here. Email and password is sign-in only, for
// accounts made before phone sign-up.
function PhoneSignUpSheet({
  title, blurb, signInLabel = 'Sign in', finishLabel = 'Done',
  onClose, onSignedIn,
}: SheetProps) {
  const supabase = createClient()

  // Mounted at translateY(100%), flipped a tick after mount so the
  // transition actually animates (same as TagFriendsModal).
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 10)
    return () => clearTimeout(t)
  }, [])

  const [step, setStep]         = useState<Step>('phone')
  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  // Set once an account exists but still needs a username.
  const [userId, setUserId]     = useState<string | null>(null)
  const [error, setError]       = useState<string | null>(null)
  const [loading, setLoading]   = useState(false)

  // Opened again by someone who signed in here but closed it before picking a
  // username: carry on from there.
  const { user } = useAuth()
  useEffect(() => {
    if (user) void finishSignIn(user.id)
    // Only as it opens: signing in below goes through finishSignIn itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function switchStep(next: Step) {
    setStep(next)
    setError(null)
  }

  // A new account, from either door, has no username yet: ask for one before
  // handing back, so whatever they were posting goes up under a real name.
  // An account with a username but no name yet adds its name on the same
  // step, with its username filled in.
  async function finishSignIn(id: string) {
    const { data: profile, error: readError } = await supabase
      .from('profiles')
      .select('username, username_set, display_name')
      .eq('id', id)
      .maybeSingle()

    // A read that failed says nothing about the account. Taking it for a new
    // one would ask for a username and rename them.
    if (readError) {
      setUserId(id)
      switchStep('retry')
      return
    }
    if (!profile || profile.username_set === false || !profile.display_name?.trim()) {
      if (profile?.username_set && profile.username) setUsername(profile.username)
      setUserId(id)
      switchStep('username')
      return
    }
    onSignedIn(id)
  }

  async function signInWithEmail() {
    setLoading(true)
    const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError || !data.user) {
      setError(emailRefusal(signInError, 'Could not sign in. Try again.'))
      setLoading(false)
      return
    }
    await finishSignIn(data.user.id)
    setLoading(false)
  }

  async function finishUsername() {
    if (!userId) return
    const name = normalizeFullName(fullName)
    if (!name) { setError('Add your name so friends can find you.'); return }
    const cleaned = normalizeUsername(username)
    if (!cleaned) { setError('Pick a username.'); return }
    if (!isValidFullName(name)) { setError(NAME_RULES_TEXT); return }
    if (!isValidUsername(cleaned)) { setError(USERNAME_RULES_TEXT); return }

    setLoading(true)
    // Checked first for a friendlier message; the unique constraint still
    // has the last word (23505 below).
    const { data: taken } = await supabase
      .from('profiles').select('id').eq('username', cleaned).neq('id', userId).limit(1)
    if (taken && taken.length > 0) {
      setError('That username is taken. Try another.')
      setLoading(false)
      return
    }
    const { error: upsertError } = await supabase.from('profiles').upsert({ id: userId, username: cleaned, display_name: name, username_set: true })
    setLoading(false)
    if (upsertError) {
      setError(upsertError.code === '23505' ? 'That username was just taken. Try another.' : upsertError.message)
      return
    }
    window.dispatchEvent(new Event(USERNAME_SET_EVENT))
    onSignedIn(userId)
  }

  async function retry() {
    if (!userId) return
    setLoading(true)
    await finishSignIn(userId)
    setLoading(false)
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    setError(null)
    if (step === 'username') finishUsername()
    else signInWithEmail()
  }

  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className={`absolute inset-0 bg-scrim transition-opacity duration-[280ms] ${shown ? 'opacity-100' : 'opacity-0'}`}
      />

      <div
        role="dialog"
        aria-modal="true"
        className={`relative w-full max-w-md max-h-full overflow-y-auto rounded-t-card border-1.5 border-b-0 border-ink bg-paper text-ink px-5 pt-4 pb-[calc(20px+env(safe-area-inset-bottom))] transition-transform duration-[280ms] ease-out ${
          shown ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-2xl font-bold tracking-tight leading-tight">
              {title}<span className="text-accent">.</span>
            </h2>
            <p className="mt-1 text-[13px] leading-snug text-ink-muted">{blurb}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 p-1 text-ink-muted">
            <X className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        {step === 'phone' ? (
          <div className="mt-4 flex flex-col">
            <PhoneCodeForm onVerified={finishSignIn} />
            <button type="button" onClick={() => switchStep('email')} className="mt-3 self-center text-[12px] text-ink-muted">
              Made your account with email? <span className="font-semibold text-accent">Sign in with email</span>
            </button>
          </div>
        ) : step === 'retry' ? (
          <div className="mt-4 flex flex-col gap-2.5">
            <ErrorNote>You&apos;re signed in, but your account didn&apos;t load.</ErrorNote>
            <button type="button" onClick={retry} disabled={loading} className={`${btnPrimary} w-full py-4 text-xs ${loading ? 'opacity-70' : ''}`}>
              {loading ? 'Please wait…' : 'Try again'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2.5">
            {step === 'username' ? (
              <>
                <Label tone="ink">One more thing: your name and username</Label>
                <Field label="Full name">
                  <input
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    placeholder="so friends can find you"
                    autoComplete="name"
                    autoCapitalize="words"
                    maxLength={FULL_NAME_MAX}
                    className={fieldInput}
                  />
                </Field>
                <Field label="Username">
                  <input
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="how you'll appear in the feed"
                    autoCapitalize="none"
                    autoCorrect="off"
                    className={fieldInput}
                  />
                </Field>
              </>
            ) : (
              <>
                <Field label="Email">
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="your@email.com"
                    autoComplete="email"
                    className={fieldInput}
                  />
                </Field>
                <Field label="Password">
                  <input
                    type="password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className={fieldInput}
                  />
                </Field>
              </>
            )}

            {error && <ErrorNote>{error}</ErrorNote>}

            <button
              type="submit"
              disabled={loading}
              className={`${btnPrimary} w-full mt-1 py-4 text-xs ${loading ? 'opacity-70' : ''}`}
            >
              {loading ? 'Please wait…' : step === 'username' ? finishLabel : signInLabel}
            </button>
            {step === 'email' && (
              <button type="button" onClick={() => switchStep('phone')} className="mt-1 self-center text-[12px] font-semibold text-accent">
                Use your phone number instead
              </button>
            )}
          </form>
        )}

        {/* New tabs, so reading them doesn't leave the page (and its photos) behind. */}
        <p className="mt-4 flex justify-center gap-3 text-[11px] text-ink-faint">
          <Link href="/privacy" target="_blank" className="underline underline-offset-[3px]">Privacy</Link>
          <Link href="/terms" target="_blank" className="underline underline-offset-[3px]">Terms</Link>
        </p>
      </div>
    </div>
  )
}

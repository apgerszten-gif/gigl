'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, Mail } from 'lucide-react'
import { computeShowScore } from '@/lib/rating'
import { useArtistImages } from '@/lib/useArtistImages'
import { sampleArtistPhoto } from '@/lib/artistImages'
import { countsOf, hasStash, readStash, type WrappedStash } from '@/lib/wrapped/stash'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { pathAfterSignIn } from '@/lib/afterSignIn'
import { normalizeUsername, isValidUsername, USERNAME_RULES_TEXT } from '@/lib/username'
import { signupMetadata } from '@/lib/visitor'
import { Logo } from '@/components/Logo'
import { PhoneCodeForm, type PhoneStep } from '@/components/PhoneCodeForm'
import { EmailAuthPage } from '@/components/EmailAuthPage'
import { GoogleSignInButton } from '@/components/GoogleSignInButton'
import { useSignupMethod } from '@/lib/signupMethod'
import {
  ArtistPhoto, Card, Chip, DateTag, ErrorNote, Field, Label, PersonPhoto, Place, PullQuote, Segmented, Stars,
  btnPrimary, btnSecondary, fieldInput, iconBtn,
} from '@/components/ui'

// You sign up with your phone number: we text a code, and the same flow
// signs a returning user back in (components/PhoneCodeForm.tsx). Google and
// email are the other two ways in, under the phone card: Google is
// components/GoogleSignInButton.tsx, and email is the 'email' step, a Sign up
// / Sign in toggle with email and password.
type Step = PhoneStep | 'email'
type EmailMode = 'signup' | 'signin'

// "or", between the phone card and the other ways in.
function OrDivider() {
  return (
    <div className="my-4 flex items-center gap-3" aria-hidden>
      <span className="h-px flex-1 bg-ink/20" />
      <Label>or</Label>
      <span className="h-px flex-1 bg-ink/20" />
    </div>
  )
}

// The admin page's sign-up switch (app/admin) can put the older email page
// back if texts stop getting through.
export default function AuthPage() {
  return useSignupMethod() === 'email' ? <EmailAuthPage /> : <PhoneAuthPage />
}

function PhoneAuthPage() {
  const router   = useRouter()
  const supabase = createClient()

  const [step, setStep]         = useState<Step>('phone')
  const [emailMode, setEmailMode] = useState<EmailMode>('signup')
  const [username, setUsername] = useState('')
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [error, setError]       = useState<string | null>(null)
  // Something that isn't wrong: a confirmation link was sent.
  const [notice, setNotice]     = useState<string | null>(null)
  const [loading, setLoading]   = useState(false)
  // What they kept in the Wrapped popup without an account, if they came
  // from its Done (lib/wrapped/stash.ts). The page leads with it.
  const [kept, setKept]         = useState<WrappedStash | null>(null)

  useEffect(() => {
    if (hasStash()) setKept(readStash())
  }, [])

  function switchStep(next: Step) {
    setStep(next)
    setError(null)
    setNotice(null)
  }

  function switchEmailMode(next: EmailMode) {
    setEmailMode(next)
    setError(null)
    setNotice(null)
  }

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)

    if (emailMode === 'signup') {
      const cleaned = normalizeUsername(username)
      if (!isValidUsername(cleaned)) { setError(USERNAME_RULES_TEXT); return }

      setLoading(true)
      const { data, error: signUpError } = await supabase.auth.signUp({
        email, password,
        options: { data: signupMetadata(), emailRedirectTo: `${window.location.origin}/auth/callback` },
      })
      if (signUpError || !data.user) {
        setError(signUpError?.message ?? 'Sign-up failed. Please try again.')
        setLoading(false)
        return
      }
      // With email confirmation on there's no session yet: the link we sent
      // finishes the sign-up, and /choose-username asks for the username again.
      if (!data.session) {
        setNotice(`We sent a link to ${email}. Open it to finish signing up.`)
        setLoading(false)
        return
      }
      // A username that's taken just leaves username_set false, which sends
      // the new account to /choose-username to pick another.
      await supabase.from('profiles').upsert({ id: data.user.id, username: cleaned, username_set: true })
      router.replace(await pathAfterSignIn(supabase, data.user.id))
      return
    }

    setLoading(true)
    const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError || !data.user) {
      setError(signInError?.message ?? 'Sign-in failed. Please try again.')
      setLoading(false)
      return
    }
    router.replace(await pathAfterSignIn(supabase, data.user.id))
  }

  return (
    <div className="min-h-screen bg-paper text-ink px-5 pb-8 flex flex-col" data-no-pull-refresh>
      {step === 'email' ? (
        // The email form is longer than the phone one, so it gets a back
        // button and the small logo in place of the big one and the collage.
        <header className="pt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => switchStep('phone')}
            aria-label="Back"
            className={`${iconBtn} flex h-11 w-11 items-center justify-center text-ink`}
          >
            <ChevronLeft size={20} strokeWidth={2} />
          </button>
          <Logo size="md" />
        </header>
      ) : (
        <header className="pt-5 flex items-center justify-between">
          <Logo size="hero" />
          {/* Someone back from the Wrapped flow sees "Keep your shows" below; everyone
              else sees "Be the critic. Own the moment.", so the tagline doesn't repeat it. */}
          <Label>{kept ? 'Be the critic' : 'Live music, logged'}</Label>
        </header>
      )}

      {step !== 'email' && (kept ? <KeptCollage stash={kept} /> : (
      /* A cut-and-paste collage of the app's own cards. */
      <div className="relative h-[168px] mt-5 mb-4" aria-hidden>
        <Card className="absolute left-0 right-8 top-0 -rotate-2 p-3 flex items-center gap-3">
          <ArtistPhoto name="Chris Lake" src={sampleArtistPhoto('Chris Lake')} className="w-14 h-14" iconSize={18}>
            <DateTag isoDate="2026-06-20" />
          </ArtistPhoto>
          <div className="min-w-0 space-y-1">
            <p className="font-display text-lg font-bold leading-none">Chris Lake</p>
            <Place>LA State Historic Park</Place>
            <Stars score={5} size={13} />
          </div>
        </Card>
        <Card className="absolute left-10 right-0 top-[92px] rotate-[1.5deg] p-3 space-y-2">
          <PullQuote>The Abraham Lincoln of tech house.</PullQuote>
          <div className="flex items-center gap-1.5">
            <PersonPhoto name="mauricio_pochettino" className="w-5 h-5 text-[10px] border border-ink/15" />
            <span className="text-[11px] text-ink-muted">@mauricio_pochettino</span>
          </div>
        </Card>
      </div>
      ))}

      <h1 className={`font-display text-[32px] font-bold tracking-tight leading-[1.05] mb-4 ${step === 'email' ? 'mt-4' : ''}`}>
        {step === 'phone' && (kept ? (
          <>Keep your<br />shows<span className="text-accent">.</span></>
        ) : (
          <>Be the critic<span className="text-accent">.</span><br />Own the moment<span className="text-accent">.</span></>
        ))}
        {step === 'code' && <>Check your<br />texts<span className="text-accent">.</span></>}
        {step === 'email' && (emailMode === 'signup' ? (
          <>Be the critic<span className="text-accent">.</span><br />Own the moment<span className="text-accent">.</span></>
        ) : (
          <>Good to have<br />you back<span className="text-accent">.</span></>
        ))}
      </h1>

      {kept && step === 'phone' && <KeptChips stash={kept} />}

      {step !== 'email' && (
        <>
          <Card className="p-3.5">
            <PhoneCodeForm
              onStepChange={switchStep}
              onVerified={async userId => router.replace(await pathAfterSignIn(supabase, userId))}
            />
          </Card>
          {step === 'phone' && (
            <>
              <OrDivider />
              <div className="flex flex-col gap-2.5">
                <GoogleSignInButton onError={setError} />
                <button type="button" onClick={() => switchStep('email')} className={`${btnSecondary} w-full py-3.5 text-sm`}>
                  <Mail size={18} strokeWidth={1.75} aria-hidden />
                  Continue with email
                </button>
              </div>
              {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
              {kept && (
                <Link href="/feed" className="mt-4 self-center text-[12px] text-ink-muted underline underline-offset-[3px]">
                  Not now
                </Link>
              )}
            </>
          )}
        </>
      )}

      {step === 'email' && (
        <>
          <Segmented
            options={[{ value: 'signup', label: 'Sign up' }, { value: 'signin', label: 'Sign in' }]}
            value={emailMode}
            onChange={switchEmailMode}
          />
          <Card className="mt-3 p-3.5">
            <form onSubmit={submitEmail} className="flex flex-col gap-2.5">
              {emailMode === 'signup' && (
                <Field label="Username">
                  <input
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    placeholder="how you'll appear in the feed"
                    className={fieldInput}
                  />
                </Field>
              )}

              <Field label="Email">
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="your@email.com"
                  className={fieldInput}
                />
              </Field>

              <Field label="Password" hint={emailMode === 'signup' ? '(6 character min)' : undefined}>
                <input
                  type="password"
                  autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={fieldInput}
                />
              </Field>

              {error && <ErrorNote>{error}</ErrorNote>}
              {notice && (
                <p className="rounded-card border border-ink bg-paper px-3.5 py-2.5 text-xs leading-normal text-ink-muted">{notice}</p>
              )}

              <button type="submit" disabled={loading} className={`${btnPrimary} w-full mt-1 py-4 text-xs`}>
                {loading ? 'Please wait…' : emailMode === 'signup' ? 'Create account' : 'Sign in'}
              </button>
            </form>
          </Card>
          <OrDivider />
          <GoogleSignInButton onError={setError} />
          <button type="button" onClick={() => switchStep('phone')} className="mt-4 self-center text-[12px] font-semibold text-accent">
            Use your phone number instead
          </button>
        </>
      )}

      <div className="flex-1 min-h-6" />
      <footer className="pt-6 flex flex-col items-center gap-2 text-center">
        <p className="text-[10px] uppercase tracking-[0.1em] text-ink-faint">
          Rate every set<span className="text-accent">.</span> Rank every moment<span className="text-accent">.</span>
        </p>
        <p className="flex gap-3 text-[11px] text-ink-faint">
          <Link href="/privacy" className="underline underline-offset-[3px]">Privacy</Link>
          <Link href="/terms" className="underline underline-offset-[3px]">Terms</Link>
        </p>
      </footer>
    </div>
  )
}

// The top of the page for someone coming from Done in the Wrapped popup: up
// to two of the shows they're about to keep, logs first, in place of the
// usual collage.
function KeptCollage({ stash }: { stash: WrappedStash }) {
  const cards = [
    ...stash.logs.map(log => ({
      key: `log-${log.artist_id}`, kind: 'Logged', artist: log.artist_name, isoDate: log.show_date, image: null as string | null,
      detail: <Stars score={computeShowScore(log.performance_rating, log.venue_rating)} size={13} />,
    })),
    ...stash.saves.map(show => ({
      key: `save-${show.id}`, kind: 'Saved', artist: show.artist, isoDate: show.isoDate, image: show.imageUrl ?? null,
      detail: <Place>{show.venue}</Place>,
    })),
  ].slice(0, 2)
  const artistImage = useArtistImages(cards.map(card => card.artist))

  if (cards.length === 0) return <div className="mt-5" />

  return (
    <div className={`relative ${cards.length > 1 ? 'h-[168px]' : 'h-[92px]'} mt-5 mb-4`} aria-hidden>
      {cards.map((card, i) => (
        <Card
          key={card.key}
          className={`absolute p-3 flex items-center gap-3 ${i === 0 ? 'left-0 right-8 top-0 -rotate-2' : 'left-10 right-0 top-[84px] rotate-[1.5deg]'}`}
        >
          <ArtistPhoto name={card.artist} src={card.image ?? artistImage(card.artist)} className="w-14 h-14" iconSize={18}>
            <DateTag isoDate={card.isoDate} />
          </ArtistPhoto>
          <div className="min-w-0 space-y-1">
            <Label tone="accent">{card.kind}</Label>
            <p className="font-display text-lg font-bold leading-none truncate">{card.artist}</p>
            {card.detail}
          </div>
        </Card>
      ))}
    </div>
  )
}

function KeptChips({ stash }: { stash: WrappedStash }) {
  const counts = countsOf(stash)
  const chips = [
    counts.logs > 0 && `${counts.logs} log${counts.logs === 1 ? '' : 's'}`,
    counts.saves > 0 && `${counts.saves} saved show${counts.saves === 1 ? '' : 's'}`,
    counts.follows > 0 && `${counts.follows} artist${counts.follows === 1 ? '' : 's'} followed`,
  ].filter(Boolean) as string[]
  if (chips.length === 0) return null
  return (
    <div className="-mt-1 mb-4 flex flex-wrap gap-1.5">
      {chips.map(chip => <Chip key={chip} active>{chip}</Chip>)}
    </div>
  )
}

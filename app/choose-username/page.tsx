'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { LOCAL_STORAGE_KEY } from '@/lib/festivals'
import { useAuth } from '@/components/AuthProvider'
import { flushStash, hasStash, takeNextAfterSignIn } from '@/lib/wrapped/stash'
import { pathAfterSignIn } from '@/lib/afterSignIn'
import {
  normalizeUsername, isValidFullName, isValidUsername, normalizeFullName, FULL_NAME_MAX, NAME_RULES_TEXT, USERNAME_RULES_TEXT,
} from '@/lib/username'
import { Logo } from '@/components/Logo'
import {
  ArtistPhoto, Card, ErrorNote, Field, Label, PersonPhoto, Place, Stars, btnPrimary, fieldInput,
} from '@/components/ui'

export default function ChooseUsernamePage() {
  const router   = useRouter()
  const supabase = createClient()
  const { user, loading: authLoading } = useAuth()

  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [error, setError]       = useState<string | null>(null)
  const [loading, setLoading]   = useState(false)
  const [checking, setChecking] = useState(true)
  // Someone who picked a username already and is only here for their name
  // (lib/afterSignIn.ts sends accounts with no name here).
  const [hadUsername, setHadUsername] = useState<string | null>(null)
  // The account couldn't be read. Showing the empty form then would let
  // someone who already has a name and username overwrite them.
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt]       = useState(0)

  useEffect(() => {
    if (authLoading) return
    if (!user) { router.replace('/'); return }
    supabase.from('profiles').select('username, username_set, display_name').eq('id', user.id).maybeSingle().then(async ({ data, error: readError }) => {
      if (readError) { setLoadFailed(true); setChecking(false); return }
      // Sent here by mistake (the read before this one failed): carry on.
      if (data?.username_set && data.display_name?.trim()) {
        const next = await pathAfterSignIn(supabase, user.id)
        router.replace(next === '/choose-username' ? '/feed' : next)
        return
      }
      setLoadFailed(false)
      // Suggest a username they already chose, or the placeholder made from
      // an email address. A phone sign-up's placeholder (user_1a2b3c4d)
      // isn't worth suggesting.
      if (data?.username && (data.username_set || user.email)) setUsername(data.username)
      setHadUsername(data?.username_set ? data.username : null)
      // An email sign-up starts with the part before the @ as its name,
      // which isn't one; anything else they typed themselves.
      const emailPart = user.email?.split('@')[0]
      if (data?.display_name && data.display_name !== emailPart) {
        setFullName(data.display_name)
      } else {
        // A Google sign-in brings its name along, so the field starts filled in.
        const googleName = user.user_metadata?.full_name ?? user.user_metadata?.name
        if (typeof googleName === 'string') setFullName(normalizeFullName(googleName))
      }
      setChecking(false)
    })
  }, [authLoading, user, router, attempt])

  async function handleSubmit() {
    setError(null)
    const name = normalizeFullName(fullName)
    if (!name) { setError('Add your name so friends can find you.'); return }
    const cleaned = normalizeUsername(username)
    if (!cleaned) { setError('Pick a username to continue.'); return }
    if (!isValidFullName(name)) { setError(NAME_RULES_TEXT); return }
    // The one they already have stays theirs, whatever has been reserved since.
    if (cleaned !== hadUsername && !isValidUsername(cleaned)) { setError(USERNAME_RULES_TEXT); return }
    if (!user) { router.replace('/'); return }
    setLoading(true)

    const { error: upsertError } = await supabase.from('profiles').upsert({
      id:           user.id,
      username:     cleaned,
      display_name: name,
      username_set: true,
    })
    if (upsertError) {
      setError(upsertError.code === '23505' ? 'That username is taken. Try another.' : upsertError.message)
      setLoading(false)
      return
    }

    // Fresh from the Wrapped popup's Done: their shows go onto the account
    // now that it has a profile, and they finish on You to see them.
    if (takeNextAfterSignIn() || hasStash()) {
      await flushStash(user.id)
      setLoading(false)
      router.push('/profile')
      return
    }

    setLoading(false)

    // Straight on to finding people you know, unless this is a returning
    // account that already picked a show - then the feed is what they came
    // back for. /find-friends is skippable and leads to the same place.
    const hasFestival = localStorage.getItem(LOCAL_STORAGE_KEY)
    router.push(hasFestival ? '/feed' : '/find-friends')
  }

  if (checking) return null

  if (loadFailed) {
    return (
      <div className="min-h-screen bg-paper text-ink px-5 flex flex-col items-center justify-center gap-4 text-center">
        <p className="text-[13px] text-ink-muted">Your account didn&apos;t load. Check your connection.</p>
        <button type="button" onClick={() => { setChecking(true); setAttempt(n => n + 1) }} className={`${btnPrimary} px-7 py-3 text-xs`}>
          Try again
        </button>
      </div>
    )
  }

  const handle = normalizeUsername(username) || 'yourname'
  const shownName = normalizeFullName(fullName) || 'Your Name'

  return (
    <div className="min-h-screen bg-paper text-ink px-5 pb-8 flex flex-col" data-no-pull-refresh>
      <header className="pt-5 flex items-center justify-between">
        <Logo size="hero" />
        <Label>One last step</Label>
      </header>

      {/* Live preview of how the name will read on a feed card. */}
      <Card className="mt-6 mb-5 -rotate-1 p-3.5 space-y-2.5" aria-hidden>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PersonPhoto name={shownName} className="w-8 h-8 text-sm border border-ink/15" />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{shownName}</p>
              <p className="text-[10px] text-ink-muted truncate"><span className="text-accent">@{handle}</span> · just now</p>
            </div>
          </div>
          <Stars score={5} size={13} />
        </div>
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0 space-y-0.5">
            <p className="font-display text-lg font-bold leading-tight">Your first show</p>
            <Place>Somewhere loud</Place>
          </div>
          <ArtistPhoto name="Your first show" className="w-12 h-12" iconSize={16} />
        </div>
      </Card>

      <Label tone="accent" className="mb-1.5">{hadUsername ? 'Add your name' : 'Your name and username'}</Label>
      <h1 className="font-display text-[32px] font-bold tracking-tight leading-[1.05] mb-1.5">
        Who&apos;s at<br />the show<span className="text-accent">?</span>
      </h1>
      <p className="mb-4 text-[13px] leading-snug text-ink-muted">
        Your full name is how friends find you on Gigl. Your username is your link.
      </p>

      <Card className="p-3.5 flex flex-col gap-2.5">
        <Field label="Full name">
          <input
            value={fullName}
            onChange={e => setFullName(e.target.value)}
            placeholder="First and last name"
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

        {error && <ErrorNote>{error}</ErrorNote>}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={loading}
          className={`${btnPrimary} w-full mt-1 py-4 text-xs ${loading ? 'opacity-70' : ''}`}
        >
          {loading ? 'Please wait...' : 'Continue'}
        </button>
      </Card>

      <div className="flex-1 min-h-6" />
      <p className="pt-6 text-center text-[10px] uppercase tracking-[0.1em] text-ink-faint">
        Rate every set<span className="text-accent">.</span> Rank every moment<span className="text-accent">.</span>
      </p>
    </div>
  )
}

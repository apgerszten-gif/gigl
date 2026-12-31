'use client'

import { useEffect, useLayoutEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { Logo } from '@/components/Logo'
import { RateShowRows, type ListedShow } from '@/components/ShowRows'
import { takeEventPosted, type EventPrompt } from '@/lib/eventPrompts'
import { setEventDock } from '@/lib/eventDock'
import { getPendingLogForArtist } from '@/lib/pendingLogs'
import { createClient } from '@/lib/supabase/client'
import { useStartLogging } from '@/lib/useStartLogging'

// Before the first paint on the phone, so the page never shows the old dock
// for a frame; the server has no layout pass to wait for.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

// The header's "Gigl × goodnoise.", laid out as app/nimino does for re:frame.
// In the light look each sits on its own dark pill, with less padding than
// usual so both fit a narrow phone.
const PILL = '[[data-theme=light]_&]:!px-1.5'

export function EventMark({ logo }: { logo: EventPrompt['logo'] }) {
  return (
    <div className="flex-1 min-w-0 flex items-center justify-center gap-1.5">
      {/* Held at its size: on a narrow phone the other logo gives way. */}
      <div className="flex-shrink-0">
        <Logo href="/feed" className={PILL} />
      </div>
      <span aria-hidden="true" className="font-mono text-[15px] leading-none" style={{ color: '#ffb048', textShadow: '0 0 6px #ff7a22, 0 0 14px #ee4a10' }}>×</span>
      <span className={`logo-plate min-w-0 flex -my-2 ${PILL}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo.src} alt={logo.alt} width={432} height={101} className="w-[132px] max-w-full h-auto" />
      </span>
    </div>
  )
}

// A venue's page on the night of an event with a question of its own
// (lib/eventPrompts.ts): the question, and the night's acts to rate. A star
// opens the log with that performance rating filled in, and saving comes back.
export function EventRating({ prompt, shows }: { prompt: EventPrompt; shows: ListedShow[] }) {
  const { user } = useAuth()
  const startLogging = useStartLogging()
  const [mine, setMine] = useState<Record<string, number>>({})
  const ids = shows.map(s => s.id)
  // The act just saved on the log screen, to say it went up.
  const [posted, setPosted] = useState<string | null>(null)
  useIsoLayoutEffect(() => {
    const act = takeEventPosted()
    if (act) setPosted(act)
  }, [])

  // The page has no dock while it asks the question, and once an act is rated
  // it has "See your Gigl feed" (components/AppDock.tsx); the dock comes back
  // when this page goes. Just posted counts as rated, without waiting for the
  // list to load.
  const rated = !!posted || Object.values(mine).some(stars => stars > 0)
  useIsoLayoutEffect(() => {
    setEventDock(rated ? 'rated' : 'open')
    return () => setEventDock('off')
  }, [rated])

  useEffect(() => {
    if (!user) { setMine({}); return }
    // A rating saved a moment ago may still be waiting to upload.
    const queued: Record<string, number> = {}
    ids.forEach(id => {
      const log = getPendingLogForArtist(user.id, id)
      if (log) queued[id] = log.performance_rating
    })
    // What's queued is known now, so show it (and the feed bar) without
    // waiting on the network.
    if (Object.keys(queued).length > 0) setMine(shown => ({ ...queued, ...shown }))
    createClient().from('logged_shows').select('artist_id, performance_rating').eq('user_id', user.id).in('artist_id', ids)
      .then(({ data }) => setMine({
        ...Object.fromEntries((data ?? []).map(row => [row.artist_id as string, row.performance_rating as number])),
        ...queued,
      }))
  }, [user?.id, ids.join()])

  return (
    <section className="space-y-2.5">
      {/* The page is built on the server with the dock in it, and a phone that
          has just scanned a code shows that for as long as the scripts take to
          load, with the tabs tappable. This keeps it out of the first paint;
          once the page is live, AppDock leaves it out itself. */}
      <style>{'nav[data-app-dock]{display:none}'}</style>
      <h2 className="font-display text-[34px] font-bold leading-[1] tracking-tight">
        How was the <span className="italic text-accent">{prompt.event}?</span>
      </h2>
      {posted ? (
        <p role="status" className="flex items-start gap-2 text-[15px] font-semibold leading-snug">
          <Check className="w-4 h-4 mt-[3px] flex-shrink-0 text-accent" strokeWidth={3} aria-hidden="true" />
          <span>Posted. {posted} is on your profile and Discovery. Rate another set below.</span>
        </p>
      ) : (
        <p className="text-[15px] font-semibold leading-snug">Tap the stars to rate each set you saw.</p>
      )}
      <div className="pt-1.5">
        <RateShowRows
          shows={shows}
          mine={mine}
          onRate={(show, stars) => startLogging(show, { returnTo: window.location.pathname + window.location.search, stars })}
        />
      </div>
    </section>
  )
}

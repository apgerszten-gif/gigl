'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Logo } from '@/components/Logo'
import { ReactionBar } from '@/components/ReactionBar'
import { ScoreStars } from '@/components/ScoreStars'
import { StarRatingRow } from '@/components/StarRatingRow'
import { ArtistPhoto, Card, DateTag, ErrorNote, Label, PersonPhoto, Place, PullQuote, Chip, btnPrimary } from '@/components/ui'
import { RATING_WORDS } from '@/lib/rating'
import { TextReminderNote } from '@/components/TextReminderNote'
import { LOCAL_STORAGE_KEY } from '@/lib/festivals'
import { setActiveShow } from '@/lib/activeShow'
import { saveGuestDraft, stashShowToSave } from '@/lib/pendingLogs'

// The landing page the nimino show's QR codes (shirts, stickers, car) open.
// Rating comes first; then what Gigl is, with a sample of the feed.
// The people and reviews in the feed are samples, not real accounts.

const SIGN_UP = '/auth'
const PLACE = 'Reframe Studios Indoors · Los Angeles'
const SHOW_DATE = '2026-12-18'
const NIMINO_PHOTO = 'https://cdn-images.dzcdn.net/images/artist/d0455af8743c96937ee949937d944752/500x500-000000-80-0-0.jpg'
const avatar = (kind: 'men' | 'women', n: number) => `https://randomuser.me/api/portraits/${kind}/${n}.jpg`

// Signing up from here counts as having picked this show, which is what sends
// a new account to the feed rather than the show picker (lib/afterSignIn.ts,
// app/choose-username).
const SHOW_ID = 'venue-framework-los-angeles-2026-12-18-nimino'
//
// The two ratings are the person's whole review: they go in as a guest draft
// (lib/pendingLogs.ts), which becomes a log on the Feed once the account
// exists. The show is also saved for them, which is what records consent to
// the morning-after text; TextReminderNote under each button says so.
const SHOW = { id: SHOW_ID, artist: 'nimino', venue: 'Reframe Studios Indoors', city: 'Los Angeles', state: 'CA', isoDate: SHOW_DATE, imageUrl: NIMINO_PHOTO }
function saveShowOnly() {
  localStorage.setItem(LOCAL_STORAGE_KEY, SHOW_ID)
  setActiveShow(SHOW)
  stashShowToSave(SHOW)
}
function rememberShow(performance: number, venue: number) {
  localStorage.setItem(LOCAL_STORAGE_KEY, SHOW_ID)
  setActiveShow(SHOW)
  saveGuestDraft({
    artist_id: SHOW_ID, artist_name: 'nimino', stage: null, day: null,
    venue: SHOW.venue, show_date: SHOW_DATE,
    performance_rating: performance, venue_rating: venue, review: null, tags: null,
  })
  stashShowToSave(SHOW)
}

interface Sample {
  username: string; avatar: string; ago: string
  performance: number; venue: number
  review?: string; tags?: string[]
  likes: number; comments: number; liked?: boolean
}

const SAMPLES: Sample[] = [
  {
    username: 'maya.dances', avatar: avatar('women', 44), ago: '12m ago', performance: 5, venue: 4,
    review: 'Incredible set, incredible venue. Can still feel the bass in my loins.',
    tags: ['Front row'], likes: 24, comments: 6, liked: true,
  },
  {
    username: 'jonah_inthepit', avatar: avatar('men', 32), ago: '1h ago', performance: 4, venue: 3,
    review: 'Tender man, savage tunes', tags: ['Loud'], likes: 9, comments: 2,
  },
  {
    username: 'priya.rave', avatar: avatar('women', 68), ago: '3h ago', performance: 3, venue: 5,
    likes: 15, comments: 4,
  },
]

// Under each button, in place of the usual text-reminder note, on the show's
// date only: people scan the codes while the show is still on. Tapping it
// saves the show without any ratings (which is what records consent to the
// morning-after text) and goes on to sign-up, so someone who hasn't seen the
// show end isn't asked to rate it first. From the next day the usual note
// is back.
function RemindMeLink() {
  return (
    <Link
      href={SIGN_UP}
      onClick={saveShowOnly}
      className="block text-center text-[14px] font-semibold leading-snug text-accent underline underline-offset-4 [text-wrap:balance]"
    >
      Click here if the show is still going on and you&apos;d prefer we text you a reminder tomorrow.{' '}
      <ArrowRight className="inline w-4 h-4 -mt-0.5" strokeWidth={2.5} aria-hidden="true" />
    </Link>
  )
}

// Whether it is the show's date where the visitor is. Worked out after the
// page loads (the server's date isn't theirs), so nothing shows until then.
function useShowNight() {
  const [night, setNight] = useState<boolean | null>(null)
  useEffect(() => {
    const d = new Date()
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    setNight(today === SHOW_DATE)
  }, [])
  return night
}

function ReminderLine({ night }: { night: boolean | null }) {
  if (night === null) return null
  return night ? <RemindMeLink /> : <TextReminderNote className="text-center" />
}

function SampleCard({ s }: { s: Sample }) {
  const [liked, setLiked] = useState(!!s.liked)
  return (
    <div className="bg-cream border border-ink rounded-card shadow-riso overflow-hidden">
      <div className="px-3.5 pt-2.5 pb-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <PersonPhoto name={s.username} src={s.avatar} className="w-7 h-7 text-xs border border-ink/15" />
            <div className="min-w-0">
              <p className="text-[10.7px] font-semibold truncate">@{s.username}</p>
              <p className="text-[9.4px] text-ink-muted">{s.ago}</p>
            </div>
          </div>
          <ScoreStars performance={s.performance} venue={s.venue} size={13} />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="flex-1 min-w-0 space-y-0.5">
            <p className="font-display text-[17px] font-bold tracking-tight leading-tight">nimino</p>
            <Place compact>{PLACE}</Place>
          </div>
          <ArtistPhoto name="nimino" src={NIMINO_PHOTO} className="w-[58px] h-[58px]" iconSize={20}>
            <DateTag isoDate={SHOW_DATE} />
          </ArtistPhoto>
        </div>
        {s.review && <PullQuote compact>{s.review}</PullQuote>}
        {s.tags && <div className="flex flex-wrap gap-1">{s.tags.map(t => <Chip key={t} compact>{t}</Chip>)}</div>}
      </div>
      <ReactionBar
        likeCount={s.likes + (liked && !s.liked ? 1 : 0)} likedByMe={liked} commentCount={s.comments}
        onToggleLike={() => setLiked(v => !v)} onOpenLikers={() => {}} onOpenComments={() => {}}
      />
    </div>
  )
}

export default function NiminoLanding() {
  const night = useShowNight()
  const [performance, setPerformance] = useState(0)
  const [venue, setVenue] = useState(0)
  // Either button leads on to sign-up, so both ratings must be in first. A
  // click without them is stopped and says what's missing; the message goes
  // away on its own once both are given.
  const [tried, setTried] = useState(false)
  const ratingsRef = useRef<HTMLDivElement>(null)
  const missing = performance === 0 && venue === 0 ? 'both the Performance and Venue stars'
    : performance === 0 ? 'the Performance stars'
    : venue === 0 ? 'the Venue stars'
    : null
  const showError = tried && missing !== null

  function continueToSignUp(e: React.MouseEvent, scrollUp: boolean) {
    if (missing) {
      e.preventDefault()
      setTried(true)
      if (scrollUp) ratingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    rememberShow(performance, venue)
  }
  const error = showError && (
    <div role="alert"><ErrorNote>Rate {missing} for nimino before you continue.</ErrorNote></div>
  )

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="max-w-md mx-auto px-5 pt-3 pb-3">
        {/* The whole Gigl × re:frame lockup is one link to Gigl's home, the
            feed, which for someone with no account opens with the welcome card
            and tour. Opening it from here leaves the ratings below unsaved. */}
        <Link href="/feed" aria-label="Go to Gigl home" className="flex items-center justify-center gap-4">
          <Logo />
          <span className="font-mono text-[15px] leading-none" style={{ color: '#ffb048', textShadow: '0 0 6px #ff7a22, 0 0 14px #ee4a10' }}>×</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/reframe-neon.png" alt="re:frame" style={{ height: 54, width: 'auto', marginTop: -6, marginBottom: -6 }} />
        </Link>
        <div className="mt-3 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(255,150,60,.45), transparent)' }} />
      </header>

      <main className="px-5 pb-16 max-w-md mx-auto space-y-9">
        <section className="pt-4 space-y-5">
          <Label tone="accent">Step 1 · 10 seconds</Label>
          <h1 className="font-display text-[42px] font-bold leading-[0.95] tracking-tight">
            How was <span className="shadow-marker italic">nimino?</span>
          </h1>

          <Card className="p-3 flex items-center gap-3">
            <ArtistPhoto name="nimino" src={NIMINO_PHOTO} className="w-14 h-14"><DateTag isoDate={SHOW_DATE} /></ArtistPhoto>
            <div className="flex-1 min-w-0">
              <Label tone="accent">Fri, Dec 18</Label>
              <h2 className="font-display text-base font-bold leading-tight">nimino</h2>
              <Place className="mt-0.5">{PLACE}</Place>
            </div>
          </Card>

          <div ref={ratingsRef} className="scroll-mt-24">
          <Card className="p-4 space-y-4">
            <StarRatingRow label="Performance" value={performance} onChange={setPerformance} words={RATING_WORDS.performance} />
            <StarRatingRow label="Venue" value={venue} onChange={setVenue} words={RATING_WORDS.venue} />
          </Card>
          </div>

          {error}
          <Link href={SIGN_UP} onClick={e => continueToSignUp(e, false)} className={`${btnPrimary} w-full py-3.5 text-[14px]`}>Save my rating</Link>
          <ReminderLine night={night} />
        </section>

        <section className="space-y-4">
          <Label tone="accent">Step 2 · Meet Gigl</Label>
          <h2 className="font-display text-[31px] font-bold leading-[1] tracking-tight">Be the critic<span className="text-accent">.</span></h2>
          <p className="text-[16px] leading-snug text-ink-muted">Gigl is where you rate, rank, and share every show you&apos;ve been to. Like Letterboxd, but for live music.</p>

          <div className="pt-1 space-y-3">
            <Label className="text-center">↓ This is what your feed looks like</Label>
            <div className="space-y-3">{SAMPLES.map(s => <SampleCard key={s.username} s={s} />)}</div>
          </div>

          {error}
          <Link href={SIGN_UP} onClick={e => continueToSignUp(e, true)} className={`${btnPrimary} w-full py-3.5 text-[15px]`}>Sign up now</Link>
          <ReminderLine night={night} />
        </section>
      </main>
    </div>
  )
}

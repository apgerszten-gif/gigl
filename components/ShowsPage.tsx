'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Check, ChevronRight, Share2 } from 'lucide-react'
import { nameKey } from '@/lib/nameKey'
import { isOpenerId } from '@/lib/openers'
import { venuePhoto, venuePhotoCredit } from '@/lib/venuePhotos'
import { eventPrompt, inLineupOrder } from '@/lib/eventPrompts'
import { EventMark, EventRating } from '@/components/EventRating'
import { distanceInMiles } from '@/lib/geo'
import { useNearby } from '@/lib/useNearby'
import { useSearchCity } from '@/lib/useSearchCity'
import { artistHref, venueHref } from '@/lib/showLinks'
import type { ShowRating } from '@/lib/showRatings'
import { shareLink } from '@/lib/share'
import { useShowSaving } from '@/lib/useShowSaving'
import { useShowSharing } from '@/lib/useShowSharing'
import { TextReminderNote } from '@/components/TextReminderNote'
import { useStartLogging } from '@/lib/useStartLogging'
import { FollowNameButton } from '@/components/FollowNameButton'
import { Logo } from '@/components/Logo'
import { RankingDetailSheet } from '@/components/RankingDetailSheet'
import { PastShowRows, ShimmerRows, UpcomingShowRows, type ListedShow, type RowText } from '@/components/ShowRows'
import { ArtistPhoto, BackHeader, Card, EmptyState, ErrorNote, Label, Place, Stars, Stat, btnSecondary, iconBtn } from '@/components/ui'

// The body of an artist's page (/artists) or a venue's (/venues): every show
// Gigl has for it, coming up and past, each one a tap from Save or Log. The
// server page reads the catalogue and the ratings; this adds the buttons, and
// shows older than the catalogue from setlist.fm. Past shows are one list,
// newest first: nobody needs to know which source a night came from, so the
// older ones are merged in as they load, with only setlist.fm's credit left
// beside the heading.

interface Props {
  kind:     'artist' | 'venue'
  name:     string
  // A venue's city and state. Unused for an artist.
  city?:    string
  state?:   string
  photo?:   string | null
  upcoming: ListedShow[]
  past:     ListedShow[]
  ratings:  Record<string, ShowRating>
  overall:  ShowRating | null
  // A venue's page only: the date the server calls today. Shows from that day
  // and the one before are listed first, for someone standing in the room.
  today?:   string
}

// Rows on screen before "Show more", and how many each tap adds.
const FIRST_ROWS = 10
const MORE_ROWS = 25

// Fewer past shows than this and setlist.fm is asked straight away, so a page
// for a band the catalogue barely knows isn't nearly empty. Otherwise it waits
// for a tap: setlist.fm allows 1,440 requests a day (lib/setlistfm.ts).
const AUTO_EARLIER_BELOW = 5

// setlist.fm and Ticketmaster spell acts and cities differently ("Melt‐Banana"
// with a Unicode hyphen, "The National" and "National"). Letters and digits
// only, a leading "the" dropped. Same rule as /api/shows/past.
function loose(name: string): string {
  return nameKey(name).replace(/^the /, '').replace(/[^a-z0-9]/g, '')
}

// What a venue is called on setlist.fm, which matches rooms by the start of
// their name: Ticketmaster's "Fillmore Auditorium (Denver)" and "The Fillmore
// Minneapolis presented by Affinity Plus" are "Fillmore Auditorium" and "The
// Fillmore Minneapolis" there.
function setlistVenueName(venue: string): string {
  return venue.replace(/\s*\(.*\)\s*$/, '').replace(/\s+presented by .*$/i, '').trim()
}

export function ShowsPage({ kind, name, city, state, photo, upcoming, past, ratings, overall, today }: Props) {
  const router = useRouter()
  const startLogging = useStartLogging()
  const { savedIds, saveFailed, toggleSave, signUpSheet } = useShowSaving()
  const { share, shareSheet } = useShowSharing()

  // The page itself, to send someone: needs no account to open.
  const [pageCopied, setPageCopied] = useState(false)
  async function sharePage() {
    const result = await shareLink({
      title: `${name} on Gigl`,
      text:  kind === 'artist' ? `${name}'s shows on Gigl` : `Shows at ${name} on Gigl`,
      url:   window.location.href,
    })
    if (result === 'copied') {
      setPageCopied(true)
      setTimeout(() => setPageCopied(false), 2500)
    }
  }

  // Where you are, if you've shared it anywhere in Gigl or picked a city on
  // Upcoming: the shows near you come first, so a tour's local date isn't
  // forty rows down. This page never asks for location itself (passive); it
  // uses the answer the Feed and Upcoming already keep on this phone.
  const nearby = useNearby({ passive: true })
  const searchCity = useSearchCity()
  const centre = searchCity.city ?? (nearby.active ? nearby.coords : null)
  const radius = nearby.radiusMiles
  const whereLabel = searchCity.city ? `${searchCity.city.city}, ${searchCity.city.state}` : 'you'

  const [upcomingShown, setUpcomingShown] = useState(FIRST_ROWS)
  const [pastShown, setPastShown] = useState(FIRST_ROWS)

  // Arriving from the Feed's search, back should land on those results,
  // which the Feed keeps in its URL. A shared link has nothing to go back to.
  function goBack() {
    // Rating and coming back leaves the form ahead in history, which the
    // length counts too, so on such a night ask whether anything is behind.
    // A browser that can't say gets the Feed.
    const behind = prompt
      ? (window as { navigation?: { canGoBack: boolean } }).navigation?.canGoBack ?? false
      : window.history.length > 1
    if (behind) router.back()
    else router.push('/feed')
  }

  // On an artist's page every row is theirs, so a row names the venue; on a
  // venue's page, the act.
  const describe = (show: ListedShow): RowText => {
    const support = show.support && show.support.length > 0 ? show.support : null
    if (kind === 'venue') {
      return { title: show.artist, place: '', note: show.headliner ? `with ${show.headliner}` : support ? `with ${support.join(', ')}` : null }
    }
    // A night they opened: their own show once it's happened, the
    // headliner's to save before that.
    const headliner = show.headliner ?? (nameKey(show.artist) !== nameKey(name) ? show.artist : null)
    return {
      title: show.venue,
      place: [show.city, show.state].filter(Boolean).join(', '),
      note:  headliner ? `Supporting ${headliner}` : support ? `with ${support.join(', ')}` : null,
    }
  }

  // An upcoming row opens the page of whatever its title names: the venue on
  // an artist's page, the act on a venue's. Not the show's own page, which
  // only exists once someone has logged it.
  const upcomingHref = (show: ListedShow): string => kind === 'venue'
    ? artistHref(show.artist)
    : venueHref({ name: show.venue, city: show.city, state: show.state })

  // ── Earlier shows, from setlist.fm (merged into Past shows) ─────────────
  // `a:1` and `v:1` tell /api/shows/past to read the name only as an artist,
  // or only as a venue. Each load hands back where the next one starts.
  const [earlier, setEarlier]               = useState<ListedShow[]>([])
  const [earlierNext, setEarlierNext]       = useState<string | null>(kind === 'artist' ? 'a:1' : 'v:1')
  const [earlierLoading, setEarlierLoading] = useState(false)
  const [earlierAsked, setEarlierAsked]     = useState(false)
  // The last load didn't come back. Where it was to start from is kept, so
  // its button stays and tries again.
  const [earlierFailed, setEarlierFailed]   = useState(false)
  const loadingRef = useRef(false)

  async function loadEarlier() {
    if (!earlierNext || loadingRef.current) return
    loadingRef.current = true
    setEarlierLoading(true)
    setEarlierAsked(true)
    setEarlierFailed(false)
    try {
      const params = new URLSearchParams({ q: kind === 'artist' ? name : setlistVenueName(name), cursor: earlierNext })
      if (kind === 'venue' && city) params.set('city', city)
      const res = await fetch(`/api/shows/past?${params.toString()}`)
      const data = res.ok ? await res.json() : null
      if (!data || data.failed) { setEarlierFailed(true); return }
      setEarlier(shown => {
        const known = new Set([...past, ...shown].map(s => s.id))
        // A night the page already lists is the same show: setlist.fm files
        // each act's set separately, so the openers of a show the catalogue
        // has under its headliner would otherwise turn up again here.
        // One act's set that someone logged at a venue isn't the whole night.
        const listedNights = new Set(past.filter(s => kind === 'artist' || !(s.id.startsWith('setlistfm-') || isOpenerId(s.id))).map(s => s.isoDate))
        // The artist search can bring back a second act with a similar name,
        // and the venue search other cities' rooms of the same name.
        const fits = (s: ListedShow) => kind === 'artist'
          ? loose(s.artist) === loose(name)
          : !city || loose(s.city) === loose(city)
        const fresh = (data.shows ?? []).filter((s: ListedShow) => !known.has(s.id) && !listedNights.has(s.isoDate) && fits(s))
        return [...shown, ...fresh]
      })
      setEarlierNext(data.next ?? null)
    } catch (err) {
      console.error('earlier shows failed:', err)
      setEarlierFailed(true)
    } finally {
      loadingRef.current = false
      setEarlierLoading(false)
    }
  }

  useEffect(() => {
    if (past.length < AUTO_EARLIER_BELOW) loadEarlier()
    // Once, on arrival; later loads are the button's.
  }, [])

  // "N Ratings" opens every rating behind it, reviews included, in a sheet
  // (RankingDetailSheet); each one taps through to that show's page.
  const [ratingsOpen, setRatingsOpen] = useState(false)
  const closeRatings = useCallback(() => setRatingsOpen(false), [])
  const ratedShowIds = useMemo(() => Object.keys(ratings), [ratings])

  // One list, newest first. A stable sort, so the catalogue's copy stays
  // ahead of anything stamped the same day. Earlier shows that have loaded
  // are always on screen (they were asked for); "Show more" only pages
  // through the rest.
  const allPast = useMemo(() => {
    const day = (s: ListedShow) => s.isoDate ?? ''
    return [...past, ...earlier].sort((a, b) => day(b).localeCompare(day(a)))
  }, [past, earlier])
  // Tonight's and last night's shows come out of Past shows to the top.
  const lastNight = today ? new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : null
  const onTop = [{ label: 'Tonight', date: today }, { label: 'Last night', date: lastNight }]
    .map(g => ({ label: g.label, shows: g.date ? past.filter(s => s.isoDate === g.date) : [] }))
    .filter(g => g.shows.length > 0)
  const older = allPast.filter(s => !onTop.some(g => g.shows.includes(s)))
  const pastVisible = older.slice(0, pastShown + earlier.length)
  const pastTotal = allPast.length
  // A show someone logged can be from any year.
  const yearAgo = new Date((today ? Date.parse(`${today}T00:00:00Z`) : Date.now()) - 366 * 86400000).toISOString().slice(0, 10)
  const pastYear = past.filter(s => s.isoDate == null || s.isoDate >= yearAgo).length

  // A night with a question of its own (lib/eventPrompts.ts): the page is
  // the question and that night's acts to rate, and nothing below them.
  const event = kind === 'venue' ? eventPrompt(name, city ?? '', today) : null
  const eventShows = event ? inLineupOrder(past.filter(s => s.isoDate === event.date), event) : []
  const prompt = eventShows.length > 0 ? event : null
  // With everything up top and nothing more to load, Past shows has nothing.
  const allOnTop = onTop.length > 0 && older.length === 0 && !earlierLoading && !earlierNext
  const ratingCount = overall?.count ?? 0

  // Coming up, split at the radius: shows within it (with their distance),
  // then everything else. A show with no coordinates can't be placed, so it
  // sits with the rest. Both halves stay soonest first.
  const { nearUpcoming, farUpcoming } = useMemo(() => {
    if (!centre) return { nearUpcoming: [] as ListedShow[], farUpcoming: upcoming }
    const near: ListedShow[] = []
    const far: ListedShow[] = []
    for (const show of upcoming) {
      const miles = show.lat != null && show.lng != null
        ? distanceInMiles(centre, { lat: show.lat, lng: show.lng })
        : null
      if (miles != null && miles <= radius) near.push({ ...show, distanceMiles: miles })
      else far.push(show)
    }
    return { nearUpcoming: near, farUpcoming: far }
  }, [upcoming, centre?.lat, centre?.lng, radius])
  const nearVisible = nearUpcoming.slice(0, upcomingShown)
  const farVisible = farUpcoming.slice(0, Math.max(0, upcomingShown - nearUpcoming.length))
  const place = [city, state].filter(Boolean).join(', ')
  const photoCredit = kind === 'venue' ? venuePhotoCredit(name, city ?? '') : null

  return (
    <div className="min-h-screen bg-paper text-ink">
      <BackHeader
        title={prompt ? <EventMark logo={prompt.logo} /> : <Logo href="/feed" />}
        onBack={goBack}
        right={(
          <button
            type="button"
            onClick={sharePage}
            aria-label={pageCopied ? 'Link copied' : `Share ${name}'s page`}
            className={`${iconBtn} flex-shrink-0`}
          >
            {pageCopied ? <Check className="w-4 h-4" strokeWidth={2.5} /> : <Share2 className="w-4 h-4" strokeWidth={2} />}
          </button>
        )}
      />

      <div className="px-5 pt-5 pb-24 space-y-5">
        <div className="flex items-center gap-4">
          {kind === 'artist'
            ? <ArtistPhoto name={name} src={photo} className="w-24 h-24" iconSize={34} />
            : <ArtistPhoto name={name} src={venuePhoto(name, city ?? '')} icon={Building2} className="w-24 h-24" iconSize={34} />}
          <div className="flex-1 min-w-0 space-y-1.5">
            {!prompt && <Label>{kind === 'artist' ? 'Artist' : 'Venue'}</Label>}
            <h1 className="font-display text-[28px] font-bold tracking-tight leading-none break-words">{name}</h1>
            {kind === 'venue' && place && <Place>{place}</Place>}
            {kind === 'artist' && overall && <Stars score={overall.performance} size={20} />}
            {/* Following puts their upcoming shows under Following on the
                Upcoming tab. Not on an event's night: the stars are the one
                thing asked for. */}
            {!prompt && (
              <div className="pt-1">
                <FollowNameButton follow={{ kind, name, city: city ?? '', state: state ?? '' }} />
              </div>
            )}
          </div>
        </div>

        {prompt ? <EventRating prompt={prompt} shows={eventShows} /> : (
          <>
            <Card className="flex py-3">
              <Stat value={upcoming.length} label="Coming up" />
              <div className="flex-1 flex border-l border-ink/10">
                <Stat value={kind === 'artist' ? pastTotal : pastYear} label={kind === 'artist' ? 'Past shows' : 'Past year'} />
              </div>
              <div className="flex-1 flex border-l border-ink/10">
                {ratingCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setRatingsOpen(true)}
                    aria-label={`See the ${ratingCount === 1 ? 'rating' : `${ratingCount} ratings`} for ${name}`}
                    className="flex-1 flex hover:text-accent"
                  >
                    <Stat value={ratingCount} label="Ratings" after={<ChevronRight className="w-3 h-3 -mr-1" strokeWidth={2.5} />} />
                  </button>
                ) : (
                  <Stat value={ratingCount} label="Ratings" />
                )}
              </div>
            </Card>

            {saveFailed && <ErrorNote>Couldn&apos;t update your saved shows. Try again.</ErrorNote>}

            {onTop.map(group => (
              <section key={group.label}>
                <Label className="mb-2">{group.label}</Label>
                <PastShowRows shows={group.shows} onLog={startLogging} ratings={ratings} describe={describe} />
              </section>
            ))}

            <section>
              <Label className="mb-2">Coming up</Label>
              {upcoming.length === 0 ? (
                <EmptyState>No upcoming shows listed{kind === 'artist' ? ' for them' : ' here'} yet.</EmptyState>
              ) : (
                <div className="space-y-3">
                  {centre ? (
                    <>
                      {nearUpcoming.length > 0 ? (
                        <>
                          <Label className="px-1">Near {whereLabel} · {radius} mi</Label>
                          <UpcomingShowRows shows={nearVisible} savedIds={savedIds} onToggleSave={toggleSave} onShare={share} hrefOf={upcomingHref} describe={describe} />
                        </>
                      ) : (
                        <p className="px-1 text-[11px] leading-snug text-ink-faint">Nothing within {radius} mi of {whereLabel}.</p>
                      )}
                      {farVisible.length > 0 && (
                        <>
                          {nearUpcoming.length > 0 && <Label className="px-1 pt-1">Everywhere else</Label>}
                          <UpcomingShowRows shows={farVisible} savedIds={savedIds} onToggleSave={toggleSave} onShare={share} hrefOf={upcomingHref} describe={describe} />
                        </>
                      )}
                    </>
                  ) : (
                    <UpcomingShowRows shows={upcoming.slice(0, upcomingShown)} savedIds={savedIds} onToggleSave={toggleSave} onShare={share} hrefOf={upcomingHref} describe={describe} />
                  )}
                  <TextReminderNote />
                  {upcoming.length > upcomingShown && (
                    <button type="button" onClick={() => setUpcomingShown(n => n + MORE_ROWS)} className={`${btnSecondary} w-full py-2.5 text-[11px]`}>
                      Show more
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* setlist.fm's terms ask for a credit wherever its data appears,
                with a link search engines can follow - so no rel="nofollow". It
                shows once any of its shows is in the list. */}
            <section hidden={allOnTop}>
              <div className="flex items-baseline justify-between gap-3 pb-2">
                <Label>Past shows</Label>
                {allPast.some(s => s.id.startsWith('setlistfm-')) && (
                  <a
                    href="https://www.setlist.fm"
                    target="_blank"
                    rel="noopener"
                    className="text-[10px] font-semibold uppercase tracking-label text-ink-faint underline underline-offset-[3px] hover:text-accent"
                  >
                    via setlist.fm
                  </a>
                )}
              </div>
              {pastTotal === 0 && !earlierLoading && !earlierNext ? (
                <EmptyState>
                  {kind === 'artist' ? 'Gigl hasn’t listed a past show for them yet.' : 'Gigl hasn’t listed a show here yet.'}
                </EmptyState>
              ) : (
                <div className="space-y-3">
                  {pastVisible.length > 0 && <PastShowRows shows={pastVisible} onLog={startLogging} ratings={ratings} describe={describe} />}
                  {earlierLoading && <ShimmerRows count={2} />}
                  {!earlierLoading && older.length > pastVisible.length ? (
                    <button type="button" onClick={() => setPastShown(n => n + MORE_ROWS)} className={`${btnSecondary} w-full py-2.5 text-[11px]`}>
                      Show more
                    </button>
                  ) : !earlierLoading && earlierNext ? (
                    <button type="button" onClick={loadEarlier} className={`${btnSecondary} w-full py-2.5 text-[11px]`}>
                      {earlierFailed ? 'Couldn’t load older shows. Try again' : earlierAsked ? 'Show earlier shows' : 'Look for older shows'}
                    </button>
                  ) : null}
                </div>
              )}
            </section>
          </>
        )}

        {/* A Creative Commons photo's licence asks for this. */}
        {photoCredit && (
          <p className="text-center">
            <a
              href={photoCredit.href}
              target="_blank"
              rel="noopener"
              className="text-[10px] font-semibold uppercase tracking-label text-ink-faint underline underline-offset-[3px] hover:text-accent"
            >
              Photo: {photoCredit.text}
            </a>
          </p>
        )}
      </div>

      {ratingsOpen && (
        <RankingDetailSheet
          list={kind === 'artist' ? 'artists' : 'venues'}
          mode="ratings"
          name={name}
          showIds={ratedShowIds}
          // An artist is judged on Performance and a room on Venue, as on Leaders.
          metric={kind === 'venue' ? 'venue' : 'performance'}
          onClose={closeRatings}
        />
      )}
      {signUpSheet}
      {shareSheet}
    </div>
  )
}

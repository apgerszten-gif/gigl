'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, ImagePlus, MapPin, Plus, Search } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { localTodayIso } from '@/lib/dates'
import { matchesDates, splitDates } from '@/lib/shows/searchTerms'
import { useShowSaving } from '@/lib/useShowSaving'
import { useNearby } from '@/lib/useNearby'
import { useFirstRun } from '@/lib/firstRun'
import { FirstRunGuide } from '@/components/FirstRunGuide'
import { TextReminderNote } from '@/components/TextReminderNote'
import { useStartLogging } from '@/lib/useStartLogging'
import { useAuth } from '@/components/AuthProvider'
import { AppHeader } from '@/components/AppHeader'
import { Logo } from '@/components/Logo'
import BottomNav from '@/components/BottomNav'
import { LoadFailed } from '@/components/LoadFailed'
import { PastShowRows, ShimmerRows, UpcomingShowRows, type ListedShow } from '@/components/ShowRows'
import { Chip, EmptyState, ErrorNote, Label, btnSecondary } from '@/components/ui'

type Show = ListedShow

const SEARCH_DEBOUNCE_MS = 350

// setlist.fm allows 1,440 requests a day, so its half of a search waits
// longer for typing to settle, and doesn't start until a name is plausible.
// See lib/setlistfm.ts.
const PAST_DEBOUNCE_MS = 700
const PAST_MIN_QUERY   = 3

// Near me: shows within the radius the person has picked (50 miles unless they
// changed it on Upcoming). Coordinates are rounded to about a kilometre before
// they go in a URL.
const COORD_PRECISION = 2

type View = 'past' | 'upcoming'

// Picking the show you went to - the first step of logging one, and the only
// thing the dock's Log button opens.
//
// This used to serve two dock tabs: Search, headed "Find a show", and Log
// with ?mode=log, headed "What did you see?". Same screen, same results,
// different sentence. Once search started returning only shows that have
// already happened there was no second idea left to express, so the Search
// tab and the mode flag both went.
//
// Until something is typed it's three things and nothing else: the search,
// "Find shows in your photos" and "Add a show yourself". It used to open on
// a list of the past week's shows from everywhere, which was busy and
// random. Typing brings up Near me and the results in place of the two
// buttons, and the add tile follows the results.
export default function SelectShowPage() {
  const { user } = useAuth()
  const select = useStartLogging()

  const [query, setQuery] = useState('')
  // The tour lights the search box and then says nothing more until the log
  // screen: from the first tap into the box it stays out of the way.
  const tour = useFirstRun()
  const [tourTouched, setTourTouched] = useState(false)
  // Upcoming shows have their own tab in the dock (/upcoming), so this screen
  // only logs shows that happened. The upcoming list code below is dormant.
  const [view]   = useState<View>('past')

  // Every word of the search can be a name or a date (lib/shows/searchTerms.ts).
  // The names go to setlist.fm; the dates narrow what comes back from it.
  const typed = splitDates(query)

  // Where you are comes from the same place as the Feed and Upcoming
  // (lib/useNearby.ts), so sharing it once holds here too, as does the radius
  // picked on Upcoming and turning Near me off. This screen never asks on
  // arrival (people land on it straight from a QR code): it uses what was
  // already shared, and the Near me chip is what asks.
  const nearby = useNearby({ passive: true })
  const near = { status: nearby.status === 'unavailable' ? ('failed' as const) : nearby.status }
  function toggleNearMe() {
    if (nearby.status === 'on' || nearby.status === 'locating') nearby.disable()
    else nearby.enable()
  }
  const radiusMiles = nearby.radiusMiles
  const nearLat = nearby.active && nearby.coords ? nearby.coords.lat.toFixed(COORD_PRECISION) : null
  const nearLng = nearby.active && nearby.coords ? nearby.coords.lng.toFixed(COORD_PRECISION) : null
  const area = nearLat && nearLng ? `within ${radiusMiles} mi of you` : null

  // Shows you've already logged, so their rows say so (and open the log to
  // update it) instead of offering "+ Log" again. A log's artist_id is the
  // show's id.
  const [loggedIds, setLoggedIds] = useState<Set<string>>(new Set())
  useEffect(() => {
    if (!user) { setLoggedIds(new Set()); return }
    createClient().from('logged_shows').select('artist_id').eq('user_id', user.id)
      .then(({ data, error }) => {
        if (error) { console.error('logged show ids failed:', error.message); return }
        setLoggedIds(new Set((data ?? []).map(row => row.artist_id as string)))
      })
  }, [user?.id])

  // Saving, on the Upcoming list. Tapping Save signed out opens the sign-up
  // sheet, and the save finishes once it hands back an account.
  const { savedIds, saveFailed, toggleSave, signUpSheet } = useShowSaving()

  const [results, setResults] = useState<Show[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState(false)
  const [retryToken, setRetryToken] = useState(0)

  // Where the next page of the Upcoming list starts, and which search the list
  // on screen belongs to, so a page that lands after the search has changed is
  // dropped rather than appended.
  const [upcomingNext, setUpcomingNext]       = useState<number | null>(null)
  const [upcomingMoreLoading, setUpcomingMoreLoading] = useState(false)
  const upcomingSearch = useRef('')

  // Debounced so typing doesn't fire a request per keystroke. With nothing
  // typed there's no list on Been to, so nothing is fetched. (The dormant
  // Upcoming list still browses with an empty query, at once.)
  useEffect(() => {
    const trimmed = query.trim()
    upcomingSearch.current = `${view}|${trimmed}|${nearLat}|${nearLng}|${retryToken}`
    setUpcomingNext(null)
    setUpcomingMoreLoading(false)
    if (!trimmed && view === 'past') {
      setResults([])
      setError(false)
      setLoading(false)
      return
    }
    // A first search shimmers while the debounce runs, rather than saying
    // nothing matched before it has asked.
    if (results.length === 0) setLoading(true)
    const controller = new AbortController()
    const timeoutId = setTimeout(async () => {
      setLoading(true)
      setError(false)
      try {
        const params = new URLSearchParams({ q: trimmed })
        // The phone's date, so the evening's list ends tonight and not at UTC's tomorrow.
        params.set('today', localTodayIso())
        if (view === 'upcoming') params.set('when', 'upcoming')
        if (nearLat && nearLng) {
          params.set('lat', nearLat)
          params.set('lng', nearLng)
          params.set('radius', String(radiusMiles))
        }
        const res = await fetch(`/api/shows/search?${params.toString()}`, { signal: controller.signal })
        if (!res.ok) throw new Error(`search failed: ${res.status}`)
        const data = await res.json()
        setResults(data.shows ?? [])
        setUpcomingNext(data.next ?? null)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('show search failed:', err)
          setError(true)
          setResults([])
        }
      } finally {
        setLoading(false)
      }
    }, trimmed ? SEARCH_DEBOUNCE_MS : 0)

    return () => { clearTimeout(timeoutId); controller.abort() }
  }, [query, view, retryToken, nearLat, nearLng, radiusMiles])

  async function loadMoreUpcoming() {
    if (upcomingNext == null || upcomingMoreLoading) return
    const search = upcomingSearch.current
    setUpcomingMoreLoading(true)
    try {
      const params = new URLSearchParams({ q: query.trim(), when: 'upcoming', offset: String(upcomingNext) })
      if (nearLat && nearLng) {
        params.set('lat', nearLat)
        params.set('lng', nearLng)
        params.set('radius', String(radiusMiles))
      }
      const res = await fetch(`/api/shows/search?${params.toString()}`)
      const data = res.ok ? await res.json() : null
      if (upcomingSearch.current !== search) return
      if (data) {
        setResults(shown => {
          const ids = new Set(shown.map(s => s.id))
          return [...shown, ...(data.shows ?? []).filter((s: Show) => !ids.has(s.id))]
        })
        setUpcomingNext(data.next ?? null)
      }
    } catch (err) {
      console.error('more upcoming shows failed:', err)
    } finally {
      if (upcomingSearch.current === search) setUpcomingMoreLoading(false)
    }
  }

  // Shows from before the catalogue began, from setlist.fm. Fetched beside
  // the catalogue search rather than inside it, so the catalogue's results
  // never wait on an outside service; a failure just means none appear.
  //
  // Newest first, a load at a time over five years: `pastNext` is where the
  // last load stopped, and "Show earlier shows" picks up from there.
  const [past, setPast]               = useState<Show[]>([])
  const [pastLoading, setPastLoading] = useState(false)
  const [pastNext, setPastNext]       = useState<string | null>(null)
  const [moreLoading, setMoreLoading] = useState(false)
  // setlist.fm's half of the search, and its "Show earlier shows", not
  // coming back: said on the page, so neither reads as "nothing matched".
  const [pastFailed, setPastFailed]   = useState(false)
  const [moreFailed, setMoreFailed]   = useState(false)

  // The search the list on screen belongs to, so an older load that lands
  // after the query has changed is dropped rather than appended.
  const pastSearch = useRef('')

  function pastUrl(q: string, cursor?: string) {
    const params = new URLSearchParams({ q })
    if (typed.year) params.set('year', typed.year)
    if (nearLat && nearLng) {
      params.set('lat', nearLat)
      params.set('lng', nearLng)
      params.set('radius', String(radiusMiles))
    }
    if (cursor) params.set('cursor', cursor)
    return `/api/shows/past?${params.toString()}`
  }

  useEffect(() => {
    // The names in the search; its dates are applied to what comes back.
    const trimmed = typed.text
    pastSearch.current = `${trimmed}|${typed.year}|${nearLat}|${nearLng}`
    setPast([])
    setPastNext(null)
    setMoreLoading(false)
    setPastFailed(false)
    setMoreFailed(false)
    // setlist.fm only knows shows that already happened.
    if (view !== 'past' || trimmed.length < PAST_MIN_QUERY) { setPastLoading(false); return }

    setPastLoading(true)
    const controller = new AbortController()
    const timeoutId = setTimeout(async () => {
      try {
        const res = await fetch(pastUrl(trimmed), { signal: controller.signal })
        const data = res.ok ? await res.json() : null
        setPastLoading(false)
        if (!data || data.failed) { setPastFailed(true); return }
        setPast(data.shows ?? [])
        setPastNext(data.next ?? null)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('past show search failed:', err)
          setPastLoading(false)
          setPastFailed(true)
        }
      }
    }, PAST_DEBOUNCE_MS)

    return () => { clearTimeout(timeoutId); controller.abort() }
  }, [typed.text, typed.year, view, nearLat, nearLng, radiusMiles, retryToken])

  async function loadEarlier() {
    if (!pastNext || moreLoading) return
    const search = pastSearch.current
    setMoreLoading(true)
    setMoreFailed(false)
    try {
      const res = await fetch(pastUrl(typed.text, pastNext))
      const data = res.ok ? await res.json() : null
      if (pastSearch.current !== search) return
      if (!data || data.failed) {
        setMoreFailed(true)
      } else {
        setPast(shown => {
          const ids = new Set(shown.map(s => s.id))
          return [...shown, ...(data.shows ?? []).filter((s: Show) => !ids.has(s.id))]
        })
        setPastNext(data.next ?? null)
      }
    } catch (err) {
      console.error('earlier past shows failed:', err)
      if (pastSearch.current === search) setMoreFailed(true)
    } finally {
      if (pastSearch.current === search) setMoreLoading(false)
    }
  }

  const trimmedQuery = query.trim()
  // setlist.fm is read newest first a load at a time, so a year or date chip
  // narrows what's been loaded; "Show earlier shows" reaches further back.
  const pastShown = past.filter(s => matchesDates(s.isoDate, typed.terms))
  // `pastNext` alone keeps the section up too: a first load can be all
  // announced dates with older shows still to come.
  const showPast = view === 'past' && typed.text.length >= PAST_MIN_QUERY && (pastLoading || pastFailed || pastShown.length > 0 || pastNext != null)
  // Nothing typed: the search card and the two other ways in. The dormant
  // Upcoming list browses without a search.
  const searching = trimmedQuery.length > 0 || view === 'upcoming'

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      <AppHeader>
        <Logo href="/feed" />
      </AppHeader>

      {/* The title sits under the header line, as the first thing on the page. */}
      <div className="px-5 pt-4">
        <Label>{view === 'past' ? 'Log a show' : 'Save a show'}</Label>
        <h1 className="font-display text-2xl font-bold tracking-tight leading-tight">
          {view === 'past' ? 'What did you see' : 'What are you seeing'}<span className="text-accent">?</span>
        </h1>
      </div>

      {/* Search is the main way in, so before anything is typed it's a card of
          its own with a big bar; photos and "add it yourself" sit under it as
          slim rows. Once there's a query it shrinks to the plain bar so the
          results stay near the top. The label stays the same element either
          way (the conditional pieces around it are null, not removed from the
          child list), so the keyboard stays up as the card changes shape. */}
      <div className="px-5 pt-3">
        <div data-tour="search" className={searching ? '' : 'rounded-card border-[1.8px] border-[#ffab6a] bg-cream shadow-[0_0_6px_rgba(255,150,70,.7),0_0_14px_rgba(255,120,40,.5),0_0_31px_rgba(255,100,30,.3)] p-[17px]'}>
          {!searching && <Label tone="accent" className="pb-3 !text-[12.5px]">The quickest way in</Label>}
          <label className={`flex items-center rounded-card border border-ink bg-paper focus-within:ring-2 focus-within:ring-accent/40 ${searching ? 'gap-3 px-3.5 py-2.5' : 'gap-3.5 px-4 py-5'}`}>
            <Search className={`${searching ? 'w-4 h-4 text-ink-muted' : 'w-[26px] h-[26px] text-accent'} flex-shrink-0`} strokeWidth={searching ? 1.75 : 2} />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              onFocus={() => setTourTouched(true)}
              placeholder={searching ? 'Artist, venue, city or date' : 'Search for your show'}
              aria-label="Search for a show by artist, venue, city or date"
              className={`flex-1 min-w-0 bg-transparent text-ink placeholder:text-ink-faint focus:outline-none ${searching ? 'text-base' : 'text-[21.6px]'}`}
            />
          </label>
          {!searching && (
            <p className="pt-3 text-[15.5px] leading-snug text-ink-muted">
              Artist, venue, city or date. Tap a result and you&apos;re logging.
            </p>
          )}
        </div>
      </div>

      {!searching && (
        <div className="px-5 pt-4">
          <div className="flex items-center gap-3 pb-3">
            <span className="h-px flex-1 bg-ink/15" />
            <span className="font-mono text-[11px] font-bold uppercase tracking-label text-ink-faint">or</span>
            <span className="h-px flex-1 bg-ink/15" />
          </div>

          {/* Side by side, each with a line saying when to use it. The titles
              stay on one line, so they're small and the padding is snug. */}
          <div className="grid grid-cols-2 gap-2.5">
            <Link href="/photos" className="flex flex-col rounded-card border border-ink bg-cream p-3">
              <span className="flex items-start justify-between">
                <ImagePlus className="w-5 h-5 text-accent" strokeWidth={2} />
                <ChevronRight className="w-4 h-4 text-ink-faint" strokeWidth={2} />
              </span>
              <span className="pt-2.5 whitespace-nowrap font-display text-[12px] font-bold leading-tight tracking-tight">Find gigs in your photos</span>
              <span className="pt-1.5 text-[12px] leading-snug text-ink-muted">We find the date and place so you don&apos;t have to.</span>
            </Link>

            {/* The catalogue stops at ticketed rooms, so this is the only route
                a house show or a local bill has into Gigl at all. */}
            <Link href="/add-show" className="flex flex-col rounded-card border border-ink bg-cream p-3">
              <span className="flex items-start justify-between">
                <Plus className="w-5 h-5 text-accent" strokeWidth={2} />
                <ChevronRight className="w-4 h-4 text-ink-faint" strokeWidth={2} />
              </span>
              <span className="pt-2.5 whitespace-nowrap font-display text-[12px] font-bold leading-tight tracking-tight">Add a show yourself</span>
              <span className="pt-1.5 text-[12px] leading-snug text-ink-muted">For smaller shows that don&apos;t show up in the search bar.</span>
            </Link>
          </div>
        </div>
      )}

      {/* Saving now always means a review text the morning after, for phone
          accounts; this line is how people know before they tap Save. */}
      {view === 'upcoming' && <TextReminderNote className="mx-5 mt-2.5" />}

      {saveFailed && <div className="px-5 pt-2.5"><ErrorNote>Couldn&apos;t update your saved shows. Try again.</ErrorNote></div>}

      {searching && (
        <>
          {/* Near me: shows within 50 miles. Only offered once there's a
              search to narrow, and off until tapped. */}
          <div className="px-5 pt-4">
            <button type="button" aria-pressed={near.status === 'on'} onClick={toggleNearMe}>
              <Chip active={near.status === 'on'} tone="place" compact>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3" strokeWidth={2.5} />
                  {near.status === 'locating' ? 'Locating…' : `Near me · ${radiusMiles} mi`}
                </span>
              </Chip>
            </button>
            {(near.status === 'denied' || near.status === 'failed') && (
              <p className="pt-1.5 text-[11px] leading-snug text-ink-faint">
                {near.status === 'denied'
                  ? 'Gigl can’t see your location. Allow it in your browser’s site settings, then tap Near me again.'
                  : 'Couldn’t get your location. Check that location services are on, then tap Near me again.'}
              </p>
            )}
          </div>

          <Label className="px-5 pt-3 pb-2">
            {trimmedQuery
              ? <>Results for &ldquo;{trimmedQuery}&rdquo;{area ? ` · ${area}` : ''}</>
              : 'Coming up'}
          </Label>

          <main className="px-5 space-y-3">
            {loading && <ShimmerRows count={4} />}

            {!loading && error && (
              <LoadFailed what="shows" onRetry={() => setRetryToken(t => t + 1)} />
            )}

            {/* Held back while setlist.fm is still looking or has found
                something, so "nothing matched" never sits above a list of
                matches. */}
            {!loading && !error && results.length === 0 && !showPast && (
              <EmptyState>
                {view === 'upcoming'
                  ? (trimmedQuery
                    ? <>Nothing coming up matched &ldquo;{trimmedQuery}&rdquo;.</>
                    : 'No upcoming shows to show right now.')
                  : <>Nothing from the past year matched &ldquo;{trimmedQuery}&rdquo;{area ? ` ${area}` : ''}. Try fewer words{area ? ', or turn Near me off' : ''}, or add the show yourself below.</>}
              </EmptyState>
            )}

            {!loading && !error && results.length > 0 && (
              view === 'upcoming'
                ? <UpcomingShowRows shows={results} savedIds={savedIds} onToggleSave={toggleSave} />
                : <PastShowRows shows={results} onLog={select} loggedIds={loggedIds} />
            )}

            {!loading && !error && view === 'upcoming' && upcomingNext != null && (
              <button
                type="button"
                onClick={loadMoreUpcoming}
                disabled={upcomingMoreLoading}
                className={`${btnSecondary} w-full py-2.5 text-[11px]`}
              >
                {upcomingMoreLoading ? 'Loading…' : 'Show more'}
              </button>
            )}

            {/* setlist.fm's terms ask for a credit wherever its data appears,
                with a link search engines can follow - so no rel="nofollow". */}
            {!loading && showPast && !(error && pastFailed) && (
              <section>
                <div className="flex items-baseline justify-between gap-3 pt-1 pb-2">
                  <Label>More shows</Label>
                  <a
                    href="https://www.setlist.fm"
                    target="_blank"
                    rel="noopener"
                    className="text-[10px] font-semibold uppercase tracking-label text-ink-faint underline underline-offset-[3px] hover:text-accent"
                  >
                    via setlist.fm
                  </a>
                </div>
                {pastLoading
                  ? <ShimmerRows count={2} />
                  : pastFailed
                  ? <LoadFailed what="older shows" onRetry={() => setRetryToken(t => t + 1)} />
                  : pastShown.length > 0
                  ? <PastShowRows shows={pastShown} onLog={select} loggedIds={loggedIds} />
                  : <p className="text-[12px] text-ink-muted">Nothing that matches in what&apos;s loaded yet.</p>}
                {!pastLoading && pastNext && (
                  <button
                    type="button"
                    onClick={loadEarlier}
                    disabled={moreLoading}
                    className={`${btnSecondary} w-full mt-3 py-2.5 text-[11px]`}
                  >
                    {moreLoading ? 'Loading…' : moreFailed ? 'Couldn’t load more. Try again' : 'Show earlier shows'}
                  </button>
                )}
              </section>
            )}

            {/* After the results, for the show the catalogue doesn't have. */}
            {view === 'past' && <Link href="/add-show" className="flex items-center gap-3 rounded-card border-1.5 border-dashed border-ink/30 px-3.5 py-3 hover:border-accent/50">
              <span className="w-9 h-9 flex-shrink-0 rounded-full bg-accent/10 border border-accent/40 text-accent flex items-center justify-center">
                <Plus className="w-4 h-4" strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-bold leading-tight">Can&apos;t find your show?</p>
                <p className="text-[10px] font-semibold uppercase tracking-label text-ink-faint">Add it yourself</p>
              </div>
            </Link>}
          </main>
        </>
      )}

      {signUpSheet}

      <BottomNav />

      {tour.active && !tourTouched && !searching && (
        <FirstRunGuide step="search" guide={tour.guide} anchors={['search']} tap="Tap the box" onSkipTour={tour.finish} />
      )}
    </div>
  )
}

'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ImagePlus, Plus, Search } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { localTodayIso } from '@/lib/dates'
import { useNearby } from '@/lib/useNearby'
import { useSearchCity } from '@/lib/useSearchCity'
import { useShowSaving } from '@/lib/useShowSaving'
import { useStartLogging } from '@/lib/useStartLogging'
import { PlaceFilter } from '@/components/PlaceFilter'
import { useAuth } from '@/components/AuthProvider'
import { AppHeader } from '@/components/AppHeader'
import BottomNav from '@/components/BottomNav'
import { PastShowRows, ShimmerRows, UpcomingShowRows, type ListedShow } from '@/components/ShowRows'
import { Chip, EmptyState, ErrorNote, Label, Segmented, btnSecondary, inputBox } from '@/components/ui'

type Show = ListedShow

const SEARCH_DEBOUNCE_MS = 350

// setlist.fm allows 1,440 requests a day, so its half of a search waits
// longer for typing to settle, and doesn't start until a name is plausible.
// See lib/setlistfm.ts.
const PAST_DEBOUNCE_MS = 700
const PAST_MIN_QUERY   = 3

// Whether this device last agreed to text reminders. The saved row keeps the
// actual record of consent; this only saves ticking the box every time.
const TEXT_OPT_IN_KEY = 'gigl.text-reminders.v1'

type View = 'past' | 'upcoming'

// "When was it?" on Been to: any time, or one year. The year chips reach back
// as far as setlist.fm's five years; the catalogue only keeps one, so an
// older year is answered by "More shows" alone.
type When = { kind: 'any' } | { kind: 'year'; year: string }
const YEAR_CHIPS = 4

function yearChoices(): string[] {
  const thisYear = new Date().getFullYear()
  return Array.from({ length: YEAR_CHIPS }, (_, i) => String(thisYear - i))
}

function inWhen(isoDate: string | null, when: When): boolean {
  if (when.kind === 'any') return true
  if (!isoDate) return false
  return isoDate.startsWith(when.year)
}

// Two decimal places is about 1km, which is a fraction of even the tightest
// radius on offer - so the filter behaves identically, but a precise home
// address never lands in a URL or a server log.
const COORD_PRECISION = 2

// Shows listed under "Elsewhere" before its "Show all".
const ELSEWHERE_FIRST = 6

// Picking the show you went to - the first step of logging one, and the only
// thing the dock's Log button opens.
//
// This used to serve two dock tabs: Search, headed "Find a show", and Log
// with ?mode=log, headed "What did you see?". Same screen, same results,
// different sentence. Once search started returning only shows that have
// already happened there was no second idea left to express, so the Search
// tab and the mode flag both went.
export default function SelectShowPage() {
  const { user } = useAuth()
  const select = useStartLogging()

  const [query, setQuery] = useState('')
  const [view, setView]   = useState<View>('past')
  const nearby = useNearby()

  const [when, setWhen] = useState<When>({ kind: 'any' })
  const whenKey = when.kind === 'any' ? 'any' : `y${when.year}`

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
  const [textOptIn, setTextOptIn] = useState(false)
  const { savedIds, saveFailed, toggleSave, signUpSheet } = useShowSaving(textOptIn)

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('view') === 'upcoming') setView('upcoming')
    try { setTextOptIn(localStorage.getItem(TEXT_OPT_IN_KEY) === '1') } catch { /* blocked storage: stays unticked */ }
  }, [])

  function changeView(next: View) {
    if (next === view) return
    // Clear now, so a past row is never on screen wearing an Upcoming button.
    setResults([])
    setLoading(true)
    setView(next)
  }

  function changeTextOptIn(next: boolean) {
    setTextOptIn(next)
    try { localStorage.setItem(TEXT_OPT_IN_KEY, next ? '1' : '0') } catch { /* this session still has it */ }
  }

  // A typed city is the way to search by place without sharing a location.
  // It goes down the same lat/lng/radius path as Near me, and wins while set.
  const searchCity = useSearchCity()
  const centre = searchCity.city ?? (nearby.active ? nearby.coords : null)
  const area = centre
    ? `within ${nearby.radiusMiles} mi${searchCity.city ? ` of ${searchCity.city.city}` : ''}`
    : null

  // Primitives, so the search effect below re-runs when the location
  // actually changes rather than on every render that makes a new object.
  const nearbyLat = centre ? centre.lat.toFixed(COORD_PRECISION) : null
  const nearbyLng = centre ? centre.lng.toFixed(COORD_PRECISION) : null
  const nearbyRadius = nearby.radiusMiles

  const [results, setResults] = useState<Show[]>([])
  // A typed search's matches outside Near me or the typed city, from the
  // catalogue (`elsewhere`) and setlist.fm (`pastElsewhere`), listed apart.
  const [elsewhere, setElsewhere] = useState<Show[]>([])
  // setlist.fm's can run to a hundred tour dates, so a few show at first.
  const [allElsewhere, setAllElsewhere] = useState(false)
  useEffect(() => { setAllElsewhere(false) }, [query, view])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(false)
  const [retryToken, setRetryToken] = useState(0)

  // Where the next page of the Upcoming list starts, and which search the list
  // on screen belongs to, so a page that lands after the search has changed is
  // dropped rather than appended.
  const [upcomingNext, setUpcomingNext]       = useState<number | null>(null)
  const [upcomingMoreLoading, setUpcomingMoreLoading] = useState(false)
  const upcomingSearch = useRef('')

  // Debounced so typing doesn't fire a request per keystroke — a cleared or
  // empty query still fetches (the trending/browse list), but fires
  // immediately rather than waiting out the debounce, so first paint and
  // "backspaced to empty" don't sit on an artificial delay.
  useEffect(() => {
    // Hold the first request until the remembered Near me choice is back,
    // so a returning local user doesn't see a nationwide list flash past.
    if (!nearby.ready) return

    const trimmed = query.trim()
    upcomingSearch.current = `${view}|${trimmed}|${nearbyLat}|${nearbyLng}|${nearbyRadius}|${retryToken}`
    setUpcomingNext(null)
    setUpcomingMoreLoading(false)
    const controller = new AbortController()
    const timeoutId = setTimeout(async () => {
      setLoading(true)
      setError(false)
      try {
        const params = new URLSearchParams({ q: trimmed })
        // The phone's date, so the evening's list ends tonight and not at UTC's tomorrow.
        params.set('today', localTodayIso())
        if (view === 'upcoming') params.set('when', 'upcoming')
        else if (when.kind === 'year') params.set('year', when.year)
        if (nearbyLat && nearbyLng) {
          params.set('lat', nearbyLat)
          params.set('lng', nearbyLng)
          params.set('radius', String(nearbyRadius))
        }
        const res = await fetch(`/api/shows/search?${params.toString()}`, { signal: controller.signal })
        if (!res.ok) throw new Error(`search failed: ${res.status}`)
        const data = await res.json()
        setResults(data.shows ?? [])
        setElsewhere(data.elsewhere ?? [])
        setUpcomingNext(data.next ?? null)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('show search failed:', err)
          setError(true)
          setResults([])
          setElsewhere([])
        }
      } finally {
        setLoading(false)
      }
    }, trimmed ? SEARCH_DEBOUNCE_MS : 0)

    return () => { clearTimeout(timeoutId); controller.abort() }
    // `when` is followed through whenKey, its primitive form.
  }, [query, view, retryToken, nearby.ready, nearbyLat, nearbyLng, nearbyRadius, whenKey])

  async function loadMoreUpcoming() {
    if (upcomingNext == null || upcomingMoreLoading) return
    const search = upcomingSearch.current
    setUpcomingMoreLoading(true)
    try {
      const params = new URLSearchParams({ q: query.trim(), when: 'upcoming', offset: String(upcomingNext) })
      if (nearbyLat && nearbyLng) {
        params.set('lat', nearbyLat)
        params.set('lng', nearbyLng)
        params.set('radius', String(nearbyRadius))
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
  const [pastElsewhere, setPastElsewhere] = useState<Show[]>([])
  const [pastLoading, setPastLoading] = useState(false)
  const [pastNext, setPastNext]       = useState<string | null>(null)
  const [moreLoading, setMoreLoading] = useState(false)

  // The search the list on screen belongs to, so an older load that lands
  // after the query has changed is dropped rather than appended.
  const pastSearch = useRef('')

  function pastUrl(q: string, cursor?: string) {
    const params = new URLSearchParams({ q })
    if (nearbyLat && nearbyLng) {
      params.set('lat', nearbyLat)
      params.set('lng', nearbyLng)
      params.set('radius', String(nearbyRadius))
    }
    if (when.kind === 'year') params.set('year', when.year)
    if (cursor) params.set('cursor', cursor)
    return `/api/shows/past?${params.toString()}`
  }

  useEffect(() => {
    const trimmed = query.trim()
    pastSearch.current = `${trimmed}|${nearbyLat}|${nearbyLng}|${nearbyRadius}|${whenKey}`
    setPast([])
    setPastElsewhere([])
    setPastNext(null)
    setMoreLoading(false)
    // setlist.fm only knows shows that already happened.
    if (view !== 'past' || !nearby.ready || trimmed.length < PAST_MIN_QUERY) { setPastLoading(false); return }

    setPastLoading(true)
    const controller = new AbortController()
    const timeoutId = setTimeout(async () => {
      try {
        const res = await fetch(pastUrl(trimmed), { signal: controller.signal })
        const data = res.ok ? await res.json() : { shows: [], next: null }
        setPast(data.shows ?? [])
        setPastElsewhere(data.elsewhere ?? [])
        setPastNext(data.next ?? null)
        setPastLoading(false)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('past show search failed:', err)
          setPastLoading(false)
        }
      }
    }, PAST_DEBOUNCE_MS)

    return () => { clearTimeout(timeoutId); controller.abort() }
    // `when` through whenKey: a year chip asks setlist.fm for that year.
  }, [query, view, nearby.ready, nearbyLat, nearbyLng, nearbyRadius, whenKey])

  async function loadEarlier() {
    if (!pastNext || moreLoading) return
    const search = pastSearch.current
    setMoreLoading(true)
    try {
      const res = await fetch(pastUrl(query.trim(), pastNext))
      const data = res.ok ? await res.json() : null
      if (pastSearch.current !== search) return
      if (data) {
        setPast(shown => {
          const ids = new Set(shown.map(s => s.id))
          return [...shown, ...(data.shows ?? []).filter((s: Show) => !ids.has(s.id))]
        })
        setPastElsewhere(shown => {
          const ids = new Set(shown.map(s => s.id))
          return [...shown, ...(data.elsewhere ?? []).filter((s: Show) => !ids.has(s.id))]
        })
        setPastNext(data.next ?? null)
      }
    } catch (err) {
      console.error('earlier past shows failed:', err)
    } finally {
      if (pastSearch.current === search) setMoreLoading(false)
    }
  }

  const trimmedQuery = query.trim()
  // setlist.fm is read newest first a load at a time, so a year or date chip
  // narrows what's been loaded; "Show earlier shows" reaches further back.
  const pastShown = past.filter(s => inWhen(s.isoDate, when))
  // `pastNext` alone keeps the section up too: a first load can be all
  // announced dates with older shows still to come.
  const showPast = view === 'past' && trimmedQuery.length >= PAST_MIN_QUERY && (pastLoading || pastShown.length > 0 || pastNext != null)

  // Matches outside the place filter, both sources together, newest first.
  // Near me is on by default, so without this a festival someone travelled
  // to can't be found from home without first finding the filter.
  const elsewhereShown = (() => {
    if (view !== 'past' || !centre || !trimmedQuery) return []
    const fromSetlistFm = trimmedQuery.length >= PAST_MIN_QUERY ? pastElsewhere : []
    const seen = new Set<string>()
    return [...elsewhere, ...fromSetlistFm]
      .filter(s => inWhen(s.isoDate, when) && !seen.has(s.id) && seen.add(s.id))
      .sort((a, b) => (b.isoDate ?? '').localeCompare(a.isoDate ?? ''))
  })()

  const whenLabel = when.kind === 'year' ? when.year : null

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      <AppHeader>
        <div className="min-w-0">
          <Label>{view === 'past' ? 'Log a show' : 'Save a show'}</Label>
          <h1 className="font-display text-2xl font-bold tracking-tight leading-tight">
            {view === 'past' ? 'What did you see' : 'What are you seeing'}<span className="text-accent">?</span>
          </h1>
        </div>
      </AppHeader>

      <div className="px-5 pt-3">
        <div className="pb-2.5">
          <Segmented
            options={[{ value: 'past', label: 'Been to' }, { value: 'upcoming', label: 'Upcoming' }]}
            value={view}
            onChange={changeView}
          />
        </div>

        {view === 'past' && <Link href="/photos" className="mb-2.5 flex items-center gap-3 rounded-card border-1.5 border-accent bg-accent/5 px-3.5 py-3">
          <span className="w-9 h-9 flex-shrink-0 rounded-full bg-accent/10 border border-accent/40 text-accent flex items-center justify-center">
            <ImagePlus className="w-4 h-4" strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[15px] font-bold leading-tight">Find shows in your photos</p>
            <p className="text-[10px] font-semibold uppercase tracking-label text-ink-faint">Matched by where and when</p>
          </div>
        </Link>}

        <label className={`${inputBox} shadow-riso flex items-center gap-2 px-3 py-2.5`}>
          <Search className="w-4 h-4 text-ink-muted flex-shrink-0" strokeWidth={1.75} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Artist or venue"
            className="flex-1 min-w-0 bg-transparent text-base text-ink placeholder:text-ink-faint focus:outline-none"
          />
        </label>

        <div className="pt-2.5">
          <PlaceFilter nearby={nearby} searchCity={searchCity} />
        </div>

        {/* "When was it?": past shows only. Any time, or one year. */}
        {view === 'past' && (
          <div className="pt-2.5">
            {/* One line: on a phone too narrow for every chip it scrolls
                sideways rather than wrapping. */}
            <div role="group" aria-label="When was it?" className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              <button type="button" className="flex-shrink-0" aria-pressed={when.kind === 'any'} onClick={() => setWhen({ kind: 'any' })}>
                <Chip active={when.kind === 'any'}>Any time</Chip>
              </button>
              {yearChoices().map(year => {
                const on = when.kind === 'year' && when.year === year
                return (
                  <button
                    key={year}
                    type="button"
                    className="flex-shrink-0"
                    aria-pressed={on}
                    onClick={() => setWhen(on ? { kind: 'any' } : { kind: 'year', year })}
                  >
                    <Chip active={on}>{year}</Chip>
                  </button>
                )
              })}
            </div>
          </div>
        )}

      </div>

      {/* Only offered to accounts with a phone number. Unticked by default,
          and nothing is texted until the reminders are switched on. */}
      {view === 'upcoming' && user?.phone && (
        <label className="mx-5 mt-2.5 flex items-start gap-2 text-[11px] leading-snug text-ink-muted">
          <input
            type="checkbox"
            checked={textOptIn}
            onChange={e => changeTextOptIn(e.target.checked)}
            className="mt-0.5 flex-shrink-0 accent-accent"
          />
          <span>Also text me to review shows I save, once text reminders start. Message and data rates may apply. Reply STOP to opt out.</span>
        </label>
      )}

      {saveFailed && <div className="px-5 pt-2.5"><ErrorNote>Couldn&apos;t update your saved shows. Try again.</ErrorNote></div>}

      <Label className="px-5 pt-4 pb-2">
        {trimmedQuery
          ? <>Results for &ldquo;{trimmedQuery}&rdquo;{whenLabel && view === 'past' ? ` · ${whenLabel}` : ''}{area ? ` · ${area}` : ''}</>
          : view === 'upcoming'
          ? (area ? `Coming up ${area}` : 'Coming up')
          : whenLabel
          ? `Shows from ${whenLabel}${area ? ` ${area}` : ''} · newest first`
          : area ? `This past week ${area}` : 'This past week'}
      </Label>

      <main className="px-5 space-y-3">
        {loading && <ShimmerRows count={4} />}

        {!loading && error && (
          <EmptyState>
            Couldn&apos;t load shows right now.
            <button
              type="button"
              onClick={() => setRetryToken(t => t + 1)}
              className="block mx-auto mt-2.5 text-xs font-bold uppercase tracking-label text-accent"
            >
              Try again
            </button>
          </EmptyState>
        )}

        {/* Held back while setlist.fm is still looking or has found
            something, so "nothing matched" never sits above a list of
            matches. */}
        {!loading && !error && results.length === 0 && !showPast && elsewhereShown.length === 0 && (
          <EmptyState>
            {view === 'upcoming'
              ? (trimmedQuery
                ? <>Nothing coming up matched &ldquo;{trimmedQuery}&rdquo;{area ? ` ${area}` : ''}.</>
                : `No upcoming shows ${area ?? 'to show right now'}.`)
              : whenLabel
              ? (trimmedQuery
                ? <>Nothing on Gigl matched &ldquo;{trimmedQuery}&rdquo; in {whenLabel}{area ? ` ${area}` : ''}. Type at least 3 letters to look further back, or try Any time.</>
                : <>Gigl&apos;s list of shows from {whenLabel} is empty{area ? ` ${area}` : ''}. Type an artist or venue to search older shows.</>)
              : trimmedQuery
              ? <>Nothing from the past year matched &ldquo;{trimmedQuery}&rdquo;{area ? ` ${area}` : ''}.</>
              : area
              ? `No shows in the past week ${area}. Try a wider radius.`
              : 'No shows from the past week to show right now.'}
          </EmptyState>
        )}

        {!loading && !error && results.length > 0 && (
          view === 'upcoming'
            ? <UpcomingShowRows shows={results} savedIds={savedIds} onToggleSave={toggleSave} />
            : <PastShowRows shows={results} onLog={select} loggedIds={loggedIds} withYear />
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
        {!loading && showPast && (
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
              : pastShown.length > 0
              ? <PastShowRows shows={pastShown} onLog={select} loggedIds={loggedIds} withYear />
              : <p className="text-[12px] text-ink-muted">Nothing from {whenLabel} in what&apos;s loaded yet.</p>}
            {!pastLoading && pastNext && (
              <button
                type="button"
                onClick={loadEarlier}
                disabled={moreLoading}
                className={`${btnSecondary} w-full mt-3 py-2.5 text-[11px]`}
              >
                {moreLoading ? 'Loading…' : 'Show earlier shows'}
              </button>
            )}
          </section>
        )}

        {!loading && !error && elsewhereShown.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between gap-3 pt-1 pb-2">
              <Label>Elsewhere{searchCity.city ? ` · not near ${searchCity.city.city}` : ' · not near you'}</Label>
              {elsewhereShown.some(s => s.id.startsWith('setlistfm-')) && (
                <a
                  href="https://www.setlist.fm"
                  target="_blank"
                  rel="noopener"
                  className="text-[10px] font-semibold uppercase tracking-label text-ink-faint underline underline-offset-[3px] hover:text-accent"
                >
                  with setlist.fm
                </a>
              )}
            </div>
            <PastShowRows shows={allElsewhere ? elsewhereShown : elsewhereShown.slice(0, ELSEWHERE_FIRST)} onLog={select} loggedIds={loggedIds} withYear />
            {!allElsewhere && elsewhereShown.length > ELSEWHERE_FIRST && (
              <button
                type="button"
                onClick={() => setAllElsewhere(true)}
                className={`${btnSecondary} w-full mt-3 py-2.5 text-[11px]`}
              >
                Show all {elsewhereShown.length}
              </button>
            )}
          </section>
        )}

        {/* The catalogue stops at ticketed rooms, so this is the only route
            a house show or a local bill has into Gigl at all. */}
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

      {signUpSheet}

      <BottomNav />
    </div>
  )
}

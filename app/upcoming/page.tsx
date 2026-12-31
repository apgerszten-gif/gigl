'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/components/AuthProvider'
import { AppHeader } from '@/components/AppHeader'
import BottomNav from '@/components/BottomNav'
import { placeName } from '@/components/CityPicker'
import { FEED_SEARCH_MIN, FeedSearchBar } from '@/components/FeedSearch'
import { LoadFailed } from '@/components/LoadFailed'
import { Logo } from '@/components/Logo'
import { UpcomingSearchResults } from '@/components/UpcomingSearch'
import { AppliedLine, PromptButton } from '@/components/PromptButton'
import { UpcomingFilters } from '@/components/UpcomingFilters'
import { ShimmerRows, UpcomingShowRows, type ListedShow } from '@/components/ShowRows'
import { SignUpSheet } from '@/components/SignUpSheet'
import { TextReminderNote } from '@/components/TextReminderNote'
import { EmptyState, ErrorNote, Label, Segmented, btnSecondary } from '@/components/ui'
import { SlidersHorizontal } from 'lucide-react'
import { chipLabels, type GenreId } from '@/lib/shows/genre'
import { localIso } from '@/lib/dates'
import { artistHref } from '@/lib/showLinks'
import { DEFAULT_RANGE, addDays, isDay, rangeDates, rangeLabel, rangeWords, readRange, shortDay, type UpcomingRange } from '@/lib/upcomingRange'
import { useFollowedNames } from '@/lib/useFollowedNames'
import { DEFAULT_RADIUS, useNearby } from '@/lib/useNearby'
import { useSearchCity } from '@/lib/useSearchCity'
import { useShowSaving } from '@/lib/useShowSaving'
import { useShowSharing } from '@/lib/useShowSharing'

// The Upcoming tab: what's on, where you are, soon. The interviews' other
// half of the job - Gigl only looked backwards, so finding the next show
// meant Bandsintown, Songkick, venue Instagrams and the group chat, and shows
// still got missed. This reads the same catalogue as the Log screen's
// Upcoming list (/api/shows/search?when=upcoming), narrowed by:
//
//   - one Filters button beside the search box (components/UpcomingFilters.tsx)
//     with three parts, all kept in this page's state:
//       when:  Tonight, This weekend, Next 7 days, Next 30 days, or one day
//              from a calendar (lib/upcomingRange.ts), worked out on this
//              device, so "tonight" is the phone's tonight
//       genre: any of those in lib/shows/genre.ts, read from shows.genre
//       place: 10, 50 or 100 miles of you (or of a typed city), or anywhere
//   - whose: Everything, or only the artists and venues you follow
//     (lib/followedNames.ts), which you follow from their pages
//
// Shows are grouped by day. Each row saves the show, shares it as an invite
// link that opens without the app, or opens the artist's page to follow them.
//
// The search box under the Everything / Following switch is the Feed's,
// narrowed to what's coming up (components/UpcomingSearch.tsx): artists,
// venues, and their upcoming shows anywhere. Its results stand in for the
// list while it holds a search. It's kept in the URL (?q=) like the Feed's,
// and so is "when" (?when=), so coming back from an artist page lands on the
// same results.

type Scope = 'all' | 'following'

// Two decimal places is about 1km: the filter behaves the same, but a precise
// home address never lands in a URL or a server log.
const COORD_PRECISION = 2

function dayLabel(iso: string, today: string, tomorrow: string): string {
  const date = shortDay(iso)
  if (iso === today) return `Tonight · ${date}`
  if (iso === tomorrow) return `Tomorrow · ${date}`
  return date
}

export default function UpcomingPage() {
  const { user } = useAuth()
  const nearby = useNearby()
  const searchCity = useSearchCity()
  const { savedIds, saveFailed, toggleSave, signUpSheet } = useShowSaving()
  const { share, shareSheet } = useShowSharing()
  const followed = useFollowedNames()

  const [scope, setScope] = useState<Scope>('all')
  const [range, setRange] = useState<UpcomingRange>(DEFAULT_RANGE)
  const [genres, setGenres] = useState<GenreId[]>([])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [askingSignUp, setAskingSignUp] = useState(false)

  // Read from the URL after mounting rather than with useSearchParams, which
  // would need a Suspense boundary around the whole page.
  const [searchQuery, setSearchQuery] = useState('')
  const [restored, setRestored] = useState(false)
  const searching = searchQuery.trim().length >= FEED_SEARCH_MIN

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    setSearchQuery(params.get('q') ?? '')
    setRange(readRange(params.get('when')))
    setRestored(true)
  }, [])

  function writeAddress() {
    if (!restored) return
    const params = new URLSearchParams(window.location.search)
    if (searchQuery.trim()) params.set('q', searchQuery)
    else params.delete('q')
    if (range !== DEFAULT_RANGE) params.set('when', range)
    else params.delete('when')
    const qs = params.toString()
    const address = qs ? `/upcoming?${qs}` : '/upcoming'
    if (address !== window.location.pathname + window.location.search) window.history.replaceState(null, '', address)
  }
  useEffect(writeAddress, [searchQuery, range, restored])

  const centre = searchCity.city ?? (nearby.active ? nearby.coords : null)
  const lat = centre ? centre.lat.toFixed(COORD_PRECISION) : null
  const lng = centre ? centre.lng.toFixed(COORD_PRECISION) : null
  const radius = nearby.radiusMiles

  // A primitive the effect below can depend on, so a re-render with the same
  // follows doesn't refetch.
  const followKey = followed.follows.map(f => `${f.kind}:${f.name}|${f.city}|${f.state}`).join('~')

  const [shows, setShows]             = useState<ListedShow[]>([])
  const [next, setNext]               = useState<number | null>(null)
  const [loading, setLoading]         = useState(true)
  const [error, setError]             = useState(false)
  const [moreLoading, setMoreLoading] = useState(false)
  const [moreFailed, setMoreFailed]   = useState(false)
  const [retryToken, setRetryToken]   = useState(0)
  // Which search the list on screen belongs to, so a "Show more" page that
  // lands after the filters changed is dropped rather than appended.
  const current = useRef('')

  function params(offset = 0): URLSearchParams {
    const { from, until } = rangeDates(range)
    const p = new URLSearchParams({ when: 'upcoming', from, until })
    if (lat && lng) {
      p.set('lat', lat)
      p.set('lng', lng)
      p.set('radius', String(radius))
    }
    if (genres.length) p.set('genre', genres.join(','))
    if (scope === 'following') {
      p.set('following', '1')
      for (const f of followed.follows) {
        if (f.kind === 'artist') p.append('artist', f.name)
        else p.append('venue', [f.name, f.city, f.state].join('|'))
      }
    }
    if (offset) p.set('offset', String(offset))
    return p
  }

  useEffect(() => {
    // Hold the first request until the remembered Near me choice is back, so
    // a local list doesn't flash up as a nationwide one first, and until the
    // address has said which dates.
    if (!nearby.ready || !restored) return
    if (scope === 'following' && !followed.loaded) return

    const key = `${scope}|${range}|${genres.join(',')}|${lat}|${lng}|${radius}|${followKey}|${retryToken}`
    current.current = key
    setNext(null)
    setMoreLoading(false)
    setMoreFailed(false)

    if (scope === 'following' && followed.follows.length === 0) {
      setShows([])
      setLoading(false)
      setError(false)
      return
    }

    const controller = new AbortController()
    setLoading(true)
    setError(false)
    fetch(`/api/shows/search?${params().toString()}`, { signal: controller.signal })
      .then(res => {
        if (!res.ok) throw new Error(`upcoming failed: ${res.status}`)
        return res.json()
      })
      .then(data => {
        if (current.current !== key) return
        setShows(data.shows ?? [])
        setNext(data.next ?? null)
        setLoading(false)
      })
      .catch(err => {
        if ((err as Error).name === 'AbortError') return
        console.error('upcoming shows failed:', err)
        setShows([])
        setError(true)
        setLoading(false)
      })
    return () => controller.abort()
    // params() reads exactly the values listed here.
  }, [scope, range, genres, lat, lng, radius, followKey, followed.loaded, nearby.ready, restored, retryToken])

  async function loadMore() {
    if (next == null || moreLoading) return
    const key = current.current
    setMoreLoading(true)
    setMoreFailed(false)
    try {
      const res = await fetch(`/api/shows/search?${params(next).toString()}`)
      const data = res.ok ? await res.json() : null
      if (current.current !== key) return
      if (!data) {
        setMoreFailed(true)
      } else {
        setShows(shown => {
          const ids = new Set(shown.map(s => s.id))
          return [...shown, ...(data.shows ?? []).filter((s: ListedShow) => !ids.has(s.id))]
        })
        setNext(data.next ?? null)
      }
    } catch (err) {
      console.error('more upcoming shows failed:', err)
      if (current.current === key) setMoreFailed(true)
    } finally {
      if (current.current === key) setMoreLoading(false)
    }
  }

  const followsFailed = scope === 'following' && followed.loadFailed && followed.follows.length === 0

  const days = useMemo(() => {
    const byDay = new Map<string, ListedShow[]>()
    for (const show of shows) {
      if (!show.isoDate) continue
      const list = byDay.get(show.isoDate) ?? []
      list.push(show)
      byDay.set(show.isoDate, list)
    }
    return Array.from(byDay.entries()).sort(([a], [b]) => a.localeCompare(b))
  }, [shows])

  const today = localIso(new Date())
  const tomorrow = localIso(addDays(new Date(), 1))
  const placeWords = searchCity.city ? `in ${placeName(searchCity.city)}` : centre ? 'near you' : ''
  const whenWords = rangeWords(range)
  const otherTime = isDay(range) ? 'another day' : 'a longer stretch'
  const genreWords = genres.length ? `for ${chipLabels(genres).join(', ')}` : ''

  // What the Filters button has applied, in a line under the search box. The
  // defaults (50 miles, the next 7 days, every genre) are what the page opens
  // with, so the button only counts what has been changed from them.
  const placeChanged = searchCity.city != null || nearby.status === 'off' || (nearby.active && radius !== DEFAULT_RADIUS)
  const filterCount = (range !== DEFAULT_RANGE ? 1 : 0) + (genres.length > 0 ? 1 : 0) + (placeChanged ? 1 : 0)
  const appliedLine = [
    centre ? `Within ${radius} mi${searchCity.city ? ` of ${placeName(searchCity.city)}` : ''}` : 'Anywhere',
    rangeLabel(range),
    genres.length ? chipLabels(genres).join(', ') : null,
  ].filter(Boolean).join(' · ')

  function clearFilters() {
    setRange(DEFAULT_RANGE)
    setGenres([])
    searchCity.clear()
    if (nearby.status === 'off') nearby.enable(DEFAULT_RADIUS)
    else nearby.setRadius(DEFAULT_RADIUS)
  }

  function changeScope(nextScope: Scope) {
    // As on the Feed, picking a view mid-search brings the list back, since
    // that's what the switch is for.
    setSearchQuery('')
    if (nextScope === scope) return
    if (nextScope === 'following' && !user) { setAskingSignUp(true); return }
    setShows([])
    setLoading(true)
    setScope(nextScope)
  }

  return (
    // Tapping Upcoming in the dock while already here empties the address but
    // not the filters, so it's put right before a tap leads anywhere else.
    <div className="min-h-full bg-paper text-ink pb-6" onClickCapture={writeAddress}>
      {/* The same header as Feed and Rankings: the dock already says this is
          Upcoming, and the line under the search box names the place. */}
      <AppHeader>
        <Logo href="/feed" />
      </AppHeader>

      <div className="px-5 pt-3 space-y-2.5">
        <Segmented
          options={[{ value: 'all', label: 'Everything' }, { value: 'following', label: 'Following' }]}
          value={scope}
          onChange={changeScope}
        />

        <div className="flex items-stretch gap-2">
          <div className="flex-1 min-w-0">
            <FeedSearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Artist, city or date"
              label="Search upcoming shows by artist, venue, city or date"
            />
          </div>
          {/* Search looks everywhere, so the filters sit out while it's on.
              The button stays put, dimmed, so the box doesn't move. */}
          <PromptButton
            label="Filters"
            icon={SlidersHorizontal}
            count={filterCount}
            disabled={searching}
            onClick={() => setFiltersOpen(true)}
          />
        </div>

        {!searching && (
          <AppliedLine clearLabel={filterCount > 0 ? 'Clear' : undefined} onClear={clearFilters}>
            {appliedLine}
          </AppliedLine>
        )}
      </div>

      {saveFailed && <div className="px-5 pt-2.5"><ErrorNote>Couldn&apos;t update your saved shows. Try again.</ErrorNote></div>}

      {searching ? (
        <UpcomingSearchResults
          query={searchQuery}
          centre={lat && lng ? { lat, lng } : null}
          radius={radius}
          placeLabel={searchCity.city ? placeName(searchCity.city) : 'you'}
          savedIds={savedIds}
          onToggleSave={toggleSave}
          onShare={share}
        />
      ) : <main className="px-5 pt-4 space-y-5">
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

        {!loading && followsFailed && <LoadFailed what="who you follow" onRetry={followed.reload} />}

        {!loading && !error && !followsFailed && scope === 'following' && followed.follows.length === 0 && (
          <EmptyState>
            You&apos;re not following any artists or venues yet. Search for one above, open their page and tap Follow: their shows will collect here.
          </EmptyState>
        )}

        {!loading && !error && days.length === 0 && !(scope === 'following' && followed.follows.length === 0) && (
          <EmptyState>
            {scope === 'following'
              ? `${['Nobody you follow is playing', placeWords, whenWords, genreWords].filter(Boolean).join(' ')}.`
              : `${['Nothing listed', placeWords, whenWords, genreWords].filter(Boolean).join(' ')}. ${centre ? `Try a wider radius or ${otherTime}.` : `Try ${otherTime}.`}`}
          </EmptyState>
        )}

        {!loading && !error && days.map(([iso, dayShows]) => (
          <section key={iso}>
            <Label tone={iso === today ? 'accent' : 'ink'} className="mb-2">{dayLabel(iso, today, tomorrow)}</Label>
            <UpcomingShowRows
              shows={dayShows}
              savedIds={savedIds}
              onToggleSave={toggleSave}
              onShare={share}
              hrefOf={show => artistHref(show.artist)}
            />
          </section>
        ))}

        {!loading && !error && scope === 'all' && next != null && (
          <button
            type="button"
            onClick={loadMore}
            disabled={moreLoading}
            className={`${btnSecondary} w-full py-2.5 text-[11px]`}
          >
            {moreLoading ? 'Loading…' : moreFailed ? 'Couldn’t load more. Try again' : 'Show more'}
          </button>
        )}

        {/* Saving from this list records the same text consent as everywhere
            else, so say so here too. */}
        {!loading && !error && days.length > 0 && <TextReminderNote />}
      </main>}

      {filtersOpen && (
        <UpcomingFilters
          range={range}
          onRange={setRange}
          genres={genres}
          onGenres={setGenres}
          nearby={nearby}
          searchCity={searchCity}
          count={shows.length}
          hasMore={next != null}
          loading={loading || error || followsFailed}
          onClear={clearFilters}
          onClose={() => setFiltersOpen(false)}
        />
      )}

      {askingSignUp && (
        <SignUpSheet
          title="Follow artists and venues"
          blurb="Make an account to follow artists and venues. Their shows near you collect here."
          onClose={() => setAskingSignUp(false)}
          onSignedIn={() => {
            setAskingSignUp(false)
            setScope('following')
          }}
        />
      )}
      {signUpSheet}
      {shareSheet}
      {followed.signUpSheet}

      <BottomNav />
    </div>
  )
}

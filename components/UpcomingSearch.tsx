'use client'

import { useEffect, useRef, useState } from 'react'
import { FEED_SEARCH_MIN, NameMatchSections, type ArtistMatch, type VenueMatch } from '@/components/FeedSearch'
import { ShimmerRows, UpcomingShowRows, type ListedShow } from '@/components/ShowRows'
import { EmptyState, Label, btnSecondary } from '@/components/ui'
import { TextReminderNote } from '@/components/TextReminderNote'
import { placeName } from '@/components/CityPicker'
import { localTodayIso } from '@/lib/dates'
import { artistHref } from '@/lib/showLinks'

// The Upcoming tab's search, laid out like the Feed's (components/FeedSearch.tsx):
// Artists and Venues first, each opening its page of shows (where Follow is),
// then every upcoming show whose artist or venue matches, soonest first, a
// page at a time. Like the Feed's, it looks everywhere: the place and date
// filters step aside while it's on, because a search is "when are they next
// playing", wherever that is.
//
// With a place to go by (location shared, or a city picked), the shows within
// the radius come first whatever their date, then the artist and venue
// matches, then every other show: "is he playing near me" comes before "when
// is he next playing anywhere".
//
// A town with no shows of its own ("santa monica dec 31") answers with what's
// on around it, which the route works out and names in `around`.

const SEARCH_DEBOUNCE_MS = 300

// Shows near you listed before "Show all".
const NEAR_FIRST = 3

interface Results {
  artists: ArtistMatch[]
  venues:  VenueMatch[]
  near:    ListedShow[]
  // The town `near` is around, when the search named one.
  around:  string | null
  // How to load more of `near`, and where from.
  nearFrom: { query: string; centre: SearchCentre; next: number } | null
  shows:   ListedShow[]
  next:    number | null
}

function showsUrl(query: string, radius: number, { offset = 0, near, home }: { offset?: number; near?: SearchCentre; home?: SearchCentre | null } = {}): string {
  // From the phone's own today: the server's is UTC, which on a US evening is
  // already tomorrow and would leave out tonight's shows.
  const params = new URLSearchParams({ when: 'upcoming', q: query, from: localTodayIso(), radius: String(radius) })
  if (near) {
    params.set('lat', near.lat)
    params.set('lng', near.lng)
  }
  if (home) params.set('home', `${home.lat},${home.lng}`)
  if (offset) params.set('offset', String(offset))
  return `/api/shows/search?${params.toString()}`
}

// The point and radius the near-you group is worked out from. Coordinates are
// rounded strings (about a kilometre), as on the page's own list.
export interface SearchCentre { lat: string; lng: string }

export function UpcomingSearchResults({ query, centre, radius, placeLabel, savedIds, onToggleSave, onShare }: {
  query:        string
  centre:       SearchCentre | null
  radius:       number
  // "you" for a shared location, or the picked city's name.
  placeLabel:   string
  savedIds:     Set<string>
  onToggleSave: (show: ListedShow) => void
  onShare:      (show: ListedShow) => void
}) {
  const trimmed = query.trim()
  const [results, setResults] = useState<Results | null>(null)
  // Which query `results` answers. A newer one keeps the older results on
  // screen until it lands, rather than flashing back to shimmer each key.
  const [answered, setAnswered]       = useState<string | null>(null)
  const [failed, setFailed]           = useState(false)
  const [moreLoading, setMoreLoading] = useState(false)
  const [allNear, setAllNear]         = useState(false)
  const [nearLoading, setNearLoading] = useState(false)
  const latest = useRef(trimmed)
  const centreKey = centre ? `${centre.lat}|${centre.lng}` : ''

  useEffect(() => {
    latest.current = trimmed
    setMoreLoading(false)
    setNearLoading(false)
    setAllNear(false)
    if (trimmed.length < FEED_SEARCH_MIN) return

    const controller = new AbortController()
    const timeoutId = setTimeout(async () => {
      try {
        // The near-you request is a bonus: if it fails the search still
        // answers, just without that group.
        const nearRequest = centre
          ? fetch(showsUrl(trimmed, radius, { near: centre }), { signal: controller.signal })
              .then(res => (res.ok ? res.json() : null))
              .catch(err => { if ((err as Error).name === 'AbortError') throw err; return null })
          : Promise.resolve(null)
        const [namesRes, showsRes, nearData] = await Promise.all([
          fetch(`/api/search?${new URLSearchParams({ q: trimmed, only: 'names' }).toString()}`, { signal: controller.signal }),
          fetch(showsUrl(trimmed, radius, { home: centre }), { signal: controller.signal }),
          nearRequest,
        ])
        if (!namesRes.ok || !showsRes.ok) throw new Error(`search failed: ${namesRes.status} / ${showsRes.status}`)
        const [names, shows] = await Promise.all([namesRes.json(), showsRes.json()])
        if (latest.current !== trimmed) return
        const around = shows.around ? placeName(shows.around) : null
        const near: ListedShow[] = (around ? shows.shows : nearData?.shows) ?? []
        const nearIds = new Set(near.map(s => s.id))
        setResults({
          artists: names.artists ?? [],
          venues:  names.venues ?? [],
          near,
          around,
          nearFrom: around
            ? shows.around.next == null ? null : { query: shows.around.dates, centre: { lat: String(shows.around.lat), lng: String(shows.around.lng) }, next: shows.around.next }
            : centre && nearData?.next != null ? { query: trimmed, centre, next: nearData.next } : null,
          shows:   (shows.shows ?? []).filter((s: ListedShow) => !nearIds.has(s.id)),
          next:    shows.next ?? null,
        })
        setAnswered(trimmed)
        setFailed(false)
      } catch (err) {
        if ((err as Error).name === 'AbortError' || latest.current !== trimmed) return
        console.error('upcoming search failed:', err)
        setFailed(true)
        setAnswered(trimmed)
      }
    }, SEARCH_DEBOUNCE_MS)

    return () => { clearTimeout(timeoutId); controller.abort() }
  }, [trimmed, centreKey, radius])

  async function loadMore() {
    if (!results || results.next == null || moreLoading) return
    const forQuery = trimmed
    setMoreLoading(true)
    try {
      const res = await fetch(showsUrl(forQuery, radius, { offset: results.next }))
      const data = res.ok ? await res.json() : null
      if (latest.current !== forQuery || !data) return
      setResults(shown => {
        if (!shown) return shown
        const ids = new Set([...shown.shows, ...shown.near].map(s => s.id))
        return { ...shown, shows: [...shown.shows, ...(data.shows ?? []).filter((s: ListedShow) => !ids.has(s.id))], next: data.next ?? null }
      })
    } catch (err) {
      console.error('more upcoming search results failed:', err)
    } finally {
      if (latest.current === forQuery) setMoreLoading(false)
    }
  }

  async function loadMoreNear() {
    const from = results?.nearFrom
    if (!from || nearLoading) return
    const forQuery = trimmed
    setNearLoading(true)
    try {
      const res = await fetch(showsUrl(from.query, radius, { offset: from.next, near: from.centre }))
      const data = res.ok ? await res.json() : null
      if (latest.current !== forQuery || !data) return
      setResults(shown => {
        // A new place or radius has since answered: this page isn't its.
        if (!shown || shown.nearFrom !== from) return shown
        const ids = new Set(shown.near.map(s => s.id))
        const added: ListedShow[] = (data.shows ?? []).filter((s: ListedShow) => !ids.has(s.id))
        const addedIds = new Set(added.map(s => s.id))
        return {
          ...shown,
          near:     [...shown.near, ...added],
          shows:    shown.shows.filter(s => !addedIds.has(s.id)),
          nearFrom: data.next == null ? null : { ...from, next: data.next },
        }
      })
    } catch (err) {
      console.error('more shows nearby failed:', err)
    } finally {
      if (latest.current === forQuery) setNearLoading(false)
    }
  }

  const settled = answered === trimmed
  const empty = results != null && results.artists.length === 0 && results.venues.length === 0 && results.near.length === 0 && results.shows.length === 0

  return (
    <main className="px-5 pt-4 space-y-5">
      {failed && settled ? (
        <EmptyState>Couldn&apos;t search right now. Try again in a moment.</EmptyState>
      ) : results == null ? (
        <ShimmerRows count={4} />
      ) : empty && settled ? (
        <EmptyState>Nothing coming up on Gigl matches &ldquo;{trimmed}&rdquo;.</EmptyState>
      ) : (
        <div className={`space-y-5 transition-opacity ${settled ? '' : 'opacity-60'}`}>
          {results.near.length > 0 && (
            <section>
              <Label className="mb-2">Near {results.around ?? placeLabel} · {radius} mi</Label>
              <UpcomingShowRows
                shows={allNear ? results.near : results.near.slice(0, NEAR_FIRST)}
                savedIds={savedIds}
                onToggleSave={onToggleSave}
                onShare={onShare}
                hrefOf={show => artistHref(show.artist)}
              />
              {allNear && settled && results.nearFrom && (
                <button
                  type="button"
                  onClick={loadMoreNear}
                  disabled={nearLoading}
                  className={`${btnSecondary} w-full py-2.5 text-[11px] mt-3`}
                >
                  {nearLoading ? 'Loading…' : `Show more near ${results.around ?? placeLabel}`}
                </button>
              )}
              {results.near.length > NEAR_FIRST && (
                <button
                  type="button"
                  onClick={() => setAllNear(all => !all)}
                  className={`${btnSecondary} w-full py-2.5 text-[11px] mt-3`}
                >
                  {allNear ? 'Show fewer' : `${results.nearFrom ? 'Show' : 'Show all'} ${results.near.length}${results.nearFrom ? '+' : ''} near ${results.around ?? placeLabel}`}
                </button>
              )}
            </section>
          )}

          <NameMatchSections artists={results.artists} venues={results.venues} />

          {results.shows.length > 0 && (
            <section>
              <Label className="mb-2">{results.near.length > 0 ? 'All other shows' : 'Coming up'}</Label>
              <UpcomingShowRows
                shows={results.shows}
                savedIds={savedIds}
                onToggleSave={onToggleSave}
                onShare={onShare}
                hrefOf={show => artistHref(show.artist)}
              />
            </section>
          )}

          {settled && results.next != null && (
            <button
              type="button"
              onClick={loadMore}
              disabled={moreLoading}
              className={`${btnSecondary} w-full py-2.5 text-[11px]`}
            >
              {moreLoading ? 'Loading…' : 'Show more'}
            </button>
          )}

          {(results.near.length > 0 || results.shows.length > 0) && <TextReminderNote />}
        </div>
      )}
    </main>
  )
}

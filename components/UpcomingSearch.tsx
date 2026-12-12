'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FEED_SEARCH_MIN, NameMatchSections, type ArtistMatch, type VenueMatch } from '@/components/FeedSearch'
import { ShimmerRows, UpcomingShowRows, type ListedShow } from '@/components/ShowRows'
import { EmptyState, btnSecondary } from '@/components/ui'
import { NearGroups } from '@/components/NearGroups'
import { artistHref } from '@/lib/showLinks'
import { useWhereIAm } from '@/lib/useWhereIAm'

// The Upcoming tab's search, laid out like the Feed's (components/FeedSearch.tsx):
// Artists and Venues first, each opening its page of shows (where Follow is),
// then every upcoming show whose artist or venue matches, soonest first, a
// page at a time. Like the Feed's, it looks everywhere: the place and date
// filters step aside while it's on, because a search is "when are they next
// playing", wherever that is. Where location has already been shared (never
// asked for here), the shows near you lead the list, then the rest, soonest
// first.

const SEARCH_DEBOUNCE_MS = 300

interface Results {
  artists: ArtistMatch[]
  venues:  VenueMatch[]
  shows:   ListedShow[]
  // The shows inside the radius, each with its distance. They also appear in
  // `shows` (the paged everywhere list); the display lists them once, first.
  near:    ListedShow[]
  next:    number | null
}

function showsUrl(query: string, offset = 0, near?: { lat: number; lng: number; radiusMiles: number }): string {
  const params = new URLSearchParams({ when: 'upcoming', q: query })
  if (offset) params.set('offset', String(offset))
  if (near) {
    params.set('lat', String(near.lat))
    params.set('lng', String(near.lng))
    params.set('radius', String(near.radiusMiles))
  }
  return `/api/shows/search?${params.toString()}`
}

export function UpcomingSearchResults({ query, savedIds, onToggleSave, onShare }: {
  query:        string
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
  const latest = useRef(trimmed)
  const where = useWhereIAm()

  useEffect(() => {
    latest.current = trimmed
    setMoreLoading(false)
    if (trimmed.length < FEED_SEARCH_MIN || !where.ready) return

    const controller = new AbortController()
    const timeoutId = setTimeout(async () => {
      try {
        const nearRequest = where.lat != null && where.lng != null
          ? { lat: where.lat, lng: where.lng, radiusMiles: where.radiusMiles }
          : null
        const [namesRes, showsRes, nearRes] = await Promise.all([
          fetch(`/api/search?${new URLSearchParams({ q: trimmed, only: 'names' }).toString()}`, { signal: controller.signal }),
          fetch(showsUrl(trimmed), { signal: controller.signal }),
          nearRequest ? fetch(showsUrl(trimmed, 0, nearRequest), { signal: controller.signal }) : Promise.resolve(null),
        ])
        if (!namesRes.ok || !showsRes.ok) throw new Error(`search failed: ${namesRes.status} / ${showsRes.status}`)
        const [names, shows, nearShows] = await Promise.all([
          namesRes.json(),
          showsRes.json(),
          // The near read is a bonus: if it fails the list is just in date order.
          nearRes?.ok ? nearRes.json() : Promise.resolve(null),
        ])
        if (latest.current !== trimmed) return
        setResults({
          artists: names.artists ?? [],
          venues:  names.venues ?? [],
          shows:   shows.shows ?? [],
          near:    nearShows?.shows ?? [],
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
  }, [trimmed, where.ready, where.lat, where.lng, where.radiusMiles])

  async function loadMore() {
    if (!results || results.next == null || moreLoading) return
    const forQuery = trimmed
    setMoreLoading(true)
    try {
      const res = await fetch(showsUrl(forQuery, results.next))
      const data = res.ok ? await res.json() : null
      if (latest.current !== forQuery || !data) return
      setResults(shown => {
        if (!shown) return shown
        const ids = new Set(shown.shows.map(s => s.id))
        return { ...shown, shows: [...shown.shows, ...(data.shows ?? []).filter((s: ListedShow) => !ids.has(s.id))], next: data.next ?? null }
      })
    } catch (err) {
      console.error('more upcoming search results failed:', err)
    } finally {
      if (latest.current === forQuery) setMoreLoading(false)
    }
  }

  // Near ones first, then the rest of the paged list without them. Each
  // near row's `distanceMiles` is what NearGroups splits on.
  const ordered = useMemo(() => {
    if (!results) return []
    const nearIds = new Set(results.near.map(s => s.id))
    return [...results.near, ...results.shows.filter(s => !nearIds.has(s.id))]
  }, [results])

  const settled = answered === trimmed
  const empty = results != null && results.artists.length === 0 && results.venues.length === 0 && ordered.length === 0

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
          <NameMatchSections artists={results.artists} venues={results.venues} />

          {ordered.length > 0 && (
            <NearGroups
              shows={ordered}
              label="Coming up"
              nearLabel={where.nearLabel}
              render={list => (
                <UpcomingShowRows
                  shows={list}
                  savedIds={savedIds}
                  onToggleSave={onToggleSave}
                  onShare={onShare}
                  hrefOf={show => artistHref(show.artist)}
                />
              )}
            />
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
        </div>
      )}
    </main>
  )
}

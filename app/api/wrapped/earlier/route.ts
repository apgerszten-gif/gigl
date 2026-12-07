import { NextRequest, NextResponse } from 'next/server'
import { nameKey } from '@/lib/nameKey'
import { searchPastShows } from '@/lib/setlistfm'
import { showsForArtists } from '@/lib/shows/repository'
import { windowEndIso } from '@/lib/dates'
import type { WrappedShow } from '@/lib/wrapped/types'

// POST /api/wrapped/earlier - the part of this year the catalogue never
// captured, for the artists on someone's Wrapped.
//
//   { artists: [{ name, imageUrl }], lat?, lng? } -> { shows }
//
// The catalogue only holds shows it saw while they were still upcoming, so a
// Wrapped result list stopped where capture began (September) even though a
// Wrapped covers the whole year. This asks setlist.fm (live, never stored:
// see lib/setlistfm.ts) for each artist's shows from 1 January, and leaves
// out anything the catalogue already has. /api/wrapped/match answers first
// and the flow asks for this afterwards, so the lists never wait on it.

// supabase-js reads go in the Data Cache without this - see the search route.
export const fetchCache = 'default-no-store'
export const dynamic = 'force-dynamic'

// setlist.fm allows 2 requests a second and 1,440 a day, shared by the whole
// app, and every request waits for its slot. So only a person's top artists
// are asked about, a few loads each (two pages of 20 shows a load), and an
// address only so often.
const MAX_ARTISTS = 8
const MAX_LOADS = 3
const ARTISTS_PER_WINDOW = 24
const WINDOW_MS = 10 * 60 * 1000
const recent = new Map<string, number[]>()

// Shows far from the person still need a distance, for the flow's Near me
// filter; this radius just means "measure everything".
const EVERYWHERE_MILES = 30_000

function allowed(address: string, wanted: number): boolean {
  const now = Date.now()
  const times = (recent.get(address) ?? []).filter(t => now - t < WINDOW_MS)
  if (times.length + wanted > ARTISTS_PER_WINDOW) { recent.set(address, times); return false }
  recent.set(address, [...times, ...Array.from({ length: wanted }, () => now)])
  return true
}

interface AskedArtist { name: string; imageUrl: string | null }

function isAsked(value: unknown): value is AskedArtist {
  const a = value as AskedArtist
  return !!a && typeof a.name === 'string' && a.name.trim().length > 0
}

// The two sources spell acts alike enough on the same night: letters and
// digits only, a leading "the" dropped.
const act = (name: string) => nameKey(name).replace(/^the /, '').replace(/[^a-z0-9]/g, '')

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { artists?: unknown; lat?: unknown; lng?: unknown } | null
  const artists = Array.isArray(body?.artists) ? body!.artists.filter(isAsked).slice(0, MAX_ARTISTS) : []
  if (artists.length === 0) return NextResponse.json({ shows: [] })

  const lat = typeof body?.lat === 'number' && Math.abs(body.lat) <= 90 ? body.lat : null
  const lng = typeof body?.lng === 'number' && Math.abs(body.lng) <= 180 ? body.lng : null
  const nearby = lat != null && lng != null ? { centre: { lat, lng }, radiusMiles: EVERYWHERE_MILES } : null

  const address = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!allowed(address, artists.length)) return NextResponse.json({ shows: [] })

  const today = windowEndIso()
  const yearStart = `${today.slice(0, 4)}-01-01`

  try {
    const stored = await showsForArtists(artists.map(a => a.name))
    const shows: WrappedShow[] = []

    for (const artist of artists) {
      // Dates the catalogue already has this act on.
      const have = new Set(
        (stored.get(artist.name) ?? []).filter(s => s.isoDate).map(s => `${s.isoDate}|${act(s.artist)}`),
      )
      let cursor: string | null = 'a:1'
      for (let load = 0; load < MAX_LOADS && cursor; load++) {
        const page = await searchPastShows(artist.name, { cursor, nearby })
        for (const s of page.shows) {
          if (!s.isoDate || s.isoDate < yearStart || s.isoDate > today) continue
          // Only this artist: setlist.fm's artist search can bring a namesake.
          if (act(s.artist) !== act(artist.name)) continue
          if (have.has(`${s.isoDate}|${act(s.artist)}`)) continue
          shows.push({
            id: s.id,
            artist: s.artist,
            venue: s.venue,
            city: s.city,
            state: s.state,
            isoDate: s.isoDate,
            imageUrl: artist.imageUrl,
            distanceMiles: s.distanceMiles,
            wrappedArtist: artist.name,
          })
        }
        // Newest first: once a page reaches back past January, stop.
        const oldest = page.shows.length > 0 ? page.shows[page.shows.length - 1].isoDate : null
        if (oldest && oldest < yearStart) break
        cursor = page.next
      }
    }
    return NextResponse.json({ shows })
  } catch (err) {
    // These only ever add to the catalogue's results.
    console.error('[wrapped/earlier] failed:', err)
    return NextResponse.json({ shows: [] })
  }
}

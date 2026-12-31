import { NextRequest, NextResponse } from 'next/server'
import { followedUpcoming, searchStoredShows, upcomingShows, type FollowedVenue } from '@/lib/shows/repository'
import { readNearby, readRadius } from '@/lib/shows/nearby'
import { readGenres } from '@/lib/shows/genre'
import { splitDates } from '@/lib/shows/searchTerms'
import { asOpener, searchedAct } from '@/lib/openers'
import { namedTown } from '@/lib/shows/towns'
import { artistPhotos } from '@/lib/shows/artistImageSync'
import { retainStartIso, windowEndIso } from '@/lib/dates'
import type { Coords, NamedPlace } from '@/lib/geo'
import type { Show } from '@/lib/ticketmaster'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

// The Log screen's "When was it?" chips: `year=2025` or `date=2025-10-11`,
// kept inside what the catalogue holds (a year back, up to today). Null when
// neither was sent; an empty range when the whole year is out of reach, which
// answers empty and leaves the older shows to setlist.fm.
function readPastRange(params: URLSearchParams): { from: string; to: string } | null {
  const year = params.get('year')
  const date = params.get('date')
  let from: string, to: string
  if (date && ISO_DATE.test(date)) { from = date; to = date }
  else if (year && /^\d{4}$/.test(year)) { from = `${year}-01-01`; to = `${year}-12-31` }
  else return null
  const floor = retainStartIso()
  const ceiling = windowEndIso()
  return { from: from < floor ? floor : from, to: to > ceiling ? ceiling : to }
}

// The Upcoming tab's date chips: `from` and `until`, inclusive. `from` may be
// a day behind the server's UTC today, because "Tonight" is worked out on the
// phone, and a US evening is already tomorrow in UTC.
function readUpcomingRange(params: URLSearchParams): { from?: string; until?: string } {
  const from = params.get('from')
  const until = params.get('until')
  return {
    from:  from && ISO_DATE.test(from) ? from : undefined,
    until: until && ISO_DATE.test(until) ? until : undefined,
  }
}

// Shows by the artists and venues someone follows, for the Upcoming tab's
// Following view: `artist=Lane 8`, and `venue=Knockdown Center|Maspeth|NY`
// (name, city, state), each repeatable. Capped so a long list can't fan out
// into hundreds of reads.
const MAX_FOLLOWED = 40

function readFollowed(params: URLSearchParams): { artists: string[]; venues: FollowedVenue[] } {
  const artists = params.getAll('artist').map(a => a.trim()).filter(Boolean).slice(0, MAX_FOLLOWED)
  const venues = params.getAll('venue').slice(0, MAX_FOLLOWED).flatMap(raw => {
    const [name = '', city = '', state = ''] = raw.split('|').map(part => part.trim())
    return name ? [{ name, city, state }] : []
  })
  return { artists, venues }
}

// The town a search named, and what loads more of the shows around it: its
// point, the search's date words, and where the next page starts.
interface Around extends NamedPlace { dates: string; next: number | null }

function readHome(params: URLSearchParams): Coords | null {
  const [lat, lng] = (params.get('home') ?? '').split(',').map(part => (part.trim() ? Number(part) : NaN))
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

// What's on around the town a search names, or null when it names none or
// there's nothing near it.
async function showsAroundTown(
  q: string,
  { radiusMiles, home, ...options }: { radiusMiles: number; home: Coords | null; limit: number; from?: string; until?: string; genres?: ReturnType<typeof readGenres> },
): Promise<{ shows: Show[]; town: Around } | null> {
  const { text, dates } = splitDates(q)
  const town = text ? await namedTown(text, home) : null
  if (!town) return null
  const { shows, next } = await upcomingShows(dates, { ...options, nearby: { centre: town, radiusMiles } })
  return shows.length ? { shows, town: { ...town, dates, next } } : null
}

// Someone who types an opener's name is logging the opener, so a night found
// by its support act is listed as that act's own show (lib/openers.ts).
function openersNamed(shows: Show[], q: string): Show[] {
  return shows.map(show => {
    const act = searchedAct(show, q)
    return act ? asOpener(show, act) : show
  })
}

// Matches outside Near me returned beside a typed search (see below).
const ELSEWHERE_LIMIT = 8

// Shows per page of the Upcoming list.
const UPCOMING_LIMIT = 50

// Ticketmaster photo lookups per request for rows with none (see below).
// Fewer than /api/shows/past allows: this is the list people wait on.
const PHOTO_LOOKUPS = 2

// GET /api/shows/search?q=turnstile — searches the `shows` catalogue table,
// which the nightly job at /api/cron/sync-shows keeps populated. `q` blank or
// omitted returns the most recent shows (the page's initial browse list).
//
// Everything this route can return already happened. Browsing (no `q`)
// covers the past week (PAST_WINDOW_DAYS in lib/dates.ts); a search reaches
// back as far as the catalogue keeps (RETAIN_DAYS). Gigl logs shows you went
// to, so an on-sale listing is not a thing anyone can rate, and showing one
// just buries the show they came here to log. Anything older than the
// catalogue comes from /api/shows/past instead.
//
// Optional `lat`, `lng` and `radius` (miles) narrow that to shows near a
// point, each result carrying its `distanceMiles`. The browser supplies the
// coordinates from the Near me control on /log; they're read
// per-request and never stored.
//
// Optional `year` or `date` (the Log screen's "When" chips) replace the
// window with that year or that day, still inside what the catalogue keeps.
//
// The one exception is `when=upcoming`, the list people save shows from on
// /log and the Upcoming tab (/upcoming). It returns shows that
// haven't happened, soonest first, a page at a time: pass the response's
// `next` back as `offset` for more. Nothing on that list can be logged until
// the date has passed. `from` and `until` narrow it to the Upcoming tab's
// dates, `genre=electronic,latin` (ids from lib/shows/genre.ts) keeps only
// shows stored with one of those genres, and `following=1` with `artist` and
// `venue` params returns, unpaged, only shows by those artists or at those
// venues (its Following view).
//
// An upcoming search that finds nothing but names a town ("santa monica dec
// 31") answers with what's on around that town instead, on the date typed if
// there was one, and says which town in `around`. `radius` applies to it even
// with no `lat` and `lng`, and `home=34.02,-118.49` picks the Pasadena nearest
// the person searching.
//
// This used to proxy Ticketmaster on every request, which made each visitor
// cost an upstream call against a 5000/day cap. Reading Postgres makes that a
// fixed nightly cost instead, and lets search be fuzzy across artist *and*
// venue rather than whatever Ticketmaster's relevance sort returns.
//
// There is no live-Ticketmaster fallback any more. It used to cover a cold
// catalogue, but Discovery only indexes upcoming events, so the one thing it
// could return is the one thing this route must not: shows that haven't
// happened. An empty table now answers empty, and the page says so.

// Next 14 puts any fetch without explicit cache options into the Data Cache
// with no expiry, and that includes supabase-js's requests. Without this the
// catalogue reads froze on whatever they first returned - an empty table
// before the first sync - and never noticed the table filling up.
export const fetchCache = 'default-no-store'

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q') ?? ''
  const nearby = readNearby(req.nextUrl.searchParams)
  const upcoming = req.nextUrl.searchParams.get('when') === 'upcoming'
  const requestedOffset = Number(req.nextUrl.searchParams.get('offset'))
  const offset = Number.isInteger(requestedOffset) && requestedOffset > 0 ? requestedOffset : 0

  const following = upcoming && req.nextUrl.searchParams.get('following') === '1'
  const pastRange = upcoming ? null : readPastRange(req.nextUrl.searchParams)
  if (pastRange && pastRange.from > pastRange.to) return NextResponse.json({ shows: [] })

  try {
    // An empty result is returned as-is, whether it means "no matches" or
    // "the catalogue hasn't captured a week yet". Nothing upstream can fill
    // that gap, so there is nothing to fall back to.
    const upcomingRange = upcoming ? readUpcomingRange(req.nextUrl.searchParams) : {}
    const genres = upcoming ? readGenres(req.nextUrl.searchParams) : []
    const page = following
      ? { shows: await followedUpcoming({ ...readFollowed(req.nextUrl.searchParams), ...upcomingRange, nearby, genres }), next: null }
      : upcoming ? await upcomingShows(q, { nearby, offset, limit: UPCOMING_LIMIT, ...upcomingRange, genres }) : null
    const today = req.nextUrl.searchParams.get('today')
    const around = page && !following && !nearby && offset === 0 && page.shows.length === 0 && page.next == null && q.trim()
      ? await showsAroundTown(q, { radiusMiles: readRadius(req.nextUrl.searchParams), home: readHome(req.nextUrl.searchParams), limit: UPCOMING_LIMIT, ...upcomingRange, genres })
      : null
    const shows = around ? around.shows : page ? page.shows : openersNamed(await searchStoredShows(q, { nearby, range: pastRange, today }), q)
    const next = page ? { next: page.next } : {}

    // A typed search with Near me (or a city) on also answers with the
    // matches outside it, a handful, which the Log screen lists apart as
    // "Elsewhere": a festival out of town is otherwise invisible to someone
    // searching for it from home, and Near me is on by default.
    const extra: { elsewhere?: Show[]; around?: Around } = around ? { around: around.town } : {}
    if (!page && nearby && q.trim()) {
      const near = new Set(shows.map(s => s.id))
      const everywhere = openersNamed(await searchStoredShows(q, { range: pastRange, today, limit: ELSEWHERE_LIMIT + shows.length }), q)
      extra.elsewhere = everywhere.filter(s => !near.has(s.id)).slice(0, ELSEWHERE_LIMIT)
    }

    // About one catalogue row in twelve came without a photo on its event.
    // The artist often has one from another listing, or on Ticketmaster.
    const unphotographed = [...shows, ...(extra.elsewhere ?? [])].filter(s => !s.imageUrl).map(s => s.artist)
    if (unphotographed.length > 0) {
      const photo = await artistPhotos(unphotographed, PHOTO_LOOKUPS)
      const withPhoto = (list: Show[]) => list.map(s => (s.imageUrl ? s : { ...s, imageUrl: photo(s.artist) }))
      return NextResponse.json({ shows: withPhoto(shows), ...next, ...extra, ...(extra.elsewhere ? { elsewhere: withPhoto(extra.elsewhere) } : {}) })
    }
    return NextResponse.json({ shows, ...next, ...extra })
  } catch (err) {
    console.error('shows/search failed:', err)
    return NextResponse.json({ error: 'Show search is temporarily unavailable.' }, { status: 502 })
  }
}

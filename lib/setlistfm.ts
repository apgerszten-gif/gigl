// setlist.fm: where a show from before the catalogue began comes from.
//
// Ticketmaster has no past events, so the `shows` catalogue only holds what
// the nightly sync captured while a show was still upcoming (see
// lib/ticketmaster.ts) - it starts on the day that capture began. For
// anything older, search asks setlist.fm, whose users have logged most
// touring acts' shows for decades. Coverage is thin for residencies, tribute
// nights and small local bills; Add a show is the answer there.
//
// Its terms (setlist.fm/help/terms) shape this file:
//  - Non-commercial use only. Gigl is free; charging for it needs a licence
//    from setlist.fm first.
//  - Attribution wherever its data appears, with a followable link. See the
//    "via setlist.fm" label on /log.
//  - No copies beyond short-term caching. Results are cached for
//    CACHE_SECONDS and never written to `shows`. A show only reaches the
//    database as part of someone's own log: the artist, venue and date they
//    would otherwise have typed into Add a show.
//  - A standard key allows 2 requests a second and 1,440 a day. Hence the
//    caching, reading LOOKBACK_YEARS a load at a time rather than up front,
//    and giving up quietly when it says no.

import { nameKey } from './nameKey'
import { formatShowDate, windowEndIso } from './dates'
import { distanceInMiles, type Coords } from './geo'
import type { Show } from './ticketmaster'

const API = 'https://api.setlist.fm/rest/1.0'

const MIN_QUERY_LENGTH = 3
const CACHE_SECONDS    = 6 * 60 * 60

// How far back setlist.fm is searched. The catalogue itself only reaches
// back a year (RETAIN_DAYS), and only to when its capture began.
const LOOKBACK_YEARS = 5

// 20 setlists to a page, newest first, upcoming dates included. Every load
// reads this many pages (fewer only when setlist.fm runs out), and "Show
// earlier shows" on /log asks for the next ones. Five is a
// deliberate choice to use the quota generously: a busy touring act's newest
// pages are mostly shows the catalogue already has, and at two a load Geese
// at the Fonda (Oct 2025) sat on page 6, out of sight. It costs ~3s a load
// at REQUEST_GAP_MS and up to 5 of the 1,440 daily requests, so ~280 loads a
// day before setlist.fm says no. If "More shows" goes quiet by evening,
// look for HTTP 429 in the logs and bring this down.
const PAGES_PER_LOAD = 5
const PAGE_SIZE = 20

// An artist with fewer shows than this in the whole window, and none left
// to page through, might not be what the query meant - see searchPastShows.
const FEW_SHOWS = 10
// setlist.fm allows 2 requests a second. Every request this instance makes
// takes the next slot at least this far after the last one - see call().
const REQUEST_GAP_MS = 550

// Two acts can share a name exactly ("Temples" is an English psych band and
// a Finnish doom one); both are searched, up to this many.
const MAX_ARTISTS = 2

// Shown on every result. setlist.fm has no photo when the artist_images
// table doesn't either.
const EMOJI = '🎤'

interface Setlist {
  eventDate: string  // 'dd-MM-yyyy'
  artist: { mbid: string; name: string }
  venue: {
    id:   string
    name: string
    city: {
      name:       string
      stateCode?: string
      coords?:    { lat: number; long: number }
      country:    { code: string }
    }
  }
}

interface Artist {
  mbid: string
  name: string
}

// Answers kept in memory for CACHE_SECONDS, checked before waiting for a
// request slot, so a search someone just made comes straight back rather
// than queueing behind the rate limit. Next's Data Cache sits behind this
// across instances, but only keeps 200s - an empty answer (setlist.fm's 404)
// is only ever remembered here. Bounded, oldest out first.
const MEMO_LIMIT = 500
const memo = new Map<string, { until: number; body: unknown }>()

function remember(url: string, body: unknown, ttlSeconds: number) {
  memo.delete(url)
  memo.set(url, { until: Date.now() + ttlSeconds * 1000, body })
  if (memo.size > MEMO_LIMIT) memo.delete(memo.keys().next().value!)
}

function isoFromSetlistDate(date: string): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(date)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}

// For telling whether a name is the one typed: letters and digits only, a
// leading "the" dropped - "the national" is The National.
function looseName(name: string): string {
  return nameKey(name).replace(/^the /, '').replace(/[^a-z0-9]/g, '')
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

let nextSlot = 0
async function waitForSlot() {
  const now = Date.now()
  const slot = Math.max(now, nextSlot)
  nextSlot = slot + REQUEST_GAP_MS
  if (slot > now) await sleep(slot - now)
}

// The slot gate only paces one server instance, and a busy moment runs
// several, so setlist.fm can still answer 429. It is a per-second limit:
// one retry, a second later, gets through.
const RETRY_AFTER_429_MS = 1100

// One request. 'empty' is setlist.fm's 404 for "no results"; null means it
// couldn't answer (no key, a 429 twice over, an outage).
// `ttlSeconds` is how long the answer is kept, CACHE_SECONDS unless the
// caller knows it will change sooner (a setlist for last night's show).
async function call<T>(
  path: string, params: Record<string, string>, ttlSeconds = CACHE_SECONDS,
): Promise<T | 'empty' | null> {
  const key = process.env.SETLISTFM_API_KEY
  if (!key) return null

  const url = `${API}${path}?${new URLSearchParams(params)}`
  const kept = memo.get(url)
  if (kept && Date.now() < kept.until) return kept.body as T | 'empty'

  const request = async () => {
    await waitForSlot()
    return fetch(url, {
      headers: { 'x-api-key': key, Accept: 'application/json', 'Accept-Language': 'en' },
      next: { revalidate: ttlSeconds },
    })
  }

  try {
    let res = await request()
    if (res.status === 429) {
      await sleep(RETRY_AFTER_429_MS)
      res = await request()
    }
    if (res.status === 404) {
      remember(url, 'empty', ttlSeconds)
      return 'empty'
    }
    if (!res.ok) {
      console.error(`[setlistfm] ${path} ${JSON.stringify(params)}: HTTP ${res.status}`)
      return null
    }
    const body = await res.json() as T
    remember(url, body, ttlSeconds)
    return body
  } catch (err) {
    console.error(`[setlistfm] ${path} ${JSON.stringify(params)} failed:`, err)
    return null
  }
}

// The artists a query names. setlist.fm's own setlist search matches names
// loosely - "the national" brings back The National Parks and a run of
// orchestras before any show by The National - so the artist is settled
// first: every exact match, or failing that the most relevant name that
// starts with what was typed, for someone who stopped at "justin bieb".
async function findArtists(query: string, { exactOnly = false } = {}): Promise<Artist[]> {
  const body = await call<{ artist?: Artist[] }>('/search/artists', { artistName: query, sort: 'relevance', p: '1' })
  if (!body || body === 'empty') return []

  const typed = looseName(query)
  const artists = (body.artist ?? []).filter(a => a.mbid)
  const exact = artists.filter(a => looseName(a.name) === typed)
  if (exact.length > 0) return exact.slice(0, MAX_ARTISTS)
  if (exactOnly) return []
  const partial = artists.find(a => looseName(a.name).startsWith(typed))
  return partial ? [partial] : []
}

// PAGES_PER_LOAD pages of `path` from `from` on, keeping the setlists inside
// [since, until]. `next` is the page a later load starts from, null once a page comes back short or runs
// past `since`. A request that failed outright leaves a `next`, so asking
// again can still get there, and says `failed`.
async function readPages(
  path: string, params: Record<string, string>, from: number, since: string, until: string,
): Promise<{ setlists: Setlist[]; next: number | null; failed?: boolean }> {
  const found: Setlist[] = []
  let page = from
  while (page < from + PAGES_PER_LOAD) {
    const body = await call<{ setlist?: Setlist[] }>(path, { ...params, p: String(page) })
    if (body === null) return { setlists: found, next: page, failed: true }
    if (body === 'empty') return { setlists: found, next: null }
    const setlists = body.setlist ?? []

    for (const s of setlists) {
      const iso = isoFromSetlistDate(s.eventDate)
      if (iso && iso >= since && iso <= until) found.push(s)
    }
    page++

    const oldest = setlists.length > 0 ? isoFromSetlistDate(setlists[setlists.length - 1].eventDate) : null
    if (setlists.length < PAGE_SIZE || !oldest || oldest < since) return { setlists: found, next: null }
  }
  return { setlists: found, next: page }
}

// The query as an artist and a venue, for "geese fonda": the longest run of
// leading words that names an artist exactly, and the rest as the room. Only
// tried when the whole query names no artist, and only for a few words, so
// it costs a request or two.
const MAX_SPLIT_WORDS = 5
async function splitArtistVenue(query: string): Promise<{ artists: Artist[]; venue: string } | null> {
  const words = query.split(/\s+/).filter(Boolean)
  if (words.length < 2 || words.length > MAX_SPLIT_WORDS) return null
  for (let cut = words.length - 1; cut >= 1; cut--) {
    const artists = await findArtists(words.slice(0, cut).join(' '), { exactOnly: true })
    if (artists.length > 0) return { artists, venue: words.slice(cut).join(' ') }
  }
  return null
}

function lookbackStartIso(): string {
  const start = new Date()
  start.setUTCFullYear(start.getUTCFullYear() - LOOKBACK_YEARS)
  return start.toISOString().slice(0, 10)
}

// Stable across setlist.fm's own duplicates (two people can each post the
// same show), so everyone who logs a show shares one id and one ranking.
function showId(s: Setlist, isoDate: string): string {
  return `setlistfm-${s.artist.mbid || nameKey(s.artist.name)}-${s.venue.id}-${isoDate}`
}

export interface PastShowSearch {
  nearby?: { centre: Coords; radiusMiles: number } | null
  // Where the last load stopped, as it returned it in `next`. Omitted for
  // the first load.
  cursor?: string | null
  // Narrows a venue search to one city, for a venue page: setlist.fm has
  // Fillmores in nine of them.
  city?: string | null
  // The Log screen's year chip: only that year, read straight from
  // setlist.fm's year filter rather than paged down to from today.
  year?: string | null
}

export interface PastShowPage {
  shows: Show[]
  // With `nearby`, the shows outside it, for the Log screen's "Elsewhere"
  // list: the same pages were read either way, so they cost nothing, and an
  // out-of-town festival is otherwise invisible to someone searching at home.
  elsewhere: Show[]
  // Pass back as `cursor` for older shows; null when there are none.
  next:  string | null
  // setlist.fm couldn't answer and there's nothing to show for it, so an
  // empty list here doesn't mean nothing was found.
  failed?: boolean
}

// 'a:3' is page 3 of the artist's setlists, 'v:3' page 3 of the venue
// search - the kind is fixed by the first load, so a later page never
// switches from one to the other.
function parseCursor(cursor: string | null | undefined): { kind: 'a' | 'v'; page: number } | null {
  const m = /^([av]):(\d{1,3})$/.exec(cursor ?? '')
  return m ? { kind: m[1] as 'a' | 'v', page: Number(m[2]) } : null
}

// Past shows matching `query` from the last LOOKBACK_YEARS, newest first, a
// load at a time, as the same Show shape the catalogue search returns.
// Tried as an artist first, and as a venue when no artist by that name has
// played in that time - "casbah" is as likely a search as a band. Empty on
// a short query, a missing key, or anything setlist.fm says no to: this
// only ever adds to what the catalogue found.
export async function searchPastShows(query: string, options: PastShowSearch = {}): Promise<PastShowPage> {
  const value = query.trim()
  if (value.length < MIN_QUERY_LENGTH) return { shows: [], elsewhere: [], next: null }

  const year = /^\d{4}$/.test(options.year ?? '') ? options.year! : null
  const since = year && `${year}-01-01` > lookbackStartIso() ? `${year}-01-01` : lookbackStartIso()
  const until = year && `${year}-12-31` < windowEndIso() ? `${year}-12-31` : windowEndIso()
  if (since > until) return { shows: [], elsewhere: [], next: null }
  const cursor = parseCursor(options.cursor)

  let setlists: Setlist[] = []
  let next: string | null = null
  let splitFound = false
  let failed = false

  if (!cursor || cursor.kind === 'a') {
    const from = cursor?.page ?? 1
    let furthest: number | null = null
    // "geese" is the artist; "geese fonda" is the artist at a room.
    let artists = await findArtists(value)
    let venue: string | null = null
    if (artists.length === 0) {
      const split = await splitArtistVenue(value)
      if (split) ({ artists, venue } = split)
    }
    for (const artist of artists) {
      // setlist.fm's setlist search takes an artist id with a year or a
      // venue; the artist's own list is newest first with neither.
      const filters: Record<string, string> = {}
      if (year) filters.year = year
      if (venue) filters.venueName = venue
      const read = Object.keys(filters).length > 0
        ? await readPages('/search/setlists', { artistMbid: artist.mbid, ...filters }, from, since, until)
        : await readPages(`/artist/${artist.mbid}/setlists`, {}, from, since, until)
      setlists.push(...read.setlists)
      failed ||= !!read.failed
      if (read.next != null) furthest = Math.max(furthest ?? 0, read.next)
    }
    if (furthest != null) next = `a:${furthest}`
    // An artist at a room is a complete answer; the whole query isn't also
    // a venue name.
    splitFound = venue != null
  }

  // Then as a venue, when the artist search came to a handful of shows and
  // no more: "casbah" names a band with three shows in five years and a San
  // Diego room with hundreds, and it's the room people mean. Both are kept,
  // by date, so neither reading is lost. setlist.fm's venue search is loose
  // too, but it sorts by date, so the busiest room leads; only rooms whose
  // name starts with what was typed are kept - "wiltern" is the Wiltern
  // Theatre, not everywhere with a similar word in it. From here on, pages
  // come from the venue search.
  const fewFromArtist = !cursor && !next && !splitFound && setlists.length < FEW_SHOWS
  if (cursor?.kind === 'v' || fewFromArtist) {
    const from = cursor?.page ?? 1
    const typed = looseName(value)
    const params: Record<string, string> = { venueName: value }
    if (options.city) params.cityName = options.city
    if (year) params.year = year
    const read = await readPages('/search/setlists', params, from, since, until)
    const atVenue = read.setlists.filter(s => looseName(s.venue.name).startsWith(typed))
    setlists = cursor ? atVenue : [...setlists, ...atVenue]
    failed ||= !!read.failed
    next = read.next != null ? `v:${read.next}` : null
  }

  // Two artists' shows arrive one after the other; the list reads by date.
  setlists.sort((a, b) => isoFromSetlistDate(b.eventDate)!.localeCompare(isoFromSetlistDate(a.eventDate)!))

  const seen = new Set<string>()
  const shows: Show[] = []
  const elsewhere: Show[] = []
  for (const s of setlists) {
    const isoDate = isoFromSetlistDate(s.eventDate)!
    const id = showId(s, isoDate)
    if (seen.has(id)) continue
    seen.add(id)

    const coords = s.venue.city.coords
    const distanceMiles = options.nearby && coords
      ? distanceInMiles(options.nearby.centre, { lat: coords.lat, lng: coords.long })
      : undefined
    // Near me filters on the city's centre - setlist.fm places venues no
    // closer than that - and sets a show it can't place at all aside with
    // the far ones.
    const outside = options.nearby != null && (distanceMiles == null || distanceMiles > options.nearby.radiusMiles)

    const country = s.venue.city.country.code
    ;(outside ? elsewhere : shows).push({
      id,
      artist:   s.artist.name,
      venue:    s.venue.name,
      city:     s.venue.city.name,
      // A US or Canadian state code reads as a state; elsewhere the country
      // is the more useful half of the place line.
      state:    country === 'US' || country === 'CA' ? s.venue.city.stateCode ?? '' : country,
      date:     formatShowDate(isoDate),
      isoDate,
      emoji:    EMOJI,
      imageUrl: null,
      distanceMiles,
    })
  }
  // With no key at all (a local copy) these shows are simply not on offer.
  return { shows, elsewhere, next, failed: failed && setlists.length === 0 && !!process.env.SETLISTFM_API_KEY }
}

// ── Shows on a night in a city ───────────────────────────────────────────────
//
// For the photo finder (/api/photos/match): the catalogue only reaches back
// a year and only holds what it captured while a show was upcoming, so a
// night it can't place - Oasis at the Rose Bowl last August, a small room
// whose listing it never saw - asks setlist.fm what played in that city that
// day. One request per page of 20; a city-night is rarely more than a page.
// Empty on a missing key or anything setlist.fm says no to.
export async function showsOnDateInCity(isoDate: string, city: string, state: string): Promise<Show[]> {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!date || !city.trim()) return []
  const country = /^(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)$/.test(state) ? 'CA' : 'US'

  const found: Setlist[] = []
  for (let page = 1; page <= PAGES_PER_LOAD; page++) {
    const body = await call<{ setlist?: Setlist[] }>('/search/setlists', {
      date: `${date[3]}-${date[2]}-${date[1]}`,
      cityName: city,
      stateCode: state,
      countryCode: country,
      p: String(page),
    })
    if (body === null || body === 'empty') break
    const setlists = body.setlist ?? []
    found.push(...setlists)
    if (setlists.length < PAGE_SIZE) break
  }

  const seen = new Set<string>()
  const shows: Show[] = []
  for (const s of found) {
    if (isoFromSetlistDate(s.eventDate) !== isoDate) continue
    // Same city name in another state is another place.
    if ((s.venue.city.stateCode ?? '') !== state) continue
    const id = showId(s, isoDate)
    if (seen.has(id)) continue
    seen.add(id)
    shows.push({
      id,
      artist:   s.artist.name,
      venue:    s.venue.name,
      city:     s.venue.city.name,
      state:    s.venue.city.stateCode ?? '',
      date:     formatShowDate(isoDate),
      isoDate,
      emoji:    EMOJI,
      imageUrl: null,
    })
  }
  return shows
}

// ── One show's setlist ───────────────────────────────────────────────────────
//
// The songs a logged show's artist played, for the Setlist panel on a show's
// page and a review page (components/SetlistPanel.tsx, via /api/setlist).
// Looked up live and only when someone taps for it - never on a page view,
// and never stored - so it costs a request or two of the daily 1,440 per
// show per CACHE_SECONDS, whoever asks.

interface SetlistSong {
  name:   string
  info?:  string
  tape?:  boolean
  cover?: { name: string }
  with?:  { name: string }
}

interface FullSetlist extends Setlist {
  id:    string
  url:   string
  tour?: { name: string }
  sets?: { set?: { name?: string; encore?: number; song?: SetlistSong[] }[] }
}

export interface ShowSetlistSong {
  name:   string
  // The original artist, for a cover: "Crown of Thorns (Mother Love Bone cover)".
  cover?: string
  // A guest who joined for it.
  with?:  string
  // setlist.fm's note: "acoustic", "with 'Under the Sea' tease".
  info?:  string
  // Ran straight into the next song.
  segue?: boolean
  // Played from tape - an intro or outro, not performed.
  tape?:  boolean
}

export interface ShowSetlist {
  // The setlist's own page, which the "via setlist.fm" credit links to.
  url:   string
  tour:  string | null
  sets:  { title: string | null; songs: ShowSetlistSong[] }[]
}

export interface SetlistLookup {
  artist: string
  isoDate: string
  // Both optional, and only used to choose between two setlists the artist
  // has on one date (an early and a late show, an in-store and a gig).
  venue?: string | null
  city?:  string | null
}

// A show this recent may not have a setlist yet, or only half of one: its
// answer is kept an hour instead of six, so one posted the morning after
// turns up the same day.
const RECENT_DAYS = 3
const RECENT_CACHE_SECONDS = 60 * 60

function setlistDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-')
  return `${d}-${m}-${y}`
}

// Either name the start of the other, as /api/shows/past compares acts: a
// log says "J Roddy Walston", setlist.fm "J. Roddy Walston & the Business".
// Safe only because both sides are already on the same date.
function samePrefix(a: string, b: string): boolean {
  return !!a && !!b && (a.startsWith(b) || b.startsWith(a))
}

// A hand-typed or Ticketmaster title can carry the support with it: "Tear
// Dungeon with So Tired & Holofernes Head". The headliner is what
// setlist.fm files the show under.
function headliner(artist: string): string | null {
  const head = artist.split(/\s+(?:with|w\/|feat\.?|ft\.?|b2b|x|\+|&|and)\s+|,\s+|:\s+/i)[0]?.trim()
  return head && head.length >= 2 && head !== artist.trim() ? head : null
}

function shapeSetlist(s: FullSetlist): ShowSetlist | null {
  let unnamed = 0
  const sets = (s.sets?.set ?? []).map(set => {
    const songs = (set.song ?? [])
      .filter(song => song.name?.trim())
      .map(song => {
        // setlist.fm marks a segue with a leading ">" in the note.
        const raw = song.info?.trim() ?? ''
        return {
          name:  song.name.trim(),
          cover: song.cover?.name,
          with:  song.with?.name,
          info:  raw.replace(/^>\s*/, '') || undefined,
          segue: raw.startsWith('>') || undefined,
          tape:  song.tape || undefined,
        }
      })
    // setlist.fm writes set names as people typed them, "Set 1:" included.
    const named = set.name?.trim().replace(/:$/, '') || null
    const title = set.encore
      ? (set.encore > 1 ? `Encore ${set.encore}` : 'Encore')
      : named ?? (unnamed++ > 0 ? `Set ${unnamed}` : null)
    return { title, songs }
  }).filter(set => set.songs.length > 0)

  if (sets.length === 0) return null
  return { url: s.url, tour: s.tour?.name ?? null, sets }
}

// The setlist for one show, or null when setlist.fm has none with songs in
// it. Undefined when it couldn't answer (no key, rate-limited, down), which
// the panel offers to retry, rather than claiming there's nothing.
export async function findSetlist(show: SetlistLookup): Promise<ShowSetlist | null | undefined> {
  const artist = show.artist.trim()
  if (!artist || !/^\d{4}-\d{2}-\d{2}$/.test(show.isoDate)) return null
  // Nothing to find for a show that hasn't happened yet.
  const today = new Date().toISOString().slice(0, 10)
  if (show.isoDate > today) return null

  const ageDays = (Date.parse(today) - Date.parse(show.isoDate)) / 86_400_000
  const ttl = ageDays <= RECENT_DAYS ? RECENT_CACHE_SECONDS : CACHE_SECONDS
  const date = setlistDate(show.isoDate)

  // One request in the usual case: setlist.fm's name search is loose, but
  // pinned to one date it comes back with a handful at most, and only the
  // acts named like the log's are kept. The bare headliner is tried after
  // when the full title finds nothing.
  const names = [artist, headliner(artist)].filter((n): n is string => !!n)
  let candidates: FullSetlist[] = []
  for (const name of names) {
    const body = await call<{ setlist?: FullSetlist[] }>('/search/setlists', { artistName: name, date, p: '1' }, ttl)
    if (body === null) return undefined
    if (body === 'empty') continue
    const typed = looseName(name)
    const all = body.setlist ?? []
    const exact = all.filter(s => looseName(s.artist.name) === typed)
    candidates = exact.length > 0 ? exact : all.filter(s => samePrefix(looseName(s.artist.name), typed))
    if (candidates.length > 0) break
  }

  // Two setlists on one date: the one at the log's venue, then in its city,
  // then whichever has songs. setlist.fm also keeps empty placeholders for
  // shows nobody has filled in, which never win over one that's filled in.
  const venue = looseName(show.venue ?? '')
  const city = looseName(show.city ?? '')
  const ranked = candidates
    .map(s => ({ s, shaped: shapeSetlist(s) }))
    .map(c => ({
      ...c,
      rank: (samePrefix(looseName(c.s.venue.name), venue) ? 4 : 0)
          + (samePrefix(looseName(c.s.venue.city.name), city) ? 2 : 0)
          + (c.shaped ? 1 : 0),
    }))
    .sort((a, b) => b.rank - a.rank)

  return ranked[0]?.shaped ?? null
}

// ── Where a venue is ─────────────────────────────────────────────────────────

export interface SetlistVenueCity {
  city:  string
  state: string
  lat:   number
  lng:   number
}

// The city a setlist.fm venue is in, with that city's coordinates
// (setlist.fm places venues no closer than their city). For saving where a
// logged setlist.fm show happened onto the log itself (lib/shows/locate.ts):
// a log is the person's own record, so its city is kept the way its artist,
// venue and date are. Undefined when setlist.fm couldn't answer, null when it
// doesn't know the venue or has no coordinates for its city.
export async function findVenueCity(venueId: string): Promise<SetlistVenueCity | null | undefined> {
  if (!/^[0-9a-f]{4,12}$/i.test(venueId)) return null
  const body = await call<{ city?: { name: string; stateCode?: string; coords?: { lat: number; long: number }; country: { code: string } } }>(
    `/venue/${venueId}`, {},
  )
  if (body === null) return undefined
  if (body === 'empty' || !body.city?.coords) return null
  const { city } = body
  const country = city.country.code
  return {
    city:  city.name,
    state: country === 'US' || country === 'CA' ? city.stateCode ?? '' : country,
    lat:   city.coords!.lat,
    lng:   city.coords!.long,
  }
}

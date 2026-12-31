// The venue-website sync: reads every venue in lib/venues/list.ts, turns its
// listings into `shows` rows, drops the ones the catalogue already has, and
// - in live mode only - writes the rest. Called by app/api/cron/sync-venues.
//
// Like the Ticketmaster sync, it captures shows while they are upcoming and
// lets them age in place (see "Search serves the past week" in CLAUDE.md).
// Unlike Ticketmaster, two of the formats also answer for the past, so a
// WordPress or Squarespace venue arrives with up to a year of history on its
// first run - the same year the catalogue keeps and search reaches back.

import { catalogueShowsAtVenue, ticketmasterGenres, upsertVenueShows, type VenueShowRow } from '../shows/repository'
import { RETAIN_DAYS } from '../dates'
import { guessGenre } from '../shows/guessGenre'
import { nameKey } from '../nameKey'
import { RobotsDisallowed, fetchIfAllowed, resetFetchState, type Fetched } from './fetch'
import {
  billFor, detectEventsCalendarApi, eventsFromIcs, eventsFromSquarespace, eventsFromSquarespaceHtml, eventsFromTessera,
  eventsFromTribe, extractJsonLdEvents, findCalendarLinks, findEventLinks, findIcsLink, isMusic, lineupOf,
  looksLikeSquarespace, sameArtist, type VenueEvent,
} from './parse'
import { VENUES, type Venue } from './list'
import { SYNC_CITIES } from '../shows/cities'
import type { VenueMethod, VenueResult, VenueSyncMode, VenueSyncReport, VenueStatus } from './report'

// Sites fetched at once. Each site is still one request at a time
// (lib/venues/fetch.ts), so this only overlaps different venues' waiting.
const CONCURRENCY = 16

// Fetching stops here so the dedupe, the write and the report always happen
// inside the function's 300s. Venues not reached are reported as such, and
// the starting point rotates daily so the same ones aren't always last.
const FETCH_DEADLINE_MS = 190_000

// Shows further out than this are usually placeholders ("TBA 2028").
const FUTURE_DAYS = 548

// The Events Calendar pages at 50; 12 pages is a busy room's year and a half.
const TRIBE_PER_PAGE = 50
const TRIBE_MAX_PAGES = 12

const SAMPLE_SIZE = 3

// A page with fewer events than this may be showing one highlight rather than
// the calendar, so the search for the calendar goes on.
const ENOUGH_EVENTS = 4

// Many calendars only link to a page per event, and those pages carry the
// JSON-LD. Up to this many are read a night: always the soonest, then a
// different stretch of the rest each day, since a row stays once written.
const MAX_EVENT_PAGES = 30
const SOONEST_PAGES   = 12
// Stop when the first few have nothing readable, or a slow site has had its share.
const TRY_PAGES       = 3
const SITE_BUDGET_MS  = 75_000

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addDays(days: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + days)
  return isoDay(d)
}

function slug(text: string, max = 60): string {
  return nameKey(text).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, max).replace(/-$/, '')
}

// ── Reading one venue ────────────────────────────────────────────────────────

interface Found {
  method:  VenueMethod
  pageUrl: string
  events:  VenueEvent[]
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text) } catch { return null }
}

async function fromEventsCalendar(apiBase: string, from: string, to: string): Promise<VenueEvent[]> {
  const events: VenueEvent[] = []
  for (let page = 1; page <= TRIBE_MAX_PAGES; page++) {
    const url = `${apiBase}events?start_date=${from}&end_date=${to}&per_page=${TRIBE_PER_PAGE}&page=${page}`
    const res = await fetchIfAllowed(url, 'application/json')
    if (res.status >= 400) break
    const payload = parseJson(res.body) as { total_pages?: number } | null
    if (!payload) break
    events.push(...eventsFromTribe(payload))
    if (!payload.total_pages || page >= payload.total_pages) break
  }
  return events
}

// Everything readable on one page, trying the formats that carry history
// first. Null when the page has no events in any format.
async function readPage(page: Fetched, venue: Venue, from: string, to: string): Promise<Found | null> {
  const html = page.body

  const tribeApi = detectEventsCalendarApi(html, page.url)
  if (tribeApi) {
    try {
      const events = await fromEventsCalendar(tribeApi, from, to)
      if (events.length > 0) return { method: 'wordpress', pageUrl: page.url, events }
    } catch {
      // The API is off or blocked on this site; the page may still have JSON-LD.
    }
  }

  if (looksLikeSquarespace(html)) {
    try {
      const jsonUrl = new URL(page.url)
      jsonUrl.search = '?format=json'
      const res = await fetchIfAllowed(jsonUrl.toString(), 'application/json')
      const events = res.status < 400 ? eventsFromSquarespace(parseJson(res.body), venue.tz, page.url) : null
      if (events && events.length > 0) return { method: 'squarespace', pageUrl: page.url, events }
    } catch {
      // fall through
    }
    const listed = eventsFromSquarespaceHtml(html, page.url)
    if (listed.length > 0) return { method: 'squarespace', pageUrl: page.url, events: listed }
  }

  const cards = eventsFromTessera(html, isoDay(new Date()), page.url)
  if (cards.length > 0) return { method: 'cards', pageUrl: page.url, events: cards }

  const jsonLd = extractJsonLdEvents(html, venue.tz, page.url)
  if (jsonLd.length > 0) return { method: 'jsonld', pageUrl: page.url, events: jsonLd }

  const ics = findIcsLink(html, page.url)
  if (ics) {
    try {
      const res = await fetchIfAllowed(ics, 'text/calendar')
      const events = res.status < 400 ? eventsFromIcs(res.body, venue.tz) : []
      if (events.length > 0) return { method: 'ical', pageUrl: ics, events }
    } catch {
      // fall through
    }
  }

  return null
}

class VenueFailure extends Error {
  constructor(readonly status: VenueStatus, message: string) {
    super(message)
  }
}

// "www." and the bare name are often set up separately, and one of them is
// left broken.
function otherHost(url: string): string {
  const parsed = new URL(url)
  parsed.hostname = parsed.hostname.startsWith('www.') ? parsed.hostname.slice(4) : `www.${parsed.hostname}`
  return parsed.toString()
}

async function fetchPage(url: string, retry = false): Promise<Fetched> {
  let res: Fetched
  try {
    res = await fetchIfAllowed(url)
  } catch (err) {
    if (err instanceof RobotsDisallowed) throw new VenueFailure('robots', err.message)
    if (retry) return fetchPage(otherHost(url))
    const message = err instanceof Error ? err.message : String(err)
    throw new VenueFailure('error', message)
  }
  if (res.status === 401 || res.status === 403 || res.status === 429) throw new VenueFailure('blocked', `HTTP ${res.status}`)
  if (res.status >= 400) throw new VenueFailure('error', `HTTP ${res.status}`)
  return res
}

// Tonight's share of a calendar's event pages.
function tonightsPages(links: string[]): string[] {
  if (links.length <= MAX_EVENT_PAGES) return links
  const rest = links.slice(SOONEST_PAGES)
  const share = MAX_EVENT_PAGES - SOONEST_PAGES
  const start = (Math.floor(Date.now() / 86_400_000) * share) % rest.length
  return links.slice(0, SOONEST_PAGES).concat(rest.concat(rest).slice(start, start + share))
}

async function readEventPages(links: string[], venue: Venue, stop: () => boolean): Promise<VenueEvent[]> {
  const events = new Map<string, VenueEvent>()
  let read = 0
  for (const link of tonightsPages(links)) {
    if (stop() || (read >= TRY_PAGES && events.size === 0)) break
    read++
    try {
      const page = await fetchPage(link)
      for (const event of extractJsonLdEvents(page.body, venue.tz, page.url)) {
        events.set(`${event.isoDate}|${nameKey(event.title)}`, { ...event, eventUrl: event.eventUrl ?? page.url })
      }
    } catch {
      // one page less
    }
  }
  return Array.from(events.values())
}

// Adds each upcoming event's openers from its own page (`lineups` in the
// list). An event whose page can't be read is left out for the night rather
// than written with nobody on it: that would wipe the openers a row has.
async function withLineups(events: VenueEvent[], today: string, stop: () => boolean): Promise<VenueEvent[]> {
  const out: VenueEvent[] = []
  for (const event of events) {
    if (event.isoDate < today || !event.detailUrl) { out.push(event); continue }
    if (stop()) break
    try {
      out.push({ ...event, lineup: lineupOf((await fetchPage(event.detailUrl)).body) })
    } catch {
      // tomorrow
    }
  }
  return out
}

// The venue's events: from the URL on file, or one hop away on a same-site
// link that looks like its calendar, or else from the pages a calendar links
// to, one per event.
export async function discover(venue: Venue, from: string, to: string, outOfTime: () => boolean): Promise<Found | null> {
  const startedAt = Date.now()
  const stop = () => outOfTime() || Date.now() - startedAt > SITE_BUDGET_MS
  const home = await fetchPage(venue.url, true)
  const pages = [home]
  let best = await readPage(home, venue, from, to)
  const enough = () => !!best && best.events.length >= ENOUGH_EVENTS
  let trouble: unknown = null

  if (!enough()) {
    for (const link of findCalendarLinks(home.body, home.url)) {
      try {
        const page = await fetchPage(link)
        pages.push(page)
        const found = await readPage(page, venue, from, to)
        if (found && found.events.length > (best?.events.length ?? 0)) best = found
      } catch (err) {
        trouble = err
      }
      if (enough()) break
    }
  }

  if (!enough()) {
    const lists = pages.map(page => ({ page, links: findEventLinks(page.body, page.url) })).sort((a, b) => b.links.length - a.links.length)
    if (lists[0].links.length > (best?.events.length ?? 0)) {
      const events = await readEventPages(lists[0].links, venue, stop)
      if (events.length > (best?.events.length ?? 0)) best = { method: 'jsonld', pageUrl: lists[0].page.url, events }
    }
  }

  // A calendar that wouldn't load isn't an empty one.
  if (!best && trouble) throw trouble
  if (best && venue.lineups) best = { ...best, events: await withLineups(best.events, isoDay(new Date()), stop) }
  return best
}

// ── Listings to rows ─────────────────────────────────────────────────────────

// A room name with no venue in it ("Main Room", "Upstairs") says which room,
// not where; the venue's own name is the better label for search.
const ROOM_ONLY = /^(?:main ?room|main stage|the main stage|upstairs|downstairs|lounge|the lounge|patio|the patio|front room|back room|side room|showroom|stage|outdoor stage|indoor stage|the stage|ballroom|the ballroom|basement|the basement|rooftop|the rooftop|room \w+|stage \w+)$/i

function venueLabel(event: VenueEvent, venue: Venue): string {
  const name = event.locationName?.trim()
  // A promoter's listing is at whichever room it names; the promoter isn't
  // a place.
  if (venue.promoter) return name && name.length <= 80 ? name : venue.name
  if (!name || ROOM_ONLY.test(name) || name.length > 80) return venue.name
  // The site's own spelling of itself loses to ours, so one room isn't
  // filed under two names.
  const ours = nameKey(venue.name).replace(/^the /, '')
  const theirs = nameKey(name).replace(/^the /, '')
  if (theirs.indexOf(ours) >= 0 || ours.indexOf(theirs) >= 0) return venue.name
  return name
}

// Where a promoter's listing in another city sits: that city's centroid and
// metro when the catalogue has one, otherwise no position at all. A promoter
// booking Austin and Dallas must not put its Dallas shows on Austin's map.
function promoterPlace(event: VenueEvent, venue: Venue): { lat: number | null; lng: number | null; metro: string } | null {
  if (!venue.promoter || !event.city || nameKey(event.city) === nameKey(venue.city)) return null
  const state = event.state ?? venue.state
  const known = SYNC_CITIES.find(c => c.stateCode === state && nameKey(c.city) === nameKey(event.city!))
  return known
    ? { lat: event.lat ?? known.lat, lng: event.lng ?? known.lng, metro: `${known.city}, ${known.stateCode}` }
    : { lat: event.lat, lng: event.lng, metro: venue.metro }
}

function toRow(event: VenueEvent, venue: Venue, artist: string, support: string[]): VenueShowRow {
  const elsewhere = !!event.state && event.state !== venue.state
  const away = promoterPlace(event, venue)
  if (away) {
    return {
      id:        `venue-${venue.id}-${event.isoDate}-${slug(artist)}`,
      artist,
      support:   support.length > 0 ? support : null,
      venue:     venueLabel(event, venue),
      city:      event.city!,
      state:     event.state ?? venue.state,
      show_date: event.isoDate,
      lat:       away.lat,
      lng:       away.lng,
      metro:     away.metro,
      image_url: event.imageUrl,
      ticket_url: event.eventUrl,
      genre:     venue.oneKind ? venue.genre : null,
    }
  }
  return {
    id:        `venue-${venue.id}-${event.isoDate}-${slug(artist)}`,
    artist,
    support:   support.length > 0 ? support : null,
    venue:     venueLabel(event, venue),
    city:      event.city ?? venue.city,
    state:     event.state ?? venue.state,
    show_date: event.isoDate,
    // The listing's own coordinates when it has them; otherwise the city
    // centroid, unless the listing is in another state altogether.
    lat:       event.lat ?? (elsewhere ? null : venue.lat),
    lng:       event.lng ?? (elsewhere ? null : venue.lng),
    metro:     venue.metro,
    image_url: event.imageUrl,
    ticket_url: event.eventUrl,
    genre:     venue.oneKind ? venue.genre : null,
  }
}

// The most distinctive word in a venue's name, for finding the same room in
// the Ticketmaster rows: "Mercury Lounge" -> "mercury", "The Echo" -> "echo".
const GENERIC_WORDS = new Set([
  'the', 'club', 'bar', 'music', 'hall', 'lounge', 'theatre', 'theater', 'room', 'house', 'cafe', 'café',
  'ballroom', 'tavern', 'saloon', 'pub', 'live', 'venue', 'and', 'of', 'at', 'on', 'nightclub', 'records',
])

function distinctiveWord(name: string): string {
  const words = nameKey(name).split(/[^a-z0-9':.]+/).filter(w => w.length >= 3 && !GENERIC_WORDS.has(w))
  return words.sort((a, b) => b.length - a.length)[0] ?? nameKey(name)
}

// ── The run ──────────────────────────────────────────────────────────────────

function emptyResult(venue: Venue, status: VenueStatus): VenueResult {
  return {
    id: venue.id, name: venue.name, city: venue.city, state: venue.state, metro: venue.metro, url: venue.url,
    status, method: null, pageUrl: null, found: 0, kept: 0, past: 0, onCatalogue: 0, skipped: 0, sample: [], error: null,
  }
}

async function pool<T>(items: T[], workers: number, run: (item: T) => Promise<void>, stop: () => boolean): Promise<void> {
  let cursor = 0
  const next = async (): Promise<void> => {
    while (cursor < items.length) {
      if (stop()) return
      await run(items[cursor++])
    }
  }
  await Promise.all(Array.from({ length: Math.min(workers, items.length) }, next))
}

export async function syncVenues(mode: VenueSyncMode, venues: Venue[] = VENUES): Promise<VenueSyncReport> {
  resetFetchState()
  const startedAt = Date.now()
  const today = isoDay(new Date())
  const from  = addDays(-RETAIN_DAYS)
  const to    = addDays(FUTURE_DAYS)

  // Rotate the starting venue daily, so a run cut short by the deadline
  // misses different venues each night rather than the same tail forever.
  const day = Math.floor(Date.now() / 86_400_000)
  const offset = venues.length > 0 ? (day * 37) % venues.length : 0
  const order = venues.slice(offset).concat(venues.slice(0, offset))

  const results = new Map<string, VenueResult>()
  const rowsByVenue = new Map<string, VenueShowRow[]>()
  const outOfTime = () => Date.now() - startedAt > FETCH_DEADLINE_MS

  await pool(order, CONCURRENCY, async venue => {
    const result = emptyResult(venue, 'no-events')
    results.set(venue.id, result)
    try {
      const found = await discover(venue, from, to, outOfTime)
      if (!found) return
      result.status  = 'ok'
      result.method  = found.method
      result.pageUrl = found.pageUrl === venue.url ? null : found.pageUrl
      result.found   = found.events.length

      const rows: VenueShowRow[] = []
      const seen = new Set<string>()
      for (const event of found.events) {
        const bill = !event.cancelled && isMusic(event) && event.isoDate >= from && event.isoDate <= to
          ? billFor(event, venue.name)
          : null
        if (!bill) { result.skipped++; continue }
        const row = toRow(event, venue, bill.artist, bill.support)
        // The same show listed twice on one site (early and late listings,
        // a calendar page that repeats its featured events).
        if (seen.has(row.id)) { result.skipped++; continue }
        seen.add(row.id)
        rows.push(row)
      }
      rowsByVenue.set(venue.id, rows)
    } catch (err) {
      result.status = err instanceof VenueFailure ? err.status : 'error'
      result.error  = (err instanceof Error ? err.message : String(err)).slice(0, 160)
    }
  }, outOfTime)

  const deadlineHit = results.size < venues.length
  for (const venue of venues) {
    if (!results.has(venue.id)) results.set(venue.id, emptyResult(venue, 'not-reached'))
  }

  // ── Dedupe ────────────────────────────────────────────────────────────────
  // Against the catalogue first: a show Ticketmaster or a user already has
  // stays theirs, so it is logged under one id rather than split across two.
  // Then across venues: two sites listing the same night (a promoter's
  // calendar and the room's own) keep the first.
  const byVenue = new Map(venues.map(v => [v.id, v] as [string, Venue]))
  const venueIds = Array.from(rowsByVenue.keys())
  await pool(venueIds, 6, async id => {
    const venue = byVenue.get(id)!
    const rows = rowsByVenue.get(id)!
    if (rows.length === 0) return
    // A promoter's rows span several rooms, so each room is looked up on
    // its own.
    const rooms = venue.promoter
      ? Array.from(new Set(rows.map(r => `${r.state}|${r.venue}`))).map(k => { const [state, name] = k.split('|'); return { state, name } })
      : [{ state: venue.state, name: venue.name }]
    const existing: { artist: string; show_date: string; room: string }[] = []
    for (const room of rooms) {
      const roomRows = venue.promoter ? rows.filter(r => r.venue === room.name && r.state === room.state) : rows
      const dates = roomRows.map(r => r.show_date).sort()
      try {
        const found = await catalogueShowsAtVenue(room.state, distinctiveWord(room.name), dates[0], dates[dates.length - 1])
        existing.push(...found.map(e => ({ ...e, room: room.name })))
      } catch (err) {
        console.error(`[sync-venues] catalogue lookup for ${room.name} failed:`, err instanceof Error ? err.message : err)
      }
    }
    if (existing.length === 0) return
    const kept = rows.filter(row => !existing.some(e =>
      (!venue.promoter || e.room === row.venue) && e.show_date === row.show_date && sameArtist(e.artist, row.artist)))
    results.get(id)!.onCatalogue += rows.length - kept.length
    rowsByVenue.set(id, kept)
  }, () => false)

  const claimed = new Set<string>()
  const allRows: VenueShowRow[] = []
  for (const venue of venues) {
    const rows = rowsByVenue.get(venue.id) ?? []
    const result = results.get(venue.id)!
    for (const row of rows) {
      const key = `${row.show_date}|${row.state}|${nameKey(row.artist).replace(/^the /, '')}`
      if (claimed.has(key)) { result.skipped++; continue }
      claimed.add(key)
      allRows.push(row)
      result.kept++
      if (row.show_date < today) result.past++
      if (result.sample.length < SAMPLE_SIZE) result.sample.push(`${row.artist} · ${row.show_date}`)
    }
  }

  // ── Genre ─────────────────────────────────────────────────────────────────
  // Every show gets one. A room that books one kind of music has stamped its
  // own (toRow). For the rest: what Ticketmaster calls the same act, else a
  // guess, which leans on the room's usual music. Venue sites' own category
  // words are not used: they file pop-up markets under "pop".
  const unclassified = allRows.filter(r => !r.genre)
  try {
    const known = await ticketmasterGenres(unclassified.map(r => r.artist))
    for (const row of unclassified) {
      // Promoter rows play other rooms, so the usual is the lister's.
      const usual = venues.find(v => row.id.startsWith(`venue-${v.id}-`))?.genre
      row.genre = known.get(row.artist) ?? guessGenre({ ...row, usual })
    }
  } catch (err) {
    console.error('[sync-venues] genre lookup failed:', err instanceof Error ? err.message : err)
    // Writing guesses would undo what earlier nights found.
    for (const row of unclassified) delete row.genre
  }

  // ── Write ─────────────────────────────────────────────────────────────────
  let written = 0
  if (mode === 'live' && allRows.length > 0) {
    const { upserted } = await upsertVenueShows(allRows)
    written = upserted
  }

  const list = venues.map(v => results.get(v.id)!)
  const count = (...statuses: VenueStatus[]) => list.filter(r => statuses.indexOf(r.status) >= 0).length
  const report: VenueSyncReport = {
    ranAt: new Date().toISOString(),
    mode,
    durationMs: Date.now() - startedAt,
    deadlineHit,
    totals: {
      venues:      list.length,
      ok:          count('ok'),
      noEvents:    count('no-events'),
      failed:      count('blocked', 'robots', 'error'),
      notReached:  count('not-reached'),
      shows:       allRows.length,
      past:        allRows.filter(r => r.show_date < today).length,
      onCatalogue: list.reduce((n, r) => n + r.onCatalogue, 0),
      written,
    },
    venues: list,
  }
  return report
}

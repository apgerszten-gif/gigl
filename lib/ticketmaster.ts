// Server-only wrapper around Ticketmaster's Discovery API (events and
// attraction search). TICKETMASTER_API_KEY must never reach the browser -
// only called from app/api/shows/search and app/api/cron/sync-shows.

import { formatShowDate } from './dates'
import { artistKey } from './artistImages'
import { genreFromClassification, type GenreId } from './shows/genre'

const TICKETMASTER_API_KEY = process.env.TICKETMASTER_API_KEY!

export interface Show {
  id: string
  artist: string
  support?: string[]
  venue: string
  city: string
  state: string
  date: string          // display-formatted, e.g. 'Sep 12'
  isoDate: string | null // 'YYYY-MM-DD', carried through so a picked show can be logged with a real show_date
  emoji: string
  imageUrl: string | null // Ticketmaster's photo for the headliner (or the event), see pickImage
  // Where to buy tickets: Ticketmaster's page for the event, or a venue
  // site's own listing. Null when the catalogue has none (shows.ticket_url).
  ticketUrl?: string | null
  // Miles from the searcher, present only on a "near me" search of the
  // stored catalogue (see lib/shows/repository.ts). Live Ticketmaster
  // results never carry it, since that path has no location filter.
  distanceMiles?: number
  // Where the venue is, from the stored catalogue's coordinates; absent when
  // the row has none. The artist and venue pages place shows with it.
  lat?: number | null
  lng?: number | null
}

interface TMClassification {
  segment?: { name: string }
  genre?: { name: string }
  subGenre?: { name: string }
}

interface TMImage {
  url:       string
  ratio?:    string   // '16_9', '3_2', '4_3', ...
  width?:    number
  fallback?: boolean  // Ticketmaster's generic stand-in art, not a real photo
}

interface TMAttraction {
  name: string
  classifications?: TMClassification[]
  images?: TMImage[]
}

interface TMVenue {
  name?: string
  city?: { name?: string }
  state?: { stateCode?: string; name?: string }
  // Present on most but not all venues, and stringly-typed when it is -
  // the nightly sync falls back to the metro centroid when it's missing.
  location?: { latitude?: string; longitude?: string }
}

interface TMEvent {
  id: string
  name: string
  url?: string
  dates?: { start?: { localDate?: string }; status?: { code?: string } }
  classifications?: TMClassification[]
  images?: TMImage[]
  _embedded?: {
    venues?: TMVenue[]
    attractions?: TMAttraction[]
  }
}

interface TMEventSearchResponse {
  _embedded?: { events?: TMEvent[] }
  page?: { totalPages?: number; number?: number; totalElements?: number }
}

// Coarse genre -> emoji mapping. Ticketmaster's data has no emoji/icon field
// of its own, so this is an approximation off classifications.genre/segment;
// anything unmatched falls back to a generic music note.
const GENRE_EMOJI: Record<string, string> = {
  rock:        '🎸',
  metal:       '🤘',
  alternative: '🎸',
  punk:        '🎸',
  pop:         '🎤',
  'hip-hop/rap': '🎤',
  rap:         '🎤',
  'r&b':       '🎶',
  soul:        '🎶',
  electronic:  '🎧',
  dance:       '🎧',
  edm:         '🎧',
  country:     '🤠',
  folk:        '🪕',
  jazz:        '🎷',
  blues:       '🎷',
  classical:   '🎻',
  latin:       '💃',
  reggae:      '🌴',
  comedy:      '🎤',
}
const DEFAULT_EMOJI = '🎵'

function emojiFor(event: TMEvent, headliner?: TMAttraction): string {
  const genreName =
    headliner?.classifications?.[0]?.genre?.name ??
    event.classifications?.[0]?.genre?.name ??
    event.classifications?.[0]?.segment?.name
  if (!genreName) return DEFAULT_EMOJI
  return GENRE_EMOJI[genreName.toLowerCase()] ?? DEFAULT_EMOJI
}

// The headliner's classification, else the event's. A sub-genre that fits no
// bucket on its own ("Pop Rock") still has the genre beside it to go on.
// The headliner's classification, or the event's when it lists none. Only the
// kinds that are never a concert: `Theatre` also holds tribute revues, and
// `Classical` sits under Arts & Theatre. Any act filed as music on the bill
// keeps the whole event.
function isNotMusicEvent(event: TMEvent): boolean {
  if (event._embedded?.attractions?.some(a => a.classifications?.[0]?.segment?.name === 'Music')) return false
  const c = (event._embedded?.attractions?.[0]?.classifications ?? event.classifications)?.[0]
  if (c?.segment?.name === 'Sports') return true
  return c?.segment?.name === 'Arts & Theatre' && /^(comedy|magic & illusion)$/i.test(c.genre?.name ?? '')
}

function genreOf(event: TMEvent): GenreId | null {
  const lists = [
    event._embedded?.attractions?.[0]?.classifications,
    event.classifications,
  ]
  for (const list of lists) {
    const c = list?.[0]
    if (!c) continue
    const found = genreFromClassification(c.genre?.name, c.subGenre?.name)
    if (found) return found
  }
  return null
}

// Each artist/event carries ~10 crops of the same photo. Gigl shows them as
// small squares (object-cover), so prefer the less-wide 3:2 / 4:3 crops at
// roughly 600px, which stay sharp on retina without pulling the 2048px
// source. Ticketmaster's fallback images are generic stock art, never used.
const PREFERRED_RATIOS = ['3_2', '4_3', '1_1']

export function pickImage(images: TMImage[] | undefined): string | null {
  const real = (images ?? []).filter(img => img.url && !img.fallback)
  if (real.length === 0) return null
  const byWidth = (list: TMImage[]) => list.slice().sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  const preferred = byWidth(real.filter(img => img.ratio && PREFERRED_RATIOS.includes(img.ratio)))
  const pool = preferred.length > 0 ? preferred : byWidth(real)
  return (pool.find(img => (img.width ?? 0) >= 600) ?? pool.find(img => (img.width ?? 0) >= 300) ?? pool[pool.length - 1]).url
}

function toShow(event: TMEvent): Show {
  const venue = event._embedded?.venues?.[0]
  const attractions = event._embedded?.attractions ?? []
  // Ticketmaster doesn't mark a "headliner" - attraction order isn't
  // guaranteed, so this is a best guess (first attraction wins), not a
  // guarantee the support acts are billed correctly.
  const [headliner, ...supportActs] = attractions

  return {
    // Prefixed so a Ticketmaster-sourced id is distinguishable from a
    // lib/festivals.ts festival/artist id wherever localStorage's
    // gigl_festival_id or profiles.active_festival_id gets read later.
    id:      `tm-${event.id}`,
    artist:  headliner?.name ?? event.name,
    support: supportActs.length > 0 ? supportActs.map(a => a.name) : undefined,
    venue:   venue?.name ?? 'Venue TBA',
    city:    venue?.city?.name ?? '',
    state:   venue?.state?.stateCode ?? venue?.state?.name ?? '',
    date:    formatShowDate(event.dates?.start?.localDate),
    isoDate: event.dates?.start?.localDate ?? null,
    emoji:   emojiFor(event, headliner),
    imageUrl: pickImage(headliner?.images) ?? pickImage(event.images),
    ticketUrl: event.url && /^https:\/\//.test(event.url) ? event.url : null,
  }
}

// ─── Nightly sync path ──────────────────────────────────────────────────────
// Everything below feeds app/api/cron/sync-shows, which walks SYNC_CITIES and
// upserts into Postgres. It is the only path that talks to Ticketmaster:
// normal search traffic reads the `shows` table and never comes here.
//
// **Discovery has no past events, so the sync is a capture, not a lookup.**
// Gigl's catalogue serves the past week (lib/dates.ts), but an event drops
// out of Ticketmaster's index the moment it's over - an explicit past
// `startDateTime`/`endDateTime` returns zero results, verified against a
// range that returns 800 upcoming events for the same city. There is no
// archive to ask. So the sync keeps pulling *upcoming* listings, banking each
// show days or weeks before it happens, and the catalogue earns its past week
// by keeping those rows once their date passes rather than by fetching them
// back. The retention rule lives in prunePastShows(); breaking it would empty
// the search list with no way to refill it.
//
// This is also why the row for a show happening tonight must survive tomorrow
// even though nothing upstream mentions it any more.

import type { SyncCity } from './shows/cities'

export interface SyncShow extends Show {
  lat: number | null
  lng: number | null
  // The SYNC_CITIES entry this row was pulled under, which is not always the
  // venue's own city - a metro query legitimately returns shows in
  // surrounding towns. Stored so a city's rows can be re-synced or purged as
  // a unit without guessing at venue city spellings.
  metro: string
  // One of Gigl's genre buckets (lib/shows/genre.ts), read off
  // Ticketmaster's classification, or null when it fits none. Stored in
  // shows.genre for the Upcoming tab's genre filter.
  genre: GenreId | null
  // The headliner's own photo, for public.artist_images. Unlike imageUrl it
  // never falls back to the event's image, since that may not show the
  // artist, and it's null when the event lists no attraction at all.
  artistImage: string | null
  // Ticketmaster files the headliner as comedy, magic or sport. Its music
  // search returns some of those, and they aren't stored.
  notMusic: boolean
  // Ticketmaster's own word that the event is off (dates.status.code
  // "cancelled", spelled "canceled" in some responses). The syncs don't
  // store these and delete the row if an earlier night did.
  cancelled: boolean
}

// Ticketmaster caps `size` at 200 and refuses to page beyond 1000 results
// for a single query, so 5 pages is the real ceiling per city, not a
// self-imposed one.
export const TM_MAX_PAGE_SIZE = 200

function toSyncShow(event: TMEvent, city: SyncCity, region = false): SyncShow {
  const base  = toShow(event)
  const venue = event._embedded?.venues?.[0]
  const rawLat = venue?.location?.latitude
  const rawLng = venue?.location?.longitude

  // Ticketmaster sends coordinates as strings and occasionally as empty
  // strings, which Number() would happily turn into 0 - a valid-looking
  // coordinate off the coast of Africa. Parse explicitly and fall back to
  // the metro centroid rather than letting that through.
  const lat = rawLat !== undefined && rawLat !== '' ? Number(rawLat) : NaN
  const lng = rawLng !== undefined && rawLng !== '' ? Number(rawLng) : NaN

  return {
    ...base,
    // A whole-state query has no metro centre to fall back on, and a venue
    // with no coordinates must not be put at the middle of a state: a row with
    // none is simply left out of Near me and the photo finder.
    lat: Number.isFinite(lat) ? lat : region ? null : city.lat,
    lng: Number.isFinite(lng) ? lng : region ? null : city.lng,
    metro: region ? `State sweep ${city.stateCode}` : `${city.city}, ${city.stateCode}`,
    genre: genreOf(event),
    notMusic: isNotMusicEvent(event),
    artistImage: pickImage(event._embedded?.attractions?.[0]?.images),
    cancelled: /^cancell?ed$/i.test(event.dates?.status?.code ?? ''),
  }
}

// Ticketmaster refuses to page beyond 1000 results for a single query. That
// is not a page-count limit you can raise - it is a hard ceiling on what one
// querystring can ever return, so a city with more listings than this simply
// has the remainder amputated no matter how politely you page.
//
// Measured against the live API: Las Vegas has 2,806 upcoming music events,
// New York 1,937 and Chicago 1,208. One query per city therefore lost 2,951
// events - which is almost exactly the gap between what the catalogue held
// and what Ticketmaster actually has for these metros.
//
// The fix is to ask narrower questions. A query scoped to a date window gets
// its own 1000-result budget, so splitting a dense city's year into months
// brings every slice well under the ceiling. See fetchCityWindows below and
// its use in app/api/cron/sync-shows.
export const TM_RESULT_CAP = 1000

// Carries the HTTP status so a caller can tell a rate-limit blip (429, worth
// retrying - the identical request will succeed in a moment) from a broken
// query (4xx that will fail again no matter how long you wait).
export class TicketmasterError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'TicketmasterError'
    this.status = status
  }
}

// Worth another attempt: the rate limiter (429), Ticketmaster's own faults
// (5xx) and a request that never completed (status 0: network error or the
// timeout below). Anything else (a bad query, a revoked key) fails the same
// way again. Used by both nightly syncs; before this only 429 was retried,
// so one 502 dropped the rest of its probe for the night.
export const isRetryable = (err: unknown) =>
  err instanceof TicketmasterError && (err.status === 429 || err.status >= 500 || err.status === 0)

// A request that hasn't answered by now is not going to. Without a limit one
// hung connection could hold a worker until the function's own timeout, which
// discards the whole night's collection.
const REQUEST_TIMEOUT_MS = 20_000

// An inclusive date window to scope a city query to. Absent means "everything
// upcoming", which is what all but a handful of cities need.
export interface DateWindow {
  from: string // 'YYYY-MM-DD'
  to:   string
}

export interface CityPageResult {
  shows:      SyncShow[]
  totalPages: number
  // Total matching events upstream, not the number returned. The caller uses
  // it to notice that a city is over TM_RESULT_CAP and needs splitting - which
  // is why it's read off the first page rather than costing a probe request of
  // its own.
  totalElements: number
}

// Consecutive month-long windows starting today, plus an open-ended tail so a
// listing further out than `months` is still reachable. Only used for cities
// over the cap, since for everyone else it would multiply requests for nothing.
export function monthlyWindows(months: number): DateWindow[] {
  const windows: DateWindow[] = []
  const day = (d: Date) => d.toISOString().slice(0, 10)

  for (let i = 0; i < months; i++) {
    const from = new Date(); from.setUTCMonth(from.getUTCMonth() + i)
    const to   = new Date(); to.setUTCMonth(to.getUTCMonth() + i + 1); to.setUTCDate(to.getUTCDate() - 1)
    windows.push({ from: day(from), to: day(to) })
  }

  // The tail. Without it, a show scheduled beyond the last window would be
  // invisible in exactly the cities this splitting exists to serve.
  const tailFrom = new Date(); tailFrom.setUTCMonth(tailFrom.getUTCMonth() + months)
  const tailTo   = new Date(); tailTo.setUTCFullYear(tailTo.getUTCFullYear() + 5)
  windows.push({ from: day(tailFrom), to: day(tailTo) })

  return windows
}

// Cuts a window in two by days, or null for a single day. Used when a slice
// reports more than TM_RESULT_CAP events, which Ticketmaster would otherwise
// truncate without a word.
export function splitWindow(window: DateWindow): [DateWindow, DateWindow] | null {
  const day = 86_400_000
  const from = Date.parse(`${window.from}T00:00:00Z`)
  const to   = Date.parse(`${window.to}T00:00:00Z`)
  if (!(to > from)) return null
  const mid = from + Math.floor((to - from) / day / 2) * day
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  return [{ from: window.from, to: iso(mid) }, { from: iso(mid + day), to: window.to }]
}

export interface FetchOptions {
  window?: DateWindow
  // When set, the query becomes "within this many miles of the city's
  // centroid" instead of "whose venue city field matches this city".
  //
  // The sync runs both, because neither contains the other. Measured across
  // all 148 cities: the radius pass found 5,848 events the name pass never
  // returns - venues in surrounding towns nobody thought to name - and the
  // name pass found 1,223 the radius pass never returns, because a venue
  // Ticketmaster lists without coordinates cannot match a geographic filter
  // at any radius. Running only one of them silently loses thousands of shows
  // either way; ids dedupe the large overlap.
  radiusMiles?: number
  // Query a whole state or province instead of one city: every event whose
  // venue is in `city.stateCode` (and `city.countryCode`), with no city name
  // and no radius. Used by the state sweep, which passes a stand-in SyncCity.
  region?: boolean
  // Ask for events Ticketmaster left without a category ("Undefined"
  // segment) instead of music. Many real concerts sit there, often ones it
  // takes in from partner ticketing (TicketWeb ids start Z7r9), alongside
  // comedy, screenings and venue tours - see app/api/cron/sync-unclassified.
  unclassified?: boolean
}

// One page of one city's upcoming music listings, optionally scoped to a date
// window and/or queried by radius rather than by city name. Deliberately a
// single page rather than a loop: the caller owns pacing, because
// Ticketmaster's free tier allows 5 requests/sec and a loop in here would have
// no view of the requests the other cities are making.
export async function fetchCityShowsPage(city: SyncCity, page: number, options: FetchOptions = {}): Promise<CityPageResult> {
  const { window, radiusMiles, unclassified, region } = options

  const params = new URLSearchParams({
    apikey:             TICKETMASTER_API_KEY,
    size:               String(TM_MAX_PAGE_SIZE),
    page:               String(page),
    // Soonest first, so that a city still hitting the ceiling inside a single
    // window keeps the shows about to happen - the ones due to enter the
    // catalogue's past week within days. A listing nine months out has many
    // more nights to be captured on.
    sort:               'date,asc',
  })

  if (unclassified) params.set('segmentName', 'Undefined')
  else params.set('classificationName', 'music')

  if (region) {
    params.set('countryCode', city.countryCode ?? 'US')
    params.set('stateCode',   city.stateCode)
  } else if (radiusMiles) {
    // No countryCode: the filter is geographic, so a radius around Detroit or
    // Buffalo legitimately reaches into Ontario and those are real shows.
    params.set('latlong', `${city.lat},${city.lng}`)
    params.set('radius',  String(radiusMiles))
    params.set('unit',    'miles')
  } else {
    params.set('countryCode', city.countryCode ?? 'US')
    params.set('city',        city.city)
    params.set('stateCode',   city.stateCode)
  }

  if (window) {
    params.set('startDateTime', `${window.from}T00:00:00Z`)
    params.set('endDateTime',   `${window.to}T23:59:59Z`)
  }

  const scopeLabel = region ? `state ${city.stateCode}` : radiusMiles ? `${city.city} r${radiusMiles}mi` : city.city
  const whereLabel = window ? `${scopeLabel} ${window.from}..${window.to} p${page}` : `${scopeLabel} p${page}`

  let res: Response
  try {
    res = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?${params}`, {
      // Explicitly uncached: this runs once a night and exists precisely to
      // observe what changed. A cache hit here would defeat the whole job.
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (err) {
    // Status 0 = no answer at all; see isRetryable.
    throw new TicketmasterError(`Ticketmaster city sync failed for ${whereLabel} (no response): ${err instanceof Error ? err.message : String(err)}`, 0)
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new TicketmasterError(`Ticketmaster city sync failed for ${whereLabel} (${res.status}): ${text}`, res.status)
  }

  const data: TMEventSearchResponse = await res.json()
  return {
    shows:         (data._embedded?.events ?? []).map(e => toSyncShow(e, city, !!region)),
    totalPages:    data.page?.totalPages ?? 1,
    totalElements: data.page?.totalElements ?? 0,
  }
}

interface TMAttractionSearchResponse {
  _embedded?: { attractions?: TMAttraction[] }
}

// A photo for an artist we only know by name (a festival set, say), found
// through attraction search. Only an exact name match counts - the top
// result for a short name is often a different act, and a wrong photo is
// worse than the placeholder. Returns null when nothing usable turns up.
export async function lookupArtistImage(name: string): Promise<string | null> {
  const params = new URLSearchParams({
    apikey:             TICKETMASTER_API_KEY,
    keyword:            name,
    classificationName: 'music',
    size:               '10',
  })

  const res = await fetch(`https://app.ticketmaster.com/discovery/v2/attractions.json?${params}`, { cache: 'no-store' })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Ticketmaster attraction search failed for ${name} (${res.status}): ${text}`)
  }

  const data: TMAttractionSearchResponse = await res.json()
  const withPhoto = (data._embedded?.attractions ?? []).filter(a => pickImage(a.images))
  // The exact name first. Failing that, letters and digits only: setlist.fm
  // writes "Melt‐Banana" with a Unicode hyphen where Ticketmaster has "Melt
  // Banana". Still whole-name equality, so it never settles for a namesake.
  const key = artistKey(name)
  const loose = (s: string) => artistKey(s).replace(/[^a-z0-9]/g, '')
  const match = withPhoto.find(a => artistKey(a.name) === key)
    ?? (loose(name) ? withPhoto.find(a => loose(a.name) === loose(name)) : undefined)
  return match ? pickImage(match.images) : null
}

// Read/write access to the `shows` catalogue table (see supabase-schema.sql).
//
// Reads go through the anon-key client: `shows` is public-read by policy, and
// using the service-role client for a public read would mean the search path
// stops working the moment SUPABASE_SERVICE_ROLE_KEY isn't configured, for no
// benefit. Writes go through supabaseAdmin() because the table has no insert
// or update policy at all - only the service role can write here.

import { supabase } from '../supabase'
import { supabaseAdmin } from '../supabaseAdmin'
import { SEND_ONCE_HEADER } from '../supabaseFetch'
import { formatShowDate, retainStartIso, upcomingEndIso, windowEndIso, windowStartIso } from '../dates'
import { nameKey } from '../nameKey'
import { nightId } from '../openers'
import { CITY_NICKNAMES, STATE_NAMES, gapPattern, holdsPhrase, nameTermsMatch, nicknameOf, parseTerms } from './searchTerms'
import { boundingBox, distanceInMiles, type Coords, type NamedPlace } from '../geo'
import { SYNC_CITIES } from './cities'
import { KNOWN_ARTISTS } from './knownArtists'
import type { Show, SyncShow } from '../ticketmaster'
import { hasTicketColumn } from './ticketColumn'
import { hasGenreColumn } from './genreColumn'
import type { GenreId } from './genre'
import { emojiGenre, actGuess, guessGenre } from './guessGenre'
import { isListedNonMusic, isNotMusic, looksNonMusic } from './nonMusic'

// Matches the `shows` table's columns; the API layer maps this to the `Show`
// shape the client already consumes, so switching search from Ticketmaster to
// Postgres changed nothing above /api/shows/search.
interface ShowRow {
  id:        string
  artist:    string
  support:   string[] | null
  venue:     string
  city:      string
  state:     string
  show_date: string | null
  emoji:     string
  image_url: string | null
  // Null on any row Ticketmaster gave no venue coordinates for and whose
  // sync city couldn't supply a centroid either. Such a row can't be placed,
  // so it never appears in a nearby search - see searchStoredShows.
  lat:       number | null
  lng:       number | null
  // Where to buy tickets; absent until the column exists (lib/shows/ticketColumn.ts).
  ticket_url?: string | null
  // One of Gigl's genre buckets (lib/shows/genre.ts); absent until the column
  // exists (lib/shows/genreColumn.ts), null on rows no sync has classified.
  genre?: string | null
}

const BASE_COLUMNS = 'id, artist, support, venue, city, state, show_date, emoji, image_url, lat, lng'

// The columns every catalogue read asks for, with ticket_url and genre once
// they exist. Typed as the base list so supabase-js still types the rows;
// ShowRow already allows both to be there or not.
async function showColumns(): Promise<typeof BASE_COLUMNS> {
  const [tickets, genre] = await Promise.all([hasTicketColumn(), hasGenreColumn()])
  return `${BASE_COLUMNS}${tickets ? ', ticket_url' : ''}${genre ? ', genre' : ''}` as typeof BASE_COLUMNS
}

// Ticketmaster's own browse list returned 20; keeping the same ceiling so the
// results list doesn't suddenly grow a scroll region it was never designed for.
const DEFAULT_LIMIT = 20

function toShow(row: ShowRow, from?: Coords): Show {
  const distanceMiles = from && row.lat != null && row.lng != null
    ? distanceInMiles(from, { lat: row.lat, lng: row.lng })
    : undefined

  return {
    id:      row.id,
    artist:  row.artist,
    support: row.support && row.support.length > 0 ? row.support : undefined,
    venue:   row.venue,
    city:    row.city,
    state:   row.state,
    date:    formatShowDate(row.show_date ?? undefined),
    isoDate: row.show_date,
    emoji:   row.emoji,
    imageUrl: row.image_url,
    ticketUrl: row.ticket_url ?? null,
    distanceMiles,
    lat: row.lat,
    lng: row.lng,
  }
}

// PostgREST's .or() takes a comma-separated filter string, so a raw comma or
// parenthesis in user input would be read as filter syntax rather than as
// text to match. Strip those, and the LIKE wildcards, before interpolating.
function escapeForOrFilter(input: string): string {
  return input.replace(/[,()\\%_]/g, ' ').trim()
}

// For a plain .ilike(), where commas and brackets are only text: strip the
// LIKE wildcards and keep them, so "Tyler, The Creator" stays itself. At either
// end they are stray ("fillmore,", "San Francisco,"), so those still go.
function escapeForIlike(input: string): string {
  return input.replace(/[\\%_]/g, ' ').replace(/^[\s,()]+|[\s,()]+$/g, '')
}

// "oflynn" should find O'Flynn, "babys" Baby's, "dangelo" D'Angelo: the
// apostrophe is often left out when typing on a phone. The column match is a
// plain ilike, so the likeliest spellings are tried as well: an apostrophe
// after the first or second letter of a word (O'Flynn, D'Angelo, L'Impératrice)
// and before a closing s (Baby's, Hell's). Nothing is tried when the search
// already has one.
export function apostropheVariants(keyword: string): string[] {
  if (/['’`]/.test(keyword) || keyword.length < 4) return []
  const words = keyword.split(' ')
  const out = new Set<string>()
  words.forEach((word, i) => {
    if (word.length < 3) return
    const put = (at: number) => out.add(words.map((w, j) => (j === i ? `${w.slice(0, at)}'${w.slice(at)}` : w)).join(' '))
    put(1)
    put(2)
    if (word.length >= 4 && word.endsWith('s')) put(word.length - 1)
  })
  return Array.from(out).slice(0, 6)
}

// One .or() filter per search term: the term matches an artist, a venue, a
// city or a state, or (for a date word) falls in the dates it names. Chained
// .or() calls are ANDed, so every word of "geese fonda oct 2025" has to land
// somewhere, and a word may land in a different column from the last.
// `word` standing alone somewhere in a name, rather than inside another word.
const wholeWord = (column: string, word: string): string[] =>
  [word, `${word} %`, `% ${word}`, `% ${word} %`].map(pattern => `${column}.ilike.${pattern}`)

function termFilters(keyword: string): string[] {
  const terms = parseTerms(keyword)
  const words = terms.filter(term => term.ranges.length === 0).length
  return terms.flatMap(term => {
    const parts: string[] = []
    const nickname = nicknameOf(term.text)
    if (nickname) {
      // The city, and only beside another word a name or a state too, whole:
      // "%la%" would fill the page with Atlanta and Dallas before a Los
      // Angeles show was reached.
      const { state, cities } = CITY_NICKNAMES[nickname]
      // Some rows have a space after the city's name.
      parts.push(`and(state.eq.${state},or(${cities.flatMap(c => [`city.ilike.${c}`, `city.ilike.${c} %`]).join(',')}))`)
      for (const v of words > 1 ? Array.from(new Set([term.text, nickname])) : []) {
        parts.push(...wholeWord('artist', v), ...wholeWord('venue', v))
      }
      if (words > 1 && nickname.length === 2) parts.push(`state.ilike.${nickname}`)
    } else if (term.text.toLowerCase() === 'nye') {
      // Not the end of "Kanye".
      parts.push(...wholeWord('artist', 'nye'), ...wholeWord('venue', 'nye'))
    } else if (term.text) {
      for (const v of [term.text, ...apostropheVariants(term.text)]) {
        parts.push(`artist.ilike.%${v}%`, `venue.ilike.%${v}%`, `city.ilike.%${v}%`)
      }
      const lower = term.text.toLowerCase()
      if (lower.length === 2) parts.push(`state.ilike.${lower}`)
      const code = STATE_NAMES[lower]
      if (code) parts.push(`state.eq.${code}`)
    }
    for (const r of term.ranges) parts.push(`and(show_date.gte.${r.from},show_date.lte.${r.to})`)
    return parts.length ? [parts.join(',')] : []
  })
}

export interface NearbyFilter {
  centre:      Coords
  radiusMiles: number
}

// The bounding box is a square around a circle, so up to ~21% of what the
// database returns gets trimmed by the exact distance check below. Ask for
// several pages' worth so a full list survives that, and so a dense metro
// doesn't come back short.
const NEARBY_OVERFETCH = 4

export interface SearchOptions {
  limit?:  number
  // When set, only shows within `radiusMiles` of `centre` come back, each
  // carrying its `distanceMiles`. Rows with no coordinates are excluded
  // rather than guessed at.
  nearby?: NearbyFilter | null
  // Inclusive ISO dates replacing the usual window: the Log screen's year
  // and date chips. The caller keeps them inside what the catalogue holds.
  range?:  { from: string; to: string } | null
  // The phone's own date, for the browse list's upper bound. The server's
  // "today" is UTC, which from about 5pm Pacific or 8pm Eastern is already
  // tomorrow, and a list ordered newest first then opens with tomorrow's
  // shows (that nobody has been to) and, at 20 rows, never reaches tonight's.
  // Clamped to the day either side of UTC today so a client can't ask for the
  // future. Ignored when `range` is set.
  today?:  string | null
}

// Blank keyword -> browse mode: the past week's shows, most recent first,
// which is what the page renders before anything is typed. Ordering is by
// date either way, including with a nearby filter: "what happened around me"
// reads as a date list that happens to be local, not as a proximity ranking
// that jumps between last night and last Tuesday.
//
// Newest first, unlike the old upcoming list's ascending order: the show
// someone is most likely to be logging is the one they went to last night,
// so it belongs at the top rather than seven days down.
//
// A search reaches back further than browsing: as far as the catalogue keeps
// shows (RETAIN_DAYS), because someone typing a name is looking for one
// particular show, however long ago. Browsing stays on the past week, where
// "what happened around here recently" is still the right reading.
// The phone's date if it is UTC today or the day before it, else UTC today.
function clampLocalToday(local?: string | null): string {
  const utcToday = windowEndIso()
  if (!local || !/^\d{4}-\d{2}-\d{2}$/.test(local)) return utcToday
  const yesterday = new Date(); yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  const floor = yesterday.toISOString().slice(0, 10)
  return local < floor || local > utcToday ? utcToday : local
}

export async function searchStoredShows(keyword: string, options: SearchOptions = {}): Promise<Show[]> {
  const { limit = DEFAULT_LIMIT, nearby, range, today } = options
  const trimmed = escapeForOrFilter(keyword)
  const upper = range ? range.to : clampLocalToday(today)
  const columns = await showColumns()

  // Everything but the text match, so the support-act query below can reuse it.
  const base = () => {
    let query = supabase
      .from('shows')
      .select(columns)
      // The upper bound matters as much as the lower one: a show that hasn't
      // happened yet is not something anyone can have been to.
      .gte('show_date', range ? range.from : trimmed ? retainStartIso() : windowStartIso())
      .lte('show_date', upper)
      .order('show_date', { ascending: false })
      // A tie-break, so rows sharing a date come back in a fixed order.
      .order('id', { ascending: true })
      .limit(nearby ? limit * NEARBY_OVERFETCH : limit)

    if (nearby) {
      // A box on two indexed columns, not PostGIS: see lib/geo.ts. These
      // comparisons are never true for a NULL, which is exactly the wanted
      // behaviour for a row with no coordinates.
      //
      // No antimeridian wraparound: a box spanning +/-180 would need to be
      // split into two, and SYNC_CITIES is US and Canada only. Revisit if
      // coverage ever crosses the Pacific.
      const box = boundingBox(nearby.centre, nearby.radiusMiles)
      query = query
        .gte('lat', box.minLat).lte('lat', box.maxLat)
        .gte('lng', box.minLng).lte('lng', box.maxLng)
    }
    return query
  }

  // Every word has to match somewhere: the artist, the venue, the city, the
  // state, or the date (termFilters). "oflynn sound" finds O'Flynn at Sound
  // Nightclub though the two names sit in different columns, and "geese los
  // angeles oct" finds October's Geese shows in LA. Chained .or() calls are
  // ANDed.
  const terms = [trimmed, ...apostropheVariants(trimmed)]
  let main = base()
  for (const group of termFilters(trimmed)) main = main.or(group)

  // And the support acts: Ticketmaster's attraction order isn't a billing
  // order and a festival lists its first act as the "artist" and the rest as
  // support, so a search for a name further down the bill found nothing even
  // though the show was stored. `support_text` is a trigger-maintained copy of
  // the support array at the end of supabase-schema.sql; until that has been
  // run the column doesn't exist, the query errors, and the search carries on
  // with the artist and venue matches alone.
  const bySupport = trimmed.length >= 3 && supportSearchAvailable
    ? base().or(terms.map(term => `support_text.ilike.%${term}%`).join(','))
    : null

  const [found, supportFound] = await Promise.all([main, bySupport ?? Promise.resolve(null)])
  if (found.error) throw new Error(`shows search failed: ${found.error.message}`)
  if (supportFound?.error) {
    // Remember, so a missing column costs one failed request, not one per search.
    supportSearchAvailable = false
    console.warn('support-act search is off until support_text exists:', supportFound.error.message)
  }

  // The database matched each word loosely; keep the rows whose names answer
  // the words as typed (nameTermsMatch). Support-act matches were made on the
  // whole phrase, so they stand.
  const typedTerms = parseTerms(trimmed)
  const merged = new Map<string, ShowRow>()
  for (const row of [...(found.data ?? []).filter(row => nameTermsMatch(row, typedTerms)), ...(supportFound?.error ? [] : supportFound?.data ?? [])]) merged.set(row.id, row)
  // An act typed out in full comes first: "beach house" also finds every room
  // with House in its name in a town with Beach in its, all of them newer.
  const typed = nameKey(trimmed)
  const named = (row: ShowRow) => Number([row.artist, ...(row.support ?? [])].some(act => nameKey(act) === typed))
  const ordered = Array.from(merged.values())
    .sort((a, b) => named(b) - named(a) || (b.show_date ?? '').localeCompare(a.show_date ?? '') || a.id.localeCompare(b.id))

  const rows = ordered.map(row => toShow(row, nearby?.centre))
  if (!nearby) return rows.slice(0, limit)

  return rows
    .filter(show => show.distanceMiles != null && show.distanceMiles <= nearby.radiusMiles)
    .slice(0, limit)
}

// Flipped off the first time the support_text column turns out not to exist
// (per server instance; a redeploy or cold start tries once more).
let supportSearchAvailable = true

export interface UpcomingPage {
  shows: Show[]
  // Pass back as `offset` for the next page; null when there's nothing left.
  next:  number | null
}

// One page of shows that haven't happened yet, soonest first, for saving.
//
// `offset` counts database rows, not shows returned: a nearby search trims the
// bounding box's corners after the read, so the two drift apart, and paging by
// shows returned would skip or repeat rows. `next` is therefore the row after
// the last one this page used. Ordered by id as well as date because hundreds
// of shows can share a date, and without a fixed order among them a row could
// land on two pages or none.
// The Upcoming window, narrowed by the Upcoming tab's date chips. `from` can
// reach one day behind the server's UTC today and no further: "Tonight" is
// the phone's date, which on a US evening is already yesterday in UTC.
function upcomingBounds(from?: string, until?: string): { from: string; until: string } {
  const yesterday = new Date()
  yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  const floor = yesterday.toISOString().slice(0, 10)
  const ceiling = upcomingEndIso()
  return {
    from:  from ? (from < floor ? floor : from) : windowEndIso(),
    until: until ? (until > ceiling ? ceiling : until) : ceiling,
  }
}

export async function upcomingShows(
  keyword: string,
  options: { limit: number; offset?: number; nearby?: NearbyFilter | null; from?: string; until?: string; genres?: GenreId[] },
): Promise<UpcomingPage> {
  const { limit, offset = 0, nearby } = options
  const trimmed = escapeForOrFilter(keyword)
  // A genre filter can't be honoured until shows.genre exists: say "nothing"
  // rather than hand back an unfiltered list that claims to be filtered.
  if (options.genres?.length && !(await hasGenreColumn())) return { shows: [], next: null }
  const rowsToRead = nearby ? limit * NEARBY_OVERFETCH : limit
  const bounds = upcomingBounds(options.from, options.until)

  let query = supabase
    .from('shows')
    .select(await showColumns())
    // Today counts: tonight's show is both loggable and still worth saving.
    .gte('show_date', bounds.from)
    .lte('show_date', bounds.until)
    .order('show_date', { ascending: true })
    .order('id', { ascending: true })
    .range(offset, offset + rowsToRead - 1)

  if (nearby) {
    const box = boundingBox(nearby.centre, nearby.radiusMiles)
    query = query
      .gte('lat', box.minLat).lte('lat', box.maxLat)
      .gte('lng', box.minLng).lte('lng', box.maxLng)
  }
  if (options.genres?.length) query = query.in('genre', options.genres)
  for (const group of termFilters(trimmed)) query = query.or(group)

  const { data, error } = await query
  if (error) throw new Error(`upcoming shows failed: ${error.message}`)
  const rows = data ?? []

  const typedTerms = parseTerms(trimmed)
  const shows: Show[] = []
  let used = 0
  for (const row of rows) {
    if (shows.length === limit) break
    used += 1
    // The read matched each word loosely; keep only what the words mean as
    // typed (see nameTermsMatch).
    if (!nameTermsMatch(row, typedTerms)) continue
    const show = toShow(row, nearby?.centre)
    if (nearby && (show.distanceMiles == null || show.distanceMiles > nearby.radiusMiles)) continue
    shows.push(show)
  }

  // A read that came back short has reached the end. One that came back full
  // may have more beyond it, even if this page used every row it was given.
  const more = used < rows.length || rows.length === rowsToRead
  return { shows, next: more ? offset + used : null }
}

export interface FollowedVenue {
  name:  string
  city:  string
  state: string
}

// Rows per followed name. A touring act has a few dozen dates a year and a
// busy room a few hundred, and only the next month or so is usually asked for.
const FOLLOWED_ROWS = 200

// Upcoming shows by the artists and at the venues someone follows, soonest
// first: the Upcoming tab's Following view. One read per name, matched
// exactly (ignoring case) like the artist and venue pages, so following
// "Turnstile" doesn't bring in a tribute act. An artist counts on the bill as
// support too. Not paged: a follow list is short, and each read is bounded.
export async function followedUpcoming(options: {
  artists: string[]
  venues:  FollowedVenue[]
  from?:   string
  until?:  string
  nearby?: NearbyFilter | null
  genres?: GenreId[]
}): Promise<Show[]> {
  const { artists, venues, nearby, genres } = options
  if (genres?.length && !(await hasGenreColumn())) return []
  const bounds = upcomingBounds(options.from, options.until)
  const windowed = <T extends { gte: (c: string, v: string) => T; lte: (c: string, v: string) => T }>(q: T) =>
    q.gte('show_date', bounds.from).lte('show_date', bounds.until)

  const reads: PromiseLike<{ data: ShowRow[] | null; error: { message: string } | null }>[] = []
  for (const artist of artists) {
    const exact = exactPattern(artist)
    if (!exact) continue
    reads.push(windowed(supabase.from('shows').select(await showColumns()).ilike('artist', exact)).limit(FOLLOWED_ROWS))
    // Same caveat as showsByArtist: a name with a comma or brace can't be
    // matched inside the support array, so those only match as headliners.
    if (!/[,{}"\\]/.test(artist)) {
      reads.push(windowed(supabase.from('shows').select(await showColumns()).contains('support', [artist.trim()])).limit(FOLLOWED_ROWS))
    }
  }
  for (const venue of venues) {
    const exact = exactPattern(venue.name)
    if (!exact) continue
    let q = windowed(supabase.from('shows').select(await showColumns()).ilike('venue', exact))
    if (venue.city) q = q.ilike('city', exactPattern(venue.city))
    if (venue.state) q = q.eq('state', venue.state)
    reads.push(q.limit(FOLLOWED_ROWS))
  }

  const results = await Promise.all(reads)
  const byId = new Map<string, ShowRow>()
  for (const { data, error } of results) {
    if (error) { console.error('followed upcoming read failed:', error.message); continue }
    for (const row of data ?? []) byId.set(row.id, row)
  }

  return Array.from(byId.values())
    .filter(row => !genres?.length || (row.genre != null && (genres as string[]).includes(row.genre)))
    .sort((a, b) => (a.show_date ?? '').localeCompare(b.show_date ?? '') || a.id.localeCompare(b.id))
    .map(row => toShow(row, nearby?.centre))
    .filter(show => !nearby || (show.distanceMiles != null && show.distanceMiles <= nearby.radiusMiles))
}

// -- Global search, and the artist and venue pages --------------------------
// The Feed's search bar (/api/search) names artists and venues as well as
// shows, and each of those opens a page of everything the catalogue has for
// it, past and upcoming (/artists, /venues).

// How far a row has to be from today to belong on those pages: everything the
// catalogue keeps behind it, everything the Upcoming list reaches ahead.
function pageWindow<T extends { gte: (c: string, v: string) => T; lte: (c: string, v: string) => T }>(query: T): T {
  return query.gte('show_date', retainStartIso()).lte('show_date', upcomingEndIso())
}

// For an exact, case-insensitive match through ILIKE: the pattern's own
// wildcards are escaped so "Sunn O)))" or "100%" match only themselves.
function exactPattern(input: string): string {
  return input.trim().replace(/[\\%_]/g, ch => `\\${ch}`)
}

// How well a name answers what was typed: the whole name, then its start,
// then the start of any word in it, then anywhere. Lower is better.
function matchRank(name: string, typed: string): number {
  const n = nameKey(name)
  const t = nameKey(typed)
  if (n === t) return 0
  if (n.startsWith(t) || n.replace(/^the /, '').startsWith(t)) return 1
  if (n.split(/[^a-z0-9]+/).some(word => word.startsWith(t))) return 2
  return 3
}

// Supabase answers at most 1,000 rows a request, and PostgREST has no
// DISTINCT, so artists and venues are counted from a sample. A broad term
// ("the") can crowd a sample; a name anyone is actually looking for can't.
const NAME_SAMPLE_ROWS = 1000

export interface ArtistMatch {
  name:     string
  // Distinct shows across the catalogue and Gigl's own logs.
  shows:    number
  imageUrl: string | null
}

// Artists whose name contains `keyword`, best match first. The catalogue only
// reaches back a year, and setlist.fm shows and festival sets are never stored
// in it, so artists people have logged are searched as well - otherwise
// someone who's only on Gigl through a setlist.fm log could never be found.
export async function searchArtists(keyword: string, limit: number): Promise<ArtistMatch[]> {
  if (escapeForOrFilter(keyword).length < 2) return []
  const trimmed = escapeForIlike(keyword)

  const fromCatalogue = (pattern: string) =>
    pageWindow(supabase.from('shows').select('id, artist, image_url').ilike('artist', pattern)).limit(NAME_SAMPLE_ROWS)
  const fromLogs = (pattern: string) =>
    supabase.from('logged_shows').select('artist_id, artist_name').ilike('artist_name', pattern).limit(NAME_SAMPLE_ROWS)

  // The words as typed, and again with the gaps open (gapPattern): the name may
  // have a comma or "&" they left out. Kept apart, so the wider read can't
  // crowd the closer one out of the sample.
  const gaps = gapPattern(trimmed)
  const [catalogue, logged, wideCatalogue, wideLogged] = await Promise.all([
    fromCatalogue(`%${trimmed}%`),
    fromLogs(`%${trimmed}%`),
    gaps ? fromCatalogue(gaps) : null,
    gaps ? fromLogs(gaps) : null,
  ])
  if (catalogue.error) throw new Error(`artist search failed: ${catalogue.error.message}`)
  if (wideCatalogue?.error) console.error('artist search (wide) failed:', wideCatalogue.error.message)
  if (logged.error) console.error('artist search (logs) failed:', logged.error.message)

  const found = new Map<string, { name: string; ids: Set<string>; imageUrl: string | null }>()
  const add = (name: string, id: string, imageUrl: string | null) => {
    const key = nameKey(name)
    if (!key) return
    const artist = found.get(key) ?? { name, ids: new Set<string>(), imageUrl: null }
    artist.ids.add(id)
    artist.imageUrl ??= imageUrl
    found.set(key, artist)
  }
  // The read is a plain substring match; keep the rows where the words start a
  // name and are about the artist itself, not a tribute to them (nameTermsMatch).
  const typed = parseTerms(trimmed)
  // nameTermsMatch skips date words ("sep", "may"), so a row from the wider
  // read must also hold every word as typed.
  const wider = (wideCatalogue?.data ?? []).filter(row => holdsPhrase(row.artist, trimmed))
  for (const row of [...(catalogue.data ?? []), ...wider]) if (nameTermsMatch({ artist: row.artist }, typed)) add(row.artist, row.id, row.image_url)
  for (const row of logged.data ?? []) add(row.artist_name, row.artist_id, null)
  for (const row of wideLogged?.data ?? []) if (holdsPhrase(row.artist_name, trimmed)) add(row.artist_name, row.artist_id, null)

  // The most-streamed artists and the big festivals' lineups are always an option, touring or not (see
  // knownArtists.ts). One already found keeps its show count; one with nothing
  // in the catalogue comes back with none.
  const wanted = nameKey(trimmed)
  const known = new Set(Array.from(found.keys()))
  const listed = KNOWN_ARTISTS
    .filter(name => !known.has(nameKey(name)) && (nameKey(name).includes(wanted) || holdsPhrase(name, trimmed)))
    .map(name => ({ name, shows: 0, imageUrl: null as string | null, rank: matchRank(name, keyword) }))

  return [
    ...Array.from(found.values()).map(artist => ({ name: artist.name, shows: artist.ids.size, imageUrl: artist.imageUrl, rank: matchRank(artist.name, keyword) })),
    ...listed,
  ]
    .sort((a, b) => a.rank - b.rank || b.shows - a.shows || a.name.length - b.name.length)
    .slice(0, limit)
    .map(({ rank: _rank, ...artist }) => artist)
}

export interface VenueMatch {
  name:  string
  city:  string
  state: string
  shows: number
}

// Venues whose name contains `keyword`, best match first. A venue is its name
// *and* its city: there are Fillmores in nine cities, and each is its own room.
export async function searchVenues(keyword: string, limit: number): Promise<VenueMatch[]> {
  if (escapeForOrFilter(keyword).length < 2) return []
  const trimmed = escapeForIlike(keyword)

  const { data, error } = await pageWindow(
    supabase.from('shows').select('venue, city, state').ilike('venue', `%${trimmed}%`),
  ).limit(NAME_SAMPLE_ROWS)
  if (error) throw new Error(`venue search failed: ${error.message}`)

  const found = new Map<string, VenueMatch>()
  for (const row of data ?? []) {
    const key = `${nameKey(row.venue)}|${nameKey(row.city)}|${row.state}`
    const venue = found.get(key) ?? { name: row.venue, city: row.city, state: row.state, shows: 0 }
    venue.shows += 1
    found.set(key, venue)
  }

  return Array.from(found.values())
    .map(venue => ({ ...venue, rank: matchRank(venue.name, keyword) }))
    .sort((a, b) => a.rank - b.rank || b.shows - a.shows || a.name.length - b.name.length)
    .slice(0, limit)
    .map(({ rank: _rank, ...venue }) => venue)
}

// Every show the catalogue has for one artist, soonest first: headlining, and
// on the bill as support. The name match is exact (ignoring case), because
// "Turnstile" and "Turnstile Tribute Band" are different pages.
export async function showsByArtist(name: string): Promise<Show[]> {
  return (await artistShowRows(name)).map(row => toShow(row))
}

// The same, for each of several artists at once: the Wrapped flow's lists
// (app/api/wrapped/match). Keyed by the name as given. With `from`, each show
// carries its distance from there, for the flow's Near me filter.
export async function showsForArtists(names: string[], from?: Coords | null): Promise<Map<string, Show[]>> {
  const found = await Promise.all(names.map(name => artistShowRows(name)))
  return new Map(names.map((name, i) => [name, found[i].map(row => toShow(row, from ?? undefined))]))
}

async function artistShowRows(name: string): Promise<ShowRow[]> {
  const exact = exactPattern(name)
  if (!exact) return []

  // `support` is matched as an array literal, which a comma, brace or quote
  // in the name would break apart ("Tyler, the Creator" would become two
  // names), so those names only match as headliners.
  const supportable = !/[,{}"\\]/.test(name)

  const [headlining, supporting] = await Promise.all([
    pageWindow(supabase.from('shows').select(await showColumns()).ilike('artist', exact))
      .order('show_date', { ascending: true }).order('id', { ascending: true }).limit(NAME_SAMPLE_ROWS),
    supportable
      ? pageWindow(supabase.from('shows').select(await showColumns()).contains('support', [name.trim()])).limit(200)
      : Promise.resolve({ data: [] as ShowRow[], error: null }),
  ])
  if (headlining.error) throw new Error(`artist shows failed: ${headlining.error.message}`)
  if (supporting.error) console.error('artist shows (support) failed:', supporting.error.message)

  const byId = new Map<string, ShowRow>()
  for (const row of [...(headlining.data ?? []), ...(supporting.data ?? [])]) byId.set(row.id, row)
  return Array.from(byId.values())
    .sort((a, b) => (a.show_date ?? '').localeCompare(b.show_date ?? ''))
}

// Every show the catalogue has at one venue, soonest first. `city` and
// `state` narrow it to one room when the name is shared; without them every
// venue of that name is included.
export async function showsAtVenue(venue: string, city?: string | null, state?: string | null): Promise<Show[]> {
  const exact = exactPattern(venue)
  if (!exact) return []

  let query = pageWindow(supabase.from('shows').select(await showColumns()).ilike('venue', exact))
  if (city) query = query.ilike('city', exactPattern(city))
  if (state) query = query.eq('state', state)

  // A busy room over two years (one behind, one ahead) is a few hundred
  // shows, well inside one request.
  const { data, error } = await query
    .order('show_date', { ascending: true }).order('id', { ascending: true }).limit(NAME_SAMPLE_ROWS)
  if (error) throw new Error(`venue shows failed: ${error.message}`)
  return (data ?? []).map(row => toShow(row))
}

const CITY_MATCH_LIMIT = 6

// One read is plenty to tell which cities a prefix can mean, and Supabase
// answers at most 1,000 rows a request anyway. SYNC_CITIES covers whatever
// the cap crowds out, so "san" always offers every big San.
const CITY_SAMPLE_ROWS = 1000

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

// The places a typed city could mean, busiest first. There's no geocoder
// behind this: the catalogue already knows where its shows are, and a town
// with no shows has nothing to search anyway. SYNC_CITIES supplies the
// measured coordinates for the big metros; anywhere else gets the median of
// its own rows, which one badly placed venue can't drag out of town.
//
// "Portland, OR" narrows by state. "Portland, Oregon" doesn't try to, because
// `state` holds codes, so it offers every Portland to choose from.
export async function findCities(input: string): Promise<NamedPlace[]> {
  const [namePart, statePart = ''] = input.split(',').map(part => part.trim())
  const name = namePart.replace(/[%_\\]/g, '')
  if (name.length < 2) return []
  const state = statePart.length <= 2 ? statePart.toUpperCase().replace(/[%_\\]/g, '') : ''

  let query = supabase
    .from('shows')
    .select('city, state, lat, lng')
    .ilike('city', `${name}%`)
    .not('lat', 'is', null)
    .not('lng', 'is', null)
    .limit(CITY_SAMPLE_ROWS)
  if (state) query = query.ilike('state', `${state}%`)

  const { data, error } = await query
  if (error) throw new Error(`city lookup failed: ${error.message}`)

  const keyOf = (city: string, region: string) => `${city.toLowerCase()}|${region.toUpperCase()}`
  const found = new Map<string, { city: string; state: string; lats: number[]; lngs: number[] }>()
  for (const row of (data ?? []) as { city: string; state: string; lat: number; lng: number }[]) {
    const key = keyOf(row.city, row.state)
    const place = found.get(key) ?? { city: row.city, state: row.state, lats: [], lngs: [] }
    place.lats.push(row.lat)
    place.lngs.push(row.lng)
    found.set(key, place)
  }

  const metros = new Map(SYNC_CITIES.map(metro => [keyOf(metro.city, metro.stateCode), metro]))
  const places = Array.from(found.entries()).map(([key, place]) => {
    const metro = metros.get(key)
    return {
      city:  metro?.city ?? place.city,
      state: metro?.stateCode ?? place.state,
      lat:   metro?.lat ?? median(place.lats),
      lng:   metro?.lng ?? median(place.lngs),
      shows: place.lats.length,
    }
  })

  const lowerName = name.toLowerCase()
  for (const metro of SYNC_CITIES) {
    if (!metro.city.toLowerCase().startsWith(lowerName)) continue
    if (state && !metro.stateCode.startsWith(state)) continue
    if (found.has(keyOf(metro.city, metro.stateCode))) continue
    places.push({ city: metro.city, state: metro.stateCode, lat: metro.lat, lng: metro.lng, shows: 0 })
  }

  return places
    .sort((a, b) => b.shows - a.shows)
    .slice(0, CITY_MATCH_LIMIT)
    .map(({ city, state: region, lat, lng }) => ({ city, state: region, lat, lng }))
}

// Every set from one imported festival lineup, whichever day it falls on.
//
// Deliberately *not* windowed the way searchStoredShows is. That filter
// exists so nobody is offered a show they cannot have been to yet, and it is
// right for a search over the whole catalogue. A festival page is the other
// case: on the Saturday of a two-day weekend the Sunday sets still belong on
// screen, or the lineup looks half-missing. A festival page should show
// those sets locked instead, so the same rule is enforced, just visibly
// rather than by omission.
//
// `idPrefix` reaches a LIKE pattern, so callers must pass a known constant
// rather than anything a visitor typed. /api/shows/festival whitelists it.
export async function festivalShows(idPrefix: string): Promise<Show[]> {
  const { data, error } = await supabase
    .from('shows')
    .select(await showColumns())
    .like('id', `${idPrefix}%`)
    .order('show_date', { ascending: true })
    .order('artist', { ascending: true })
    // A lineup is tens of rows, not thousands; the cap is a guard, not paging.
    .limit(500)

  if (error) throw new Error(`festival lineup failed: ${error.message}`)
  return (data ?? []).map(row => toShow(row))
}

// Supabase rejects very large payloads, and a 50-city sync can produce well
// over 10k rows, so upserts go up in batches rather than one request.
const UPSERT_BATCH_SIZE = 500

export interface UpsertResult {
  upserted: number
  failed:   number
}

// Which of these ids the catalogue already has. A failed read counts them all
// as stored: better a stray listing than a row left to go stale.
async function storedIds(ids: string[]): Promise<Set<string>> {
  const stored = new Set<string>()
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    const { data, error } = await supabaseAdmin().from('shows').select('id').in('id', chunk)
    for (const id of error ? chunk : (data ?? []).map(row => row.id)) stored.add(id)
  }
  return stored
}

export async function upsertShows(found: SyncShow[]): Promise<UpsertResult> {
  // Listed titles are never written. Ticketmaster's classification and the
  // title rule only stop new rows: a stored one keeps being refreshed, since
  // saved shows read a row that stops updating as cancelled.
  const listed = found.filter(s => !isListedNonMusic(s))
  const doubtful = new Set(listed.filter(s => s.notMusic || looksNonMusic(s)).map(s => s.id))
  const stored = await storedIds(Array.from(doubtful))
  const shows = listed.filter(s => !doubtful.has(s.id) || stored.has(s.id))
  if (shows.length === 0) return { upserted: 0, failed: 0 }

  const now = new Date().toISOString()
  const [withTickets, withGenre] = await Promise.all([hasTicketColumn(), hasGenreColumn()])
  const rows = shows.map(s => ({
    id:           s.id,
    source:       'ticketmaster',
    artist:       s.artist,
    support:      s.support ?? null,
    venue:        s.venue,
    city:         s.city,
    state:        s.state,
    show_date:    s.isoDate,
    lat:          s.lat,
    lng:          s.lng,
    emoji:        s.emoji,
    metro:        s.metro,
    image_url:    s.imageUrl,
    last_seen_at: now,
    ...(withTickets ? { ticket_url: s.ticketUrl ?? null } : {}),
    // Never null: the same guess every night, so it isn't undone either.
    ...(withGenre ? { genre: s.genre ?? guessGenre(s) } : {}),
  }))

  let upserted = 0
  let failed   = 0

  for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
    const batch = rows.slice(i, i + UPSERT_BATCH_SIZE)
    const { error } = await supabaseAdmin()
      .from('shows')
      .upsert(batch, { onConflict: 'id' })

    // A failed batch is logged and skipped rather than aborting the run: a
    // partial catalogue refresh beats none, and the next night's sync will
    // pick up whatever this batch missed.
    if (error) {
      console.error(`[sync-shows] upsert batch ${i / UPSERT_BATCH_SIZE} failed:`, error.message)
      failed += batch.length
    } else {
      upserted += batch.length
    }
  }

  return { upserted, failed }
}

// -- Venue-website shows -----------------------------------------------------
// Rows the venue sync (app/api/cron/sync-venues) reads off venues' own sites.
// source = 'venue', and the id carries the venue: venue-<venue id>-<date>-<act>,
// so a re-run updates the same row rather than adding another.

export interface VenueShowRow {
  id:        string
  artist:    string
  support:   string[] | null
  venue:     string
  city:      string
  state:     string
  show_date: string
  lat:       number | null
  lng:       number | null
  metro:     string
  image_url: string | null
  ticket_url: string | null
  // Left out, not null, when the run couldn't find out: the stored value stays.
  genre?:    GenreId | null
}

export async function upsertVenueShows(found: VenueShowRow[]): Promise<UpsertResult> {
  const rows = found.filter(r => !isNotMusic(r))
  const now = new Date().toISOString()
  const [withTickets, withGenre] = await Promise.all([hasTicketColumn(), hasGenreColumn()])
  let upserted = 0
  let failed   = 0

  // Rows with and without a genre go in separate requests: a bulk upsert
  // writes null for any column that only some of its rows name.
  const groups = [rows.filter(r => r.genre !== undefined), rows.filter(r => r.genre === undefined)]
  for (const group of groups) {
    for (let i = 0; i < group.length; i += UPSERT_BATCH_SIZE) {
      const batch = group.slice(i, i + UPSERT_BATCH_SIZE).map(({ ticket_url, genre, ...row }) => ({
        ...row,
        ...(withTickets ? { ticket_url } : {}),
        ...(withGenre && genre !== undefined ? { genre } : {}),
        source:       'venue',
        emoji:        '🎵',
        last_seen_at: now,
      }))
      const { error } = await supabaseAdmin().from('shows').upsert(batch, { onConflict: 'id' })
      if (error) {
        console.error(`[sync-venues] upsert batch ${i / UPSERT_BATCH_SIZE} failed:`, error.message)
        failed += batch.length
      } else {
        upserted += batch.length
      }
    }
  }
  return { upserted, failed }
}

// Shows the catalogue already has at one venue, from any source but the
// venue sync itself, so the sync can leave out the ones Ticketmaster or a
// user got to first. Matched on one distinctive word of the venue's name
// ("Mercury" for Mercury Lounge) because the two sources rarely spell a room
// the same way; the artist and date comparison afterwards is what decides.
export async function catalogueShowsAtVenue(
  state: string, venueWord: string, fromIso: string, toIso: string,
): Promise<{ artist: string; show_date: string }[]> {
  const word = venueWord.replace(/[%_\\]/g, '')
  if (!word) return []
  const { data, error } = await supabase
    .from('shows')
    .select('artist, show_date')
    .eq('state', state)
    .neq('source', 'venue')
    .ilike('venue', `%${word}%`)
    .gte('show_date', fromIso)
    .lte('show_date', toIso)
    // Supabase answers at most 1,000 rows a request; one room over two and a
    // half years stays well under that.
    .limit(1000)
  if (error) throw new Error(`catalogue lookup failed: ${error.message}`)
  return (data ?? []) as { artist: string; show_date: string }[]
}

// Every upcoming act read off a venue's own site, by `date|state`, so the
// state sweep doesn't list the same night a second time.
export async function upcomingVenueSiteShows(): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>()
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin()
      .from('shows')
      .select('artist, state, show_date')
      .eq('source', 'venue')
      .gte('show_date', new Date().toISOString().slice(0, 10))
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`venue show lookup failed: ${error.message}`)
    for (const row of (data ?? []) as { artist: string; state: string; show_date: string }[]) {
      const key = `${row.show_date}|${row.state}`
      found.set(key, [...(found.get(key) ?? []), row.artist])
    }
    if ((data ?? []).length < PAGE) return found
  }
}

// What Ticketmaster calls each of these acts, for the venue sync, whose
// sources don't say. Exact names only, and nothing for a name it has filed
// under two genres, which may be two different acts.
// Listing titles that Ticketmaster also has as an artist ("Thursday" is a
// band, and a day label on a bar's calendar).
const NOT_AN_ACT = /^(mon|tues|wednes|thurs|fri|satur|sun)day$|^(live music|jazz|nye)$/i

export async function ticketmasterGenres(artists: string[]): Promise<Map<string, GenreId>> {
  const found = new Map<string, GenreId>()
  if (!(await hasGenreColumn())) return found
  // A quote or backslash would break the `in` filter for its whole chunk.
  const names = Array.from(new Set(artists)).filter(n => !/["\\]/.test(n) && !NOT_AN_ACT.test(n))
  const mixed = new Set<string>()
  // Chunked and paged for the same reasons as knownMusicVenues below.
  const PAGE = 1000
  for (let i = 0; i < names.length; i += 25) {
    const chunk = names.slice(i, i + 25)
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('shows')
        .select('artist, genre')
        .eq('source', 'ticketmaster')
        .not('genre', 'is', null)
        // Our own guesses are in this column too and mustn't count as
        // Ticketmaster's word. It gave them the plain note emoji, which it also
        // gives to some electronic and Latin it did classify.
        .neq('genre', 'other')
        .or('emoji.neq.🎵,genre.in.(electronic,latin)')
        .in('artist', chunk)
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`genre lookup failed: ${error.message}`)
      for (const row of (data ?? []) as { artist: string; genre: GenreId }[]) {
        const earlier = found.get(row.artist)
        if (earlier && earlier !== row.genre) mixed.add(row.artist)
        found.set(row.artist, row.genre)
      }
      if ((data ?? []).length < PAGE) break
    }
  }
  mixed.forEach(name => found.delete(name))
  return found
}

// Gives a genre to every row still without one: rows from before the syncs
// guessed, past shows no sync will see again, and imported lineups. Stops at
// the deadline and carries on the next night.
export async function fillBlankGenres(deadlineMs: number): Promise<{ filled: number; failed: number }> {
  let filled = 0
  let failed = 0
  if (!(await hasGenreColumn())) return { filled, failed }
  const startedAt = Date.now()
  const admin = supabaseAdmin()
  let after = ''

  while (Date.now() - startedAt < deadlineMs) {
    const { data, error } = await admin
      .from('shows')
      .select('id, source, artist, venue, city, emoji')
      .is('genre', null)
      .gt('id', after)
      .order('id')
      .limit(1000)
    if (error) throw new Error(`blank genre read failed: ${error.message}`)
    const rows = (data ?? []) as { id: string; source: string; artist: string; venue: string; city: string; emoji: string | null }[]
    if (rows.length === 0) break
    after = rows[rows.length - 1].id

    const fromEmoji = (row: (typeof rows)[number]) => (row.source === 'ticketmaster' ? emojiGenre(row.emoji) : null)
    // Only the names nothing else settles are worth asking the catalogue about.
    const unknown = rows.filter(r => !fromEmoji(r) && !actGuess(r.artist)).map(r => r.artist)
    const elsewhere = unknown.length ? await ticketmasterGenres(unknown) : new Map<string, GenreId>()

    const byGenre = new Map<GenreId, string[]>()
    for (const row of rows) {
      const genre = fromEmoji(row) ?? elsewhere.get(row.artist) ?? guessGenre(row)
      const ids = byGenre.get(genre)
      if (ids) ids.push(row.id)
      else byGenre.set(genre, [row.id])
    }

    for (const [genre, ids] of Array.from(byGenre.entries())) {
      // 100 at a time: venue ids are long and the list travels in the URL.
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100)
        // Still blank: a sync running alongside keeps what it wrote.
        const { error: updateError } = await admin
          .from('shows').update({ genre }).in('id', chunk).is('genre', null)
        if (updateError) {
          console.error('[fill-genres] update failed:', updateError.message)
          failed += chunk.length
        } else {
          filled += chunk.length
        }
      }
    }
  }
  return { filled, failed }
}

// Which of these venues already have music-category Ticketmaster shows in
// the catalogue, as "<venue key>|<city key>|<state>". The unclassified sync
// (app/api/cron/sync-unclassified) keeps an uncategorised event only at a
// room like that, which is what separates a concert from a drive-in movie.
export async function knownMusicVenues(venues: { venue: string; city: string; state: string }[]): Promise<Set<string>> {
  const key = (v: { venue: string; city: string; state: string }) => `${nameKey(v.venue)}|${nameKey(v.city)}|${v.state}`
  const names = Array.from(new Set(venues.map(v => v.venue)))
  const known = new Set<string>()
  // PostgREST puts `in` filters in the URL, so names go up in chunks, and
  // Supabase answers at most 1,000 rows a request. A room has dozens to
  // hundreds of Ticketmaster rows, so the old 80 names per request returned
  // thousands and silently kept an arbitrary 1,000: every room whose rows
  // fell outside them was judged "not a music venue" and its uncategorised
  // concerts dropped. Small chunks, each read page by page until a page comes
  // back short, make the answer complete.
  const PAGE = 1000
  for (let i = 0; i < names.length; i += 10) {
    const chunk = names.slice(i, i + 10)
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('shows')
        .select('venue, city, state')
        .eq('source', 'ticketmaster')
        .in('venue', chunk)
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`music venue lookup failed: ${error.message}`)
      for (const row of data ?? []) known.add(key(row))
      if ((data ?? []).length < PAGE) break
    }
  }
  return known
}

// Removes rows by id, for the shows Ticketmaster has said are cancelled.
// Limited to one source so an id can never reach a user's hand-added row, and
// chunked because the ids travel in the URL. Returns how many were deleted.
export async function deleteShowsById(ids: string[], source: 'ticketmaster'): Promise<number> {
  let removed = 0
  for (let i = 0; i < ids.length; i += 100) {
    const { count, error } = await supabaseAdmin()
      .from('shows')
      .delete({ count: 'exact' })
      .eq('source', source)
      .in('id', ids.slice(i, i + 100))
    if (error) throw new Error(`removing cancelled shows failed: ${error.message}`)
    removed += count ?? 0
  }
  return removed
}

// Deletes catalogue rows that are on the not-music list. Only the list, never
// the keyword rules, and never a row a person added by hand. Logged and saved
// shows carry their own artist, venue and date, so theirs are unaffected.
export async function removeListedNonMusic(): Promise<number> {
  const admin = supabaseAdmin()
  const doomed: string[] = []
  let last = ''
  for (;;) {
    const { data, error } = await admin
      .from('shows')
      .select('id, artist, support, venue, city')
      .neq('source', 'user')
      .gt('id', last)
      .order('id')
      .limit(1000)
    if (error) throw new Error(`reading shows failed: ${error.message}`)
    if (!data?.length) break
    for (const row of data) if (isListedNonMusic(row)) doomed.push(row.id)
    last = data[data.length - 1].id
  }

  let removed = 0
  for (let i = 0; i < doomed.length; i += 100) {
    const { count, error } = await admin
      .from('shows')
      .delete({ count: 'exact' })
      .neq('source', 'user')
      .in('id', doomed.slice(i, i + 100))
    if (error) throw new Error(`removing non-music shows failed: ${error.message}`)
    removed += count ?? 0
  }
  return removed
}

// Drops shows more than a year old - only those, and this is the
// load-bearing part of the whole feature.
//
// A show is deleted RETAIN_DAYS after it happened: well after it leaves the
// search window, never the morning after. Ticketmaster has no past events
// (see the sync note in lib/ticketmaster.ts), so these rows are the *only*
// record that the show existed: once one is deleted nothing can fetch it
// back. The old cutoffs were `< today`, which threw away the week search
// served, and then the search window itself, which threw away the history
// people come back to look up.
//
// Future-dated rows are still never deleted, for two reasons that now stack.
// The original one: an event missing from one night's API results is at
// least as likely to be a partial upstream failure as a real cancellation,
// and dropping a valid show is worse than briefly keeping a cancelled one.
// The new one: a future-dated row is the catalogue's advance capture of a
// show that will enter the past week in a few days' time. Deleting it would
// mean the show is never logged by anyone.
//
// Rows with a null show_date are matched by neither this nor the search
// filter, so they linger while staying invisible. Ticketmaster rarely omits
// a date; worth its own sweep if user-submitted rows ever land without one.
export async function prunePastShows(): Promise<number> {
  const admin = supabaseAdmin()

  // A row someone has logged is kept past the year, whatever its source.
  // `logged_shows` carries its own artist, venue and date and never reads
  // `shows` back, so this isn't needed for the log itself. It is needed for
  // identity: once the row is gone, a late logger finds the same show again
  // under a setlist.fm (or venue-site) id, and the two logs and their reviews
  // end up on two different show pages. Those rows are few (only shows that
  // somebody logged more than a year after they happened), so keeping them
  // costs nothing; it also keeps the retention rule to "don't delete what a
  // person has pointed at".
  //
  // Candidates are read first (a bounded batch per night; anything over it is
  // simply picked up the next night), then checked against the logs in chunks,
  // because the ids travel in the URL.
  const BATCH = 2000
  const { data: old, error: readError } = await admin
    .from('shows')
    .select('id')
    .lt('show_date', retainStartIso())
    // Never a user submission. A Ticketmaster row can always be re-fetched
    // while it is still upcoming; a row somebody typed in by hand cannot be
    // recovered from anywhere, and it is very likely the only record of a gig
    // no aggregator carries. Keeping them is the entire point of having them.
    .neq('source', 'user')
    .order('id')
    .limit(BATCH)
  if (readError) throw new Error(`shows prune failed: ${readError.message}`)

  const candidates = (old ?? []).map(row => row.id as string)
  const logged = new Set<string>()
  for (let i = 0; i < candidates.length; i += 100) {
    const { data, error } = await admin
      .from('logged_shows')
      .select('artist_id')
      .in('artist_id', candidates.slice(i, i + 100))
    // If the logs can't be read, delete nothing rather than risk splitting a
    // show: pruning is a tidy-up and tomorrow's run does it just as well.
    if (error) throw new Error(`shows prune could not check logs: ${error.message}`)
    for (const row of data ?? []) logged.add(row.artist_id as string)
  }
  // A night someone logged only the opener of is kept too.
  const { data: openers, error: openersError } = await admin
    .from('logged_shows').select('artist_id').like('artist_id', '%.opener-%').lt('show_date', retainStartIso()).limit(1000)
  if (openersError) throw new Error(`shows prune could not check logs: ${openersError.message}`)
  for (const row of openers ?? []) logged.add(nightId(row.artist_id as string))

  const doomed = candidates.filter(id => !logged.has(id))
  let removed = 0
  for (let i = 0; i < doomed.length; i += 100) {
    const { count, error } = await admin
      .from('shows')
      .delete({ count: 'exact' })
      .in('id', doomed.slice(i, i + 100))
      .neq('source', 'user')
    if (error) throw new Error(`shows prune failed: ${error.message}`)
    removed += count ?? 0
  }
  return removed
}

// -- User-submitted shows ----------------------------------------------------
// "Can't find your show? Add it yourself." The aggregators miss house shows,
// local bills and DIY spaces entirely, and no amount of extra API coverage
// reaches them - the person who was there is the only available source.

// Distinct values already in the catalogue, for the suggestion lists on the
// add-a-show form. Its job is spelling, not discovery: a show typed in under
// a name nobody else will reproduce is invisible to everyone who spells it
// correctly later, and offering the existing spelling is the cheapest moment
// to prevent that.
//
// Read through the anon client - this is public data, and the form has to
// keep working whether or not the service role key is configured.
export type SuggestField = 'artist' | 'venue' | 'city'

// Whitelisted rather than interpolated: the value picks a column name, and a
// column name cannot be parameterised.
const SUGGEST_COLUMNS: Record<SuggestField, string> = {
  artist: 'artist',
  venue:  'venue',
  city:   'city, state',
}

export async function suggestValues(field: SuggestField, keyword: string, limit = 8): Promise<string[]> {
  if (escapeForOrFilter(keyword).length < 2) return []
  const trimmed = escapeForIlike(keyword)

  // Cities are stored split but typed whole ("San Francisco, CA"), so the
  // match runs against the city alone and the state is re-attached below.
  const matchColumn = field === 'city' ? 'city' : field

  // Over-fetched because one artist or venue appears on many rows and the
  // distinct-ing happens here - PostgREST has no DISTINCT.
  const { data, error } = await supabase
    .from('shows')
    .select(SUGGEST_COLUMNS[field])
    .ilike(matchColumn, `%${trimmed}%`)
    .limit(limit * 25)

  if (error) throw new Error(`${field} suggestions failed: ${error.message}`)

  const seen = new Map<string, string>()
  // Cast through unknown: the select list is chosen at runtime, so
  // supabase-js can't infer the row shape and widens it to its error type.
  for (const row of (data ?? []) as unknown as Record<string, string | null>[]) {
    const value = field === 'city'
      ? [row.city, row.state].filter(Boolean).join(', ')
      : row[field]
    if (!value) continue
    const key = nameKey(value)
    if (!seen.has(key)) seen.set(key, value)
  }

  // Shortest first: "Turnstile" should beat "Turnstile and Friends" when both
  // match, since the bare name is what someone typing it usually means.
  return Array.from(seen.values()).sort((a, b) => a.length - b.length).slice(0, limit)
}

// Every show already on a given date, for duplicate detection at submit time.
// The date is exact where names are not, so it is the cheap way to narrow
// before comparing artist and venue in JS.
export async function showsOnDate(isoDate: string, from?: Coords | null, state?: string): Promise<Show[]> {
  let query = supabase
    .from('shows')
    .select(await showColumns())
    .eq('show_date', isoDate)
    .order('id')
    .limit(1000)
  // One state's night, when the caller knows it: the whole country's night
  // can exceed the 1,000-row cap on a busy Friday, which would leave the
  // duplicate check comparing against an arbitrary sample.
  if (state) query = query.eq('state', state)
  const { data, error } = await query

  if (error) throw new Error(`shows-on-date lookup failed: ${error.message}`)
  return (data ?? []).map(row => toShow(row, from ?? undefined))
}

// The shows on one date within a box around a point, for the photo finder.
// showsOnDate reads the whole country's night, which the 1,000-row cap
// truncates arbitrarily on a busy Friday (the catalogue holds about 400 shows
// a day on average), so the right room could be missing before any distance
// was computed. Filtering by the box in SQL keeps the answer to the handful of
// rows that matter. Rows with no coordinates never match, as in Near me.
export async function showsOnDateNear(isoDate: string, centre: Coords, miles: number): Promise<Show[]> {
  const box = boundingBox(centre, miles)
  const { data, error } = await supabase
    .from('shows')
    .select(await showColumns())
    .eq('show_date', isoDate)
    .gte('lat', box.minLat).lte('lat', box.maxLat)
    .gte('lng', box.minLng).lte('lng', box.maxLng)
    .order('id')
    .limit(1000)

  if (error) throw new Error(`shows-on-date lookup failed: ${error.message}`)
  return (data ?? []).map(row => toShow(row, centre))
}

export interface UserShowInput {
  artist:  string
  venue:   string
  city:    string
  state:   string
  isoDate: string
  userId:  string
  // Where the room is, when it can be worked out (see /api/shows/submit).
  lat?:    number | null
  lng?:    number | null
}

// Inserted through the service role, like every other write to this table.
// `shows` has no client write grants at all, so a submission cannot skip the
// checks in /api/shows/submit by talking to PostgREST directly.
//
// The id carries its origin the way 'tm-' does, so a user row stays legible
// as one wherever an id turns up later.
export async function insertUserShow(input: UserShowInput): Promise<Show> {
  const row = {
    id:           `user-${crypto.randomUUID()}`,
    source:       'user',
    artist:       input.artist,
    venue:        input.venue,
    city:         input.city,
    state:        input.state,
    show_date:    input.isoDate,
    emoji:        '🎵',
    // Only a point the catalogue already knows: the room's own coordinates
    // from another show there, or failing that its city's centre (the same
    // fallback Ticketmaster rows get). Nothing is geocoded, and with neither
    // known it stays null, which drops it from nearby searches - see
    // lib/geo.ts. Before this a hand-added show was never in Near me or the
    // photo finder, though they are the shows no aggregator has.
    lat:          input.lat ?? null,
    lng:          input.lng ?? null,
    metro:        null,
    image_url:    null,
    submitted_by: input.userId,
    last_seen_at: new Date().toISOString(),
    ...((await hasGenreColumn()) ? { genre: guessGenre(input) } : {}),
  }

  const { data, error } = await supabaseAdmin()
    .from('shows')
    .insert(row)
    .select(await showColumns())
    .single()
    // Sent once: repeating a slow insert is refused as a duplicate id, and the
    // person is told the show wasn't added when it was.
    .setHeader(SEND_ONCE_HEADER, '20000')

  if (error) throw new Error(`user show insert failed: ${error.message}`)
  return toShow(data as ShowRow)
}

// The cities the catalogue knows within `miles` of a point, nearest first:
// there's no geocoder, so this is how a photo's coordinates become "Pasadena,
// CA" for the setlist.fm lookup in /api/photos/match. Any row counts, past or
// upcoming, since a venue's city doesn't change.
export async function placesNear(centre: Coords, miles: number, limit = 3): Promise<{ city: string; state: string; distanceMiles: number }[]> {
  const box = boundingBox(centre, miles)
  const { data, error } = await supabase
    .from('shows')
    .select('city, state, lat, lng')
    .gte('lat', box.minLat).lte('lat', box.maxLat)
    .gte('lng', box.minLng).lte('lng', box.maxLng)
    .limit(1000)
  if (error) throw new Error(`places-near lookup failed: ${error.message}`)

  const nearest = new Map<string, { city: string; state: string; distanceMiles: number }>()
  for (const row of data ?? []) {
    if (row.lat == null || row.lng == null || !row.city) continue
    const distanceMiles = distanceInMiles(centre, { lat: row.lat, lng: row.lng })
    if (distanceMiles > miles) continue
    const key = `${nameKey(row.city)}|${row.state}`
    const have = nearest.get(key)
    if (!have || distanceMiles < have.distanceMiles) nearest.set(key, { city: row.city, state: row.state, distanceMiles })
  }
  return Array.from(nearest.values()).sort((a, b) => a.distanceMiles - b.distanceMiles).slice(0, limit)
}

// Where a venue is, from any catalogue row at that room (they all carry the
// venue's coordinates), or null when the catalogue has never seen it.
export async function venueCoords(venue: string, city: string, state: string): Promise<Coords | null> {
  if (!venue.trim() || !city.trim()) return null
  const { data } = await supabase
    .from('shows')
    .select('lat, lng')
    .ilike('venue', exactPattern(venue))
    .ilike('city', exactPattern(city))
    .eq('state', state)
    .not('lat', 'is', null)
    .limit(1)
  const row = data?.[0]
  return row && row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null
}

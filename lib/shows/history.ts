// Everything Gigl knows about one artist's or one venue's shows, for the
// /artists and /venues pages: the catalogue's rows (a year back, a year
// ahead), split into what's coming up and what's happened, with Gigl's own
// ratings attached. Server-only; reads without a session, like the other
// server-rendered pages.

import { supabase } from '../supabase'
import { windowEndIso } from '../dates'
import { getArtistImages } from '../artistImages'
import { boardCity } from '../boardCity'
import { distanceInMiles } from '../geo'
import { nameKey } from '../nameKey'
import { isRated } from '../rating'
import { ratingsForShows, tallyRatings, overallRating, type ShowRating } from '../showRatings'
import { festivalNameOf } from '../festivals'
import { asOpener, headlinersOf, isOpenerId, nightId, oneLogPerNight } from '../openers'
import { showsAtVenue, showsByArtist } from './repository'
import { gapPattern, holdsPhrase } from './searchTerms'
import type { ListedShow } from '@/components/ShowRows'
import type { Show } from '../ticketmaster'

export interface ShowHistory {
  upcoming: ListedShow[]
  past:     ListedShow[]
  ratings:  Record<string, ShowRating>
  overall:  ShowRating | null
}

function listed(show: Show & { headliner?: string }): ListedShow {
  return {
    id:       show.id,
    artist:   show.artist,
    support:  show.support,
    headliner: show.headliner,
    venue:    show.venue,
    city:     show.city,
    state:    show.state,
    isoDate:  show.isoDate,
    imageUrl: show.imageUrl,
    ticketUrl: show.ticketUrl ?? null,
    lat:      show.lat,
    lng:      show.lng,
  }
}

// Today is on the past side, the way the Log screen counts it: a show earlier
// this evening can already be logged. See windowEndIso.
function split(shows: ListedShow[]): { upcoming: ListedShow[]; past: ListedShow[] } {
  const today = windowEndIso()
  const upcoming = shows.filter(s => s.isoDate != null && s.isoDate > today)
  const past = shows
    .filter(s => s.isoDate == null || s.isoDate <= today)
    .sort((a, b) => (b.isoDate ?? '').localeCompare(a.isoDate ?? ''))
  return { upcoming, past }
}

interface ArtistLog {
  artist_id:          string
  artist_name:        string
  venue:              string | null
  stage:              string | null
  day:                string | null
  show_date:          string | null
  performance_rating: number | null
  venue_rating:       number | null
}

// A logged show as a list row, from one of its logs. A log keeps the venue's
// name but not its city. A festival set's place is its stage and day, and it
// isn't offered for logging from a list: it's logged from its lineup, which
// knows the stage.
function listedFromLog(log: ArtistLog): ListedShow {
  const festival = log.stage ? festivalNameOf(log.artist_id) : null
  const day = log.day ? log.day.charAt(0).toUpperCase() + log.day.slice(1) : null
  return {
    id:       log.artist_id,
    artist:   log.artist_name,
    venue:    log.stage
      ? [log.stage, day].filter(Boolean).join(' · ') + (festival ? ` (${festival})` : '')
      : log.venue ?? '',
    city:     '',
    state:    '',
    isoDate:  log.show_date,
    imageUrl: null,
    canLog:   !log.stage,
  }
}

// An artist's page. Gigl's own logs count as shows too: the catalogue only
// keeps a year, and setlist.fm shows and festival sets are never stored in
// it, so a show someone logged may be the only record of it Gigl has.
export async function artistHistory(name: string): Promise<ShowHistory & { name: string; photo: string | null }> {
  const exact = name.trim().replace(/[\\%_]/g, ch => `\\${ch}`)
  const [found, logs, photoOf] = await Promise.all([
    showsByArtist(name),
    supabase
      .from('logged_shows')
      .select('artist_id, artist_name, venue, stage, day, show_date, performance_rating, venue_rating')
      .ilike('artist_name', exact)
      .limit(1000)
      .then(({ data, error }) => {
        if (error) console.error('artist logs lookup failed:', error.message)
        return (data ?? []) as ArtistLog[]
      }),
    getArtistImages(supabase, [name]),
  ])

  // A night they opened is their own show here, with their own ratings and
  // log (lib/openers.ts). One still to come is saved as the headliner's.
  const today = windowEndIso()
  const catalogue: (Show & { headliner?: string })[] = found.map(show => {
    if (nameKey(show.artist) === nameKey(name) || (show.isoDate != null && show.isoDate > today)) return show
    return asOpener(show, (show.support ?? []).find(act => nameKey(act) === nameKey(name)) ?? name.trim())
  })

  const catalogueIds = new Set(catalogue.map(s => s.id))
  const photo = photoOf(name) ?? found.find(s => s.imageUrl)?.imageUrl ?? null

  // One row per logged show the catalogue doesn't have, from its first log.
  const loggedOnly = new Map<string, ListedShow>()
  for (const log of logs) {
    if (catalogueIds.has(log.artist_id) || loggedOnly.has(log.artist_id)) continue
    loggedOnly.set(log.artist_id, listedFromLog(log))
  }

  const [catalogueRatings, headliners] = await Promise.all([
    ratingsForShows(supabase, catalogue.filter(s => nameKey(s.artist) === nameKey(name)).map(s => s.id)),
    headlinersOf(supabase, Array.from(loggedOnly.keys())),
  ])
  const ratings = { ...tallyRatings(logs), ...catalogueRatings }
  loggedOnly.forEach(show => { show.headliner = headliners[nightId(show.id)] })

  // A listing's own photo is of its headliner, so a show this artist
  // supports takes their photo instead.
  const shows = [...catalogue.map(listed), ...Array.from(loggedOnly.values())]
    .map(s => (s.imageUrl && nameKey(s.artist) === nameKey(name) ? s : { ...s, imageUrl: photo ?? s.imageUrl }))

  // The catalogue's spelling, where it has one, is the one people search by.
  const display = catalogue.find(s => nameKey(s.artist) === nameKey(name))?.artist ?? logs[0]?.artist_name ?? name.trim()

  return { name: display, photo, ...split(shows), ratings, overall: overallRating(ratings) }
}

interface VenueLog extends ArtistLog { user_id: string; city: string | null; lat: number | null; lng: number | null }

// A log keeps no city when its place couldn't be looked up as it was saved.
// The catalogue row it came from still knows.
async function placed(logs: VenueLog[]): Promise<VenueLog[]> {
  const ids = Array.from(new Set(logs.filter(l => !l.city).map(l => nightId(l.artist_id))))
  if (ids.length === 0) return logs
  const { data, error } = await supabase.from('shows').select('id, city, lat, lng').in('id', ids.slice(0, 100))
  if (error) console.error('venue log places lookup failed:', error.message)
  const place = new Map((data ?? []).map(row => [row.id as string, row]))
  return logs.map(l => {
    const row = l.city ? null : place.get(nightId(l.artist_id))
    return row ? { ...l, city: row.city, lat: row.lat, lng: row.lng } : l
  })
}

const SAME_TOWN_MILES = 60

// The logs of a room that belong to the one asked for, since nine cities have
// a Fillmore. A log fits when it's in the same town, or the same big city
// (lib/boardCity.ts): Ticketmaster has the Hollywood Bowl in Hollywood and
// setlist.fm has it in Los Angeles. One whose city nobody knows fits when
// every other log of a room with that name is here.
function logsHere(logs: VenueLog[], catalogue: Show[], city: string | null): VenueLog[] {
  if (!city) return logs
  const spots = catalogue.flatMap(s => (s.lat != null && s.lng != null ? [{ lat: s.lat, lng: s.lng }] : []))
  // The same town's name isn't enough (Birmingham) when both places are known.
  const sameTown = (log: VenueLog) => nameKey(log.city ?? '') === nameKey(city)
    && (log.lat == null || log.lng == null || spots.length === 0
      || spots.some(spot => distanceInMiles(spot, { lat: log.lat!, lng: log.lng! }) <= SAME_TOWN_MILES))
  const boards = [
    ...catalogue.map(s => boardCity({ city: s.city, lat: s.lat ?? null, lng: s.lng ?? null })),
    ...logs.filter(sameTown).map(boardCity),
  ]
  const here = new Set(boards.flatMap(board => (board ? [nameKey(board)] : [])))
  const fits = (log: VenueLog) => sameTown(log) || here.has(nameKey(boardCity(log) ?? ''))
  const known = logs.filter(log => log.city)
  const onlyHere = known.length > 0 && known.every(fits)
  return logs.filter(log => (log.city ? fits(log) : onlyHere))
}

// A venue's page. As on an artist's, shows people have logged count too: the
// catalogue only keeps a year, and never has setlist.fm's.
export async function venueHistory(name: string, city: string | null, state: string | null): Promise<ShowHistory & { name: string; city: string; state: string }> {
  const exact = name.trim().replace(/[\\%_]/g, ch => `\\${ch}`)
  const [catalogue, allLogs] = await Promise.all([
    showsAtVenue(name, city, state),
    supabase
      .from('logged_shows')
      .select('user_id, artist_id, artist_name, venue, stage, day, show_date, performance_rating, venue_rating, city, lat, lng')
      .ilike('venue', exact)
      .is('stage', null)
      .limit(1000)
      .then(({ data, error }) => {
        if (error) console.error('venue logs lookup failed:', error.message)
        return (data ?? []) as VenueLog[]
      }),
  ])
  const logs = city ? logsHere(await placed(allLogs), catalogue, city) : allLogs

  // One row per logged show the catalogue doesn't have. A night it has under
  // another id is already listed; that log's rating still counts. An opener's
  // log is the headliner's night, so it's a row only when nothing else is.
  const catalogueIds = new Set(catalogue.map(s => s.id))
  const night = (artist: string, date: string | null) => `${nameKey(artist)}|${date ?? ''}`
  const listedNights = new Set(catalogue.map(s => night(s.artist, s.isoDate)))
  const loggedOnly = new Map<string, ListedShow>()
  const nightsLogged = new Set<string>()
  for (const log of [...logs].sort((a, b) => Number(isOpenerId(a.artist_id)) - Number(isOpenerId(b.artist_id)))) {
    if (catalogueIds.has(nightId(log.artist_id)) || nightsLogged.has(nightId(log.artist_id))) continue
    nightsLogged.add(nightId(log.artist_id))
    if (log.show_date && listedNights.has(night(log.artist_name, log.show_date))) continue
    loggedOnly.set(log.artist_id, { ...listedFromLog(log), city: log.city ?? '', lat: log.lat, lng: log.lng })
  }

  const unphotographed = [...catalogue.filter(s => !s.imageUrl).map(s => s.artist), ...Array.from(loggedOnly.values()).map(s => s.artist)]
  const [photoOf, catalogueRatings] = await Promise.all([
    unphotographed.length > 0 ? getArtistImages(supabase, unphotographed) : Promise.resolve(() => null),
    ratingsForShows(supabase, catalogue.map(s => s.id)),
  ])
  const ratings = { ...tallyRatings(logs), ...catalogueRatings }
  const shows = [
    ...catalogue.map(s => listed(s.imageUrl ? s : { ...s, imageUrl: photoOf(s.artist) })),
    ...Array.from(loggedOnly.values()).map(s => ({ ...s, imageUrl: photoOf(s.artist) })),
  ]

  const first = catalogue[0]
  return {
    name:  first?.venue ?? logs[0]?.venue ?? name.trim(),
    city:  first?.city ?? city ?? '',
    state: first?.state ?? state ?? '',
    ...split(shows),
    ratings,
    // A room is rated once a night, however many of its acts someone logged.
    overall: overallRating({ ...tallyRatings(oneLogPerNight(logs.filter(isRated))), ...catalogueRatings }),
  }
}

// Logs read per Feed search before they're grouped into shows. Plenty for a
// name search; the newest come first, so a very common word loses only the
// oldest shows.
const REVIEWED_SCAN = 500

// The Feed search's first section: shows people have rated whose artist or
// venue matches what was typed, most-rated first, so the reviews (and the
// setlist) are a tap away before anything to log or save. Any show logged at
// all counts - catalogue, setlist.fm, user-added or a festival set - and the
// catalogue fills in the city and photo where it has the show.
export async function reviewedShows(query: string, limit: number): Promise<{ shows: ListedShow[]; ratings: Record<string, ShowRating> }> {
  // .or() reads commas and brackets as syntax; LIKE reads % and _.
  const term = query.replace(/[,()\\%_]/g, ' ').trim()
  if (!term) return { shows: [], ratings: {} }

  const { data, error } = await supabase
    .from('logged_shows')
    .select('artist_id, artist_name, venue, stage, day, show_date, performance_rating, venue_rating')
    // Gaps open for the artist, so a name typed without its comma or "&" is read too.
    .or(`artist_name.ilike.${gapPattern(term) ?? `%${term}%`},venue.ilike.%${term}%`)
    .order('show_date', { ascending: false, nullsFirst: false })
    .limit(REVIEWED_SCAN)
  if (error) {
    console.error('reviewed shows lookup failed:', error.message)
    return { shows: [], ratings: {} }
  }

  // The open gaps also let through names that only have the words in order.
  const has = (value: string | null, part: string) => (value ?? '').toLowerCase().includes(part.toLowerCase())
  const logs = ((data ?? []) as ArtistLog[]).filter(log =>
    has(log.artist_name, term) || has(log.venue, term) || holdsPhrase(log.artist_name, query))
  const ratings = tallyRatings(logs)
  const first = new Map<string, ArtistLog>()
  const rated = new Set(Object.keys(ratings))
  logs.forEach(log => {
    if (!ratings[log.artist_id] || first.has(log.artist_id)) return
    // Found by its venue, a night is one result: the headliner's.
    const named = has(log.artist_name, term) || holdsPhrase(log.artist_name, query)
    if (!named && isOpenerId(log.artist_id) && rated.has(nightId(log.artist_id))) return
    first.set(log.artist_id, log)
  })

  const picked = Array.from(first.values())
    .sort((a, b) => ratings[b.artist_id].count - ratings[a.artist_id].count
      || (b.show_date ?? '').localeCompare(a.show_date ?? ''))
    .slice(0, limit)
  if (picked.length === 0) return { shows: [], ratings: {} }

  const { data: listings } = await supabase
    .from('shows').select('id, artist, venue, city, state, image_url')
    .in('id', picked.map(log => nightId(log.artist_id)))
  const listing = new Map((listings ?? []).map(row => [row.id as string, row]))

  const shows = picked.map(log => {
    const row = listing.get(nightId(log.artist_id))
    const show = listedFromLog(log)
    return row
      ? {
          ...show, venue: row.venue ?? show.venue, city: row.city ?? '', state: row.state ?? '',
          ...(isOpenerId(log.artist_id) ? { headliner: row.artist } : { imageUrl: row.image_url ?? null }),
        }
      : show
  })
  return { shows, ratings: Object.fromEntries(shows.map(s => [s.id, ratings[s.id]])) }
}

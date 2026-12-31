import type { SupabaseClient } from '@supabase/supabase-js'
import { boardCities } from './boardCity'
import { nameKey } from './nameKey'
import { nightId, oneLogPerNight } from './openers'

// Everyone's ratings read as leaderboards (/leaders, Top rated): artists as a
// whole, and venues, rather than one row per show. An artist's place comes
// from every show of theirs anyone has rated, and a venue's from every show
// there. The page ranks artists on Performance stars and venues on Venue
// stars; "both" is their average, which a show's own score is.

export type RankMetric = 'both' | 'performance' | 'venue'

export interface RankScores {
  both:        number
  performance: number
  venue:       number
}

interface Ranked {
  key:     string
  name:    string
  // Distinct shows rated, and ratings across them.
  shows:   number
  count:   number
  scores:  RankScores
  // Every show id (logged_shows.artist_id) behind the row: what its "N shows"
  // and "N ratings" open (components/RankingDetailSheet.tsx), and for an
  // artist, what their battle records are summed over.
  showIds: string[]
}

export type ArtistRanking = Ranked

export interface VenueRanking extends Ranked {
  // The board city (lib/boardCity.ts), as on the Reviewers side: Kia Forum is
  // Los Angeles. Empty when nobody knows.
  city: string
  // The town as the venue's own page knows it (Inglewood, CA), for its link.
  // State is empty when only logs know the place: they don't keep one.
  town: { city: string; state: string }
}

export interface LoggedShowForRanking {
  user_id:            string
  artist_id:          string
  artist_name:        string | null
  venue:              string | null
  stage:              string | null
  performance_rating: number | null
  venue_rating:       number | null
  city:               string | null
  lat:                number | null
  lng:                number | null
}

export const RANKINGS_SELECT = 'user_id, artist_id, artist_name, venue, stage, performance_rating, venue_rating, city, lat, lng'

class Tally {
  performance = 0
  venue = 0
  count = 0
  showIds = new Set<string>()

  add(log: LoggedShowForRanking) {
    this.performance += log.performance_rating!
    this.venue += log.venue_rating!
    this.count += 1
    this.showIds.add(log.artist_id)
  }

  merge(other: Tally) {
    this.performance += other.performance
    this.venue += other.venue
    this.count += other.count
    other.showIds.forEach(id => this.showIds.add(id))
  }

  scores(): RankScores {
    return {
      performance: this.performance / this.count,
      venue:       this.venue / this.count,
      both:        (this.performance + this.venue) / (2 * this.count),
    }
  }
}

function rated(log: LoggedShowForRanking): boolean {
  return log.performance_rating != null && log.venue_rating != null
}

// Highest first on the chosen stars; more ratings break a tie, since five
// people agreeing says more than one.
export function sortRankings<T extends Ranked>(rows: T[], metric: RankMetric): T[] {
  return [...rows].sort((a, b) =>
    b.scores[metric] - a.scores[metric] || b.count - a.count || a.name.localeCompare(b.name))
}

// The board leaves out anything with a single rating: one person's five stars
// says little, and a third of the list used to be exactly that, in A to Z
// order (Dec 2026).
export const MIN_RATINGS = 2

// One row per artist, however many shows of theirs were rated. Names are
// matched loosely (nameKey), so "Charli XCX" and "Charli xcx" are one artist.
export function rankArtists(logs: LoggedShowForRanking[]): ArtistRanking[] {
  const found = new Map<string, { name: string; tally: Tally }>()
  for (const log of logs) {
    if (!rated(log) || !log.artist_name) continue
    const key = nameKey(log.artist_name)
    if (!key) continue
    const artist = found.get(key) ?? { name: log.artist_name, tally: new Tally() }
    artist.tally.add(log)
    found.set(key, artist)
  }
  return Array.from(found.entries()).map(([key, { name, tally }]) => ({
    key, name,
    shows:   tally.showIds.size,
    count:   tally.count,
    scores:  tally.scores(),
    showIds: Array.from(tally.showIds),
  }))
}

export interface ListingPlace {
  venue: string
  city:  string | null
  state: string | null
  lat:   number | null
  lng:   number | null
}

interface VenueTally {
  name:  string
  city:  string
  tally: Tally
  // Every town this room has been filed under, and how often: the Hollywood
  // Bowl is in both Hollywood and Los Angeles. `listed` is one the catalogue
  // uses.
  towns: Map<string, Town>
}

interface Town { city: string; state: string; listed: boolean; count: number }

function mainTown(venue: VenueTally): { city: string; state: string } {
  // The catalogue's town over a log's, however many logs there are: the
  // page's coming shows are the catalogue's, looked up by town.
  const [town] = Array.from(venue.towns.values())
    .sort((a, b) => Number(b.listed) - Number(a.listed) || b.count - a.count)
  return { city: town?.city ?? '', state: town?.state ?? '' }
}

// One row per venue. A venue is its name and its city: nine cities have a
// Fillmore. The place comes from the catalogue (`places`, by show id), or from
// the log for a show the catalogue doesn't have (setlist.fm). A rating whose
// city nobody knows joins the one city that name is known in, or stays a row
// of its own when there are several. Festival sets are left out: a stage
// isn't a venue. Someone who logged the openers too still rates the room once.
export function rankVenues(logs: LoggedShowForRanking[], places: Record<string, ListingPlace>): VenueRanking[] {
  const byName = new Map<string, Map<string, VenueTally>>()
  const cityOf = boardCities()
  for (const log of oneLogPerNight(logs.filter(rated))) {
    if (log.stage || !log.venue?.trim()) continue
    const place = places[nightId(log.artist_id)]
    const name = (place?.venue ?? log.venue).trim()
    const town = (place?.city ?? log.city)?.trim() || ''
    const at = place?.lat != null && place.lng != null ? place : log
    const board = cityOf({ city: town, lat: at.lat, lng: at.lng })
    const city = board ?? town
    const nameK = nameKey(name)
    // A town that shares a listed city's name is kept apart by where it is.
    const cityK = board || !town ? nameKey(city) : `${nameKey(town)}@${Math.round(at.lat ?? 0)},${Math.round(at.lng ?? 0)}`

    const cities = byName.get(nameK) ?? new Map<string, VenueTally>()
    const venue = cities.get(cityK) ?? { name, city, tally: new Tally(), towns: new Map() }
    venue.tally.add(log)
    if (town) {
      const known = venue.towns.get(nameKey(town)) ?? { city: town, state: '', listed: false, count: 0 }
      known.count += 1
      known.listed = known.listed || !!place?.city
      known.state = known.state || place?.state || ''
      venue.towns.set(nameKey(town), known)
    }
    cities.set(cityK, venue)
    byName.set(nameK, cities)
  }

  const rows: VenueRanking[] = []
  byName.forEach((cities, nameK) => {
    const unplaced = cities.get('')
    const placed = Array.from(cities.entries()).filter(([cityK]) => cityK !== '')
    if (unplaced && placed.length === 1) {
      placed[0][1].tally.merge(unplaced.tally)
      cities.delete('')
    }
    cities.forEach((venue, cityK) => rows.push({
      key:     `${nameK}|${cityK}`,
      name:    venue.name,
      city:    venue.city,
      town:    mainTown(venue),
      shows:   venue.tally.showIds.size,
      count:   venue.tally.count,
      scores:  venue.tally.scores(),
      showIds: Array.from(venue.tally.showIds),
    }))
  })
  return rows
}

// PostgREST puts `in` filters in the URL, so ids go up in chunks.
const ID_CHUNK = 100

// Supabase answers at most 1,000 rows a request, so logs come a page at a time.
const PAGE = 1000

// Everyone's logs, or only those by `userIds` (the Following view: you and
// the people you follow), read a chunk of people at a time.
// Null when a read fails: half the ratings would rank as confidently as all
// of them, and none at all would read as nothing rated.
async function readLogs(client: SupabaseClient, userIds?: string[]): Promise<LoggedShowForRanking[] | null> {
  if (!userIds) {
    const all: LoggedShowForRanking[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client
        .from('logged_shows').select(RANKINGS_SELECT).order('id').range(from, from + PAGE - 1)
      if (error) { console.error('[rankings] logged_shows query failed:', error.message); return null }
      all.push(...((data ?? []) as LoggedShowForRanking[]))
      if ((data ?? []).length < PAGE) break
    }
    return all
  }
  const logs: LoggedShowForRanking[] = []
  for (let i = 0; i < userIds.length; i += ID_CHUNK) {
    const { data, error } = await client
      .from('logged_shows').select(RANKINGS_SELECT).in('user_id', userIds.slice(i, i + ID_CHUNK))
    if (error) { console.error('[rankings] logged_shows query failed:', error.message); return null }
    logs.push(...((data ?? []) as LoggedShowForRanking[]))
  }
  return logs
}

// Everything the page needs, read the same way by the server render
// (app/leaders/page.tsx) and the live refresh (LeadersClient). `userIds`
// narrows it to those people's ratings. Null when the ratings can't be read.
export interface Rankings { artists: ArtistRanking[]; venues: VenueRanking[] }

export async function loadRankings(client: SupabaseClient, userIds?: string[]): Promise<Rankings | null> {
  const logs = await readLogs(client, userIds)
  if (!logs) return null

  const ids = Array.from(new Set(logs.filter(l => l.venue && !l.stage).map(l => nightId(l.artist_id))))
  const places: Record<string, ListingPlace> = {}
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data: listings, error: placeError } = await client
      .from('shows')
      .select('id, venue, city, state, lat, lng')
      .in('id', ids.slice(i, i + ID_CHUNK))
    if (placeError) {
      // Venues still rank on the cities their logs carry.
      console.error('[rankings] venue cities lookup failed:', placeError.message)
      break
    }
    for (const row of listings ?? []) places[row.id] = row
  }

  return { artists: rankArtists(logs), venues: rankVenues(logs, places) }
}

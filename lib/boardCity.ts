import { distanceInMiles } from './geo'
import { nameKey } from './nameKey'
import { EXTRA_CITIES, SYNC_CITIES, type SyncCity } from './shows/cities'

// The cities that take in the places around them: Inglewood and Pasadena are
// Los Angeles, Brooklyn is New York. Anywhere farther out keeps its own name
// (Indio).
const METRO_MILES = 30
const METRO_NAMES = new Set([
  'New York, NY', 'Los Angeles, CA', 'San Francisco, CA', 'San Diego, CA', 'Sacramento, CA', 'Chicago, IL',
  'Houston, TX', 'Austin, TX', 'Dallas, TX', 'San Antonio, TX', 'Phoenix, AZ', 'Philadelphia, PA', 'Pittsburgh, PA',
  'Seattle, WA', 'Portland, OR', 'Denver, CO', 'Boston, MA', 'Washington, DC', 'Baltimore, MD', 'Atlanta, GA',
  'Miami, FL', 'Orlando, FL', 'Tampa, FL', 'Nashville, TN', 'New Orleans, LA', 'Detroit, MI', 'Minneapolis, MN',
  'Milwaukee, WI', 'St. Louis, MO', 'Kansas City, MO', 'Indianapolis, IN', 'Columbus, OH', 'Cleveland, OH',
  'Cincinnati, OH', 'Charlotte, NC', 'Raleigh, NC', 'Las Vegas, NV', 'Salt Lake City, UT',
  'Toronto, ON', 'Montreal, QC', 'Vancouver, BC',
])
const METROS = SYNC_CITIES.filter(c => METRO_NAMES.has(`${c.city}, ${c.stateCode}`))

function nearest(cities: SyncCity[], at: { lat: number; lng: number }): SyncCity | null {
  let best: { city: SyncCity; miles: number } | null = null
  for (const city of cities) {
    const miles = distanceInMiles(at, city)
    if (miles <= METRO_MILES && (!best || miles < best.miles)) best = { city, miles }
  }
  return best?.city ?? null
}

export interface LoggedPlace { city: string | null; lat: number | null; lng: number | null }

const LISTED = [...SYNC_CITIES, ...EXTRA_CITIES]

// The board a place belongs to. Null when that's not known, and for a town
// that only shares its name with a listed city somewhere else: Nashville,
// Indiana mustn't land on Nashville's board, and a log keeps no state to tell
// them apart by.
export function boardCity(place: LoggedPlace): string | null {
  const city = place.city?.trim() || null
  const at = place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null
  const named = city ? LISTED.filter(c => nameKey(c.city) === nameKey(city)) : []
  const own = at ? nearest(named, at) : named.length === 1 ? named[0] : null
  // Measured from the town where it's listed: the catalogue has the venue's
  // own spot and setlist.fm the town's, and a room near the edge would
  // otherwise be on two boards.
  const from = own ?? at
  const metro = from ? nearest(METROS, from) : null
  if (metro) return metro.city
  if (!city) return null
  if (own) return new Set(named.map(c => c.stateCode)).size > 1 ? `${own.city}, ${own.stateCode}` : city
  return at && named.length > 0 ? null : city
}

// boardCity for a whole list of logs, keeping every log of one town together:
// a town that isn't listed goes where its first log went.
export function boardCities(): (place: LoggedPlace) => string | null {
  const seen = new Map<string, { at: { lat: number; lng: number }; board: string | null }[]>()
  return place => {
    if (!place.city?.trim() || place.lat == null || place.lng == null) return boardCity(place)
    const at = { lat: place.lat, lng: place.lng }
    const town = seen.get(nameKey(place.city)) ?? []
    const known = town.find(t => distanceInMiles(t.at, at) <= METRO_MILES)
    if (known) return known.board
    const board = boardCity(place)
    seen.set(nameKey(place.city), [...town, { at, board }])
    return board
  }
}

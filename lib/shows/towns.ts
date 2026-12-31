import { distanceInMiles, type Coords, type NamedPlace } from '../geo'
import { nameKey } from '../nameKey'
import { SYNC_CITIES } from './cities'
import { findCities } from './repository'
import { CITY_NICKNAMES, STATE_NAMES, nicknameOf } from './searchTerms'
import townList from './townList.json'

// Server only: the list is about 200 KB. Nothing a browser loads may import it.
//
// Every US and Canadian town of over 5,000 people, so someone in Santa Monica,
// which has no shows of its own, can still see what's on around it. It only
// ever centres a search. Where a log or a hand-added show is placed
// (lib/shows/locate.ts, /api/shows/submit) stays with findCities, because a
// loose match there would be saved. Made by scripts/build-town-list.mjs.

interface Town extends NamedPlace { key: string }

const TOWNS: Town[] = (townList as string[]).map(row => {
  const [city, state, lat, lng] = row.split('|')
  return { city, state, lat: Number(lat), lng: Number(lng), key: townKey(city) }
})

const TWO_WORD_STATES: Record<string, string> = {
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', 'rhode island': 'RI', 'south carolina': 'SC',
  'south dakota': 'SD', 'west virginia': 'WV', 'washington': 'WA', 'district of columbia': 'DC',
  'british columbia': 'BC', 'new brunswick': 'NB', 'nova scotia': 'NS',
  'newfoundland and labrador': 'NL', 'newfoundland': 'NL', 'prince edward island': 'PE',
  'yukon': 'YT', 'northwest territories': 'NT', 'nunavut': 'NU',
}
const STATES: Record<string, string> = { ...STATE_NAMES, ...TWO_WORD_STATES }
const CODES = new Set(Object.values(STATES))

// "St. Louis", "Saint Louis" and "St Louis" are one place, as are
// "Saint-Jérôme" and "saint jerome", and New York with and without its City.
function townKey(name: string): string {
  return nameKey(name).replace(/[.']/g, '').replace(/-/g, ' ').replace(/^(saint|st) /, 'st ').replace(/\s+/g, ' ').trim().replace(/^new york city$/, 'new york')
}

const stateCode = (text: string): string | null => {
  const key = nameKey(text).replace(/\./g, '')
  const code = key.toUpperCase()
  return CODES.has(code) ? code : STATES[key] ?? null
}

// `odd` marks words after a comma that name no state ("tyler, the creator").
interface Typed { name: string; state: string | null; odd?: boolean }

// What someone may have meant, likeliest first: the whole text as a name, then
// the text with a state taken off its end ("santa monica ca", "portland
// maine"). A state after a comma is only ever a state.
function readings(input: string): Typed[] {
  const [before, ...rest] = input.split(',')
  if (rest.length) {
    const after = rest.join(' ').trim()
    const state = after ? stateCode(after) : null
    return [{ name: before.trim(), state, odd: after !== '' && !state }]
  }
  const words = input.trim().split(/\s+/)
  const all: Typed[] = [{ name: words.join(' '), state: null }]
  for (let n = 1; n <= 3 && n < words.length; n++) {
    const state = stateCode(words.slice(-n).join(' '))
    if (state) all.push({ name: words.slice(0, -n).join(' '), state })
  }
  return all
}

const LIMIT = 6
const placeKey = (p: { city: string; state: string }) => `${townKey(p.city)}|${p.state.trim().toUpperCase()}`
const METROS = new Map<string, Coords>(SYNC_CITIES.map(m => [placeKey({ city: m.city, state: m.stateCode }), { lat: m.lat, lng: m.lng }]))

async function placesFor({ name, state }: Typed): Promise<NamedPlace[]> {
  const typed = townKey(name)
  if (typed.length < 2) return []

  const towns = TOWNS.filter(t => t.key.startsWith(typed) && (!state || t.state === state))
  const listed = new Map(towns.map(t => [placeKey(t), t]))

  const found = new Map<string, NamedPlace>()
  for (const place of await findCities(state ? `${name}, ${state}` : name)) {
    const key = placeKey(place)
    if (found.has(key)) continue
    // A small town's rows can carry the point of the big city near it (a venue
    // Ticketmaster sent no location for), so the list knows better where it is.
    const town = METROS.get(key) ?? listed.get(key)
    found.set(key, { ...place, city: place.city.trim(), ...(town ? { lat: town.lat, lng: town.lng } : {}) })
  }
  // The catalogue's come first, busiest first, then the rest, biggest first.
  for (const { city, state: region, lat, lng, key } of towns) {
    const id = `${key}|${region}`
    if (!found.has(id)) found.set(id, { city, state: region, lat, lng })
  }

  // A name typed in full goes above the longer ones that start with it.
  const places = Array.from(found.values())
  const exact = places.filter(p => townKey(p.city) === typed)
  const longer = places.filter(p => townKey(p.city) !== typed)
  return [...exact, ...longer]
}

// The places a typed city could mean, for the city picker.
export async function findPlaces(input: string): Promise<NamedPlace[]> {
  // "LA" is Los Angeles before it's the start of Las Vegas.
  const nickname = nicknameOf(input)
  const meant = nickname
    ? (await placesFor({ name: CITY_NICKNAMES[nickname].cities[0], state: CITY_NICKNAMES[nickname].state })).slice(0, 1)
    : []
  for (const typed of readings(input)) {
    const places = await placesFor(typed)
    if (places.length) {
      return [...meant, ...places.filter(p => !meant.some(m => placeKey(m) === placeKey(p)))].slice(0, LIMIT)
    }
  }
  return meant
}

// The one town a search names in full ("santa monica", "santa monica ca"), or
// null. Half a name is not enough: a search box is mostly artists. Of several
// towns with the name it's the one nearest `home`, or else the likeliest.
export async function namedTown(input: string, home: Coords | null): Promise<NamedPlace | null> {
  for (const typed of readings(input)) {
    if (typed.odd) continue
    const named = (await placesFor(typed)).filter(p => townKey(p.city) === townKey(typed.name))
    if (home) named.sort((a, b) => distanceInMiles(home, a) - distanceInMiles(home, b))
    if (named.length) return named[0]
  }
  return null
}

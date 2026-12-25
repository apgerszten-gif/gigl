// A best guess at a genre for a show nothing classifies, so that no show drops
// out of the Upcoming tab's genre filter. Ticketmaster's own classification
// comes first (genre.ts); this is for the rest: much of Ticketmaster, every
// venue-website, festival and hand-added show.
//
// Server only: genreGuesses.json is a few hundred KB.

import type { GenreId } from './genre'
import guesses from './genreGuesses.json'

// Made once from the catalogue as it stood in December 2026: a genre per act
// (guessed from the name and where it plays, or what another of its rows said),
// and each venue's commonest genre. Acts that arrive later go by the rules
// below.
function index(groups: Record<string, string[]>): Map<string, GenreId> {
  const map = new Map<string, GenreId>()
  for (const [genre, names] of Object.entries(groups)) {
    for (const name of names) map.set(name, genre as GenreId)
  }
  return map
}
const ACTS = index(guesses.acts)
const VENUE_USUAL = index(guesses.venues)

export function guessKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

// What the sync's choice of emoji (lib/ticketmaster.ts) says about rows stored
// before their genre was. 🎤 and 🎵 could be several things, so they're not here.
const EMOJI: Record<string, GenreId> = {
  '🎸': 'rock', '🤘': 'rock', '💃': 'latin', '🎶': 'rnb-soul', '🎧': 'electronic',
  '🤠': 'country-folk', '🪕': 'country-folk', '🎷': 'jazz-blues', '🎻': 'classical', '🌴': 'other',
}

export function emojiGenre(emoji: string | null | undefined): GenreId | null {
  return (emoji && EMOJI[emoji]) || null
}

// Words in the listing's own title, tried in this order.
const TITLE_WORDS: [RegExp, GenreId][] = [
  [/\b(comedy|comedian|trivia|bingo|market|yoga)\b/, 'other'],
  [/\b(jazz|blues|big band)\b/, 'jazz-blues'],
  [/\b(symphony|orchestra|philharmonic|opera|chamber music|string quartet|mozart|beethoven|vivaldi)\b/, 'classical'],
  [/\b(bluegrass|country|honky[- ]?tonk|americana|folk)\b/, 'country-folk'],
  [/\b(reggaeton|perreo|latin|salsa|cumbia|bachata)\b/, 'latin'],
  [/\b(hip[- ]?hop|rap)\b/, 'hip-hop'],
  [/\b(r&b|rnb|soul|funk|motown|gospel)\b/, 'rnb-soul'],
  [/\b(dj|rave|techno|house music|disco|edm)\b/, 'electronic'],
  [/\b(metal|punk|hardcore|rock)\b/, 'rock'],
  [/\b(indie|emo)\b/, 'indie-alt'],
  [/\bpop\b(?!-)/, 'pop'],
]

export function actGuess(artist: string): GenreId | null {
  return ACTS.get(guessKey(artist)) ?? null
}

export function venueKey(venue: string, city: string): string {
  return `${guessKey(venue)}|${guessKey(city)}`
}

interface GuessInput {
  artist: string
  venue:  string
  city:   string
  // The venue list's own word on a room it knows (lib/venues/list.ts).
  usual?: GenreId | null
}

export function guessGenre({ artist, venue, city, usual }: GuessInput): GenreId {
  const known = actGuess(artist)
  if (known) return known
  const title = guessKey(artist)
  const word = TITLE_WORDS.find(([re]) => re.test(title))
  return word?.[1] ?? usual ?? VENUE_USUAL.get(venueKey(venue, city)) ?? 'other'
}

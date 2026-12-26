// Gigl is for live music, and both Ticketmaster's music search and venues' own
// calendars carry comedy, theatre, sport and ticket add-ons too. Those are
// kept out of the catalogue here.
//
// Server only, like genreGuesses.json.

import listed from './nonMusicTitles.json'
import { guessKey, venueKey } from './guessGenre'

// Titles read one by one in December 2026 and found not to be music. A
// `title|venue|city` entry is for a name that is only that in one place.
const LISTED = new Set<string>(Object.values(listed as Record<string, string[]>).flat())

// A listing is filed under its headliner, but some are mixed bills: a comic
// with a band, a race weekend with headline concerts, a film with its score
// played live. A support act named here keeps the whole listing.
const MUSIC_GUESTS = new Set([
  'aaron watson', 'after 7', 'alesso', 'backstreet boys', 'ben folds', 'big daddy kane',
  'calgary philharmonic orchestra', 'charlotte symphony orchestra', 'chris pureka',
  'colorado symphony orchestra', 'crash adams', 'disclosure', 'dropkick murphys', 'emerson drive',
  "fox n' vead", 'gannon fremin & ccrev', 'high june', 'insane clown posse', 'jacob collier',
  'joey fatone', 'justina valentine', 'marc rebillet', 'maroon 5', "michel'le", 'montell jordan',
  'patrick watson', 'post malone', 'sean paul', 'tasha cobbs leonard', 'team dresch',
  'that mexican ot', 'the prophec', 'two friends', 'tyler halverson', 'waxahatchee', 'yasiin bey',
])

interface Listing {
  artist:   string
  venue:    string
  city:     string
  support?: string[] | null
}

// Stored support lists can hold empty entries.
const hasMusicGuest = ({ support }: Listing) => !!support?.some(act => !!act && MUSIC_GUESTS.has(guessKey(act)))

export function isListedNonMusic(show: Listing): boolean {
  if (hasMusicGuest(show)) return false
  const title = guessKey(show.artist)
  return LISTED.has(title) || LISTED.has(`${title}|${venueKey(show.venue, show.city)}`)
}

// For listings that arrive later. Narrow on purpose: a band dropped by a
// broad word is worse than a stray listing.
const NOT_MUSIC_TITLE = /\bpremium (level )?(seating|seats)\b|\bwait ?list\b|\bseason tickets?\b|\bgift cards?\b|\bevent ticket not included\b|\bparking (pass|only)\b|\barena suites\b|\bsuite rentals?\b|\bstand[- ]?up comedy\b|\bcomedy (night|showcase|open mic|hour)\b|\b(trivia|bingo) night\b|\bbingo loco\b|\bmagic show\b/i

export function looksNonMusic(show: Listing): boolean {
  return !hasMusicGuest(show) && NOT_MUSIC_TITLE.test(show.artist)
}

export function isNotMusic(show: Listing): boolean {
  return isListedNonMusic(show) || looksNonMusic(show)
}

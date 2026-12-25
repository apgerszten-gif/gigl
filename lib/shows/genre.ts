// The seven genres the Upcoming tab's Filters sheet offers, and the mapping
// from Ticketmaster's own classification into them.
//
// Ticketmaster names a genre and a sub-genre per event ("Rock" / "Indie Rock",
// "Dance/Electronic" / "House", "R&B" / "Soul"). Gigl's buckets are coarser
// and a little different: Indie / Alt is its own bucket, and Latin wins over
// Pop for a "Latin Pop" night. Anything that fits none of them (country, jazz,
// classical, folk, reggae, world, ...) stays null: those shows still list,
// they just drop out while a genre chip is on. Festival lineups and
// hand-added shows carry no classification at all. A venue-website show takes
// the room's genre when lib/venues/list.ts gives it one, else the genre
// Ticketmaster has for the same act (lib/venues/sync.ts).
//
// Stored in `shows.genre` by the nightly syncs (lib/shows/repository.ts).

export const GENRES = [
  { id: 'electronic', label: 'Electronic' },
  { id: 'hip-hop',    label: 'Hip-Hop / Rap' },
  { id: 'rock',       label: 'Rock' },
  { id: 'indie-alt',  label: 'Indie / Alt' },
  { id: 'pop',        label: 'Pop' },
  { id: 'latin',      label: 'Latin' },
  { id: 'rnb-soul',   label: 'R&B / Soul' },
] as const

export type GenreId = (typeof GENRES)[number]['id']

const GENRE_IDS = new Set<string>(GENRES.map(g => g.id))

export function isGenreId(value: string): value is GenreId {
  return GENRE_IDS.has(value)
}

export function genreLabel(id: string): string {
  return GENRES.find(g => g.id === id)?.label ?? id
}

// The order matters: a more specific bucket is tried before the broad ones,
// so "Latin Pop" is Latin, "Alternative Rock" and "Indie Pop" are Indie / Alt,
// and "Hip-Hop/Rap" is never read as Pop.
export function genreFromClassification(genre?: string | null, subGenre?: string | null): GenreId | null {
  const g = (genre ?? '').toLowerCase()
  const s = (subGenre ?? '').toLowerCase()
  const either = (re: RegExp) => re.test(g) || re.test(s)

  if (either(/latin|reggaeton|salsa|cumbia|bachata|banda|norte[nñ]o/)) return 'latin'
  if (either(/indie|alternative|shoegaze|dream pop|post-punk/)) return 'indie-alt'
  if (either(/electronic|dance|edm|house|techno|trance|dubstep|drum ?(and|&|n) ?bass|electro/)) return 'electronic'
  if (either(/hip[- ]?hop|\brap\b|trap/)) return 'hip-hop'
  if (either(/r&b|rnb|\bsoul\b|neo-soul|funk/)) return 'rnb-soul'
  if (/rock|metal|punk|hard ?core/.test(g) || /rock|metal|punk|hard ?core/.test(s)) return 'rock'
  if (/\bpop\b/.test(g) || /\bpop\b/.test(s)) return 'pop'
  return null
}

// Reads the `genre` query parameter of /api/shows/search: a comma-separated
// list of ids. Unknown ids are dropped, so a stale link can't ask for a
// bucket that doesn't exist.
export function readGenres(params: URLSearchParams): GenreId[] {
  return Array.from(new Set(
    params.getAll('genre').flatMap(v => v.split(',')).map(v => v.trim()).filter(isGenreId),
  ))
}

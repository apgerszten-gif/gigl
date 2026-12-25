// The genres a show can have, the chips the Upcoming tab's Filters sheet
// offers for them, and the mapping from Ticketmaster's own classification.
//
// Ticketmaster names a genre and a sub-genre per event ("Rock" / "Indie Rock",
// "Dance/Electronic" / "House", "R&B" / "Soul"). Gigl's buckets are coarser
// and a little different: Indie / Alt is its own bucket, and Latin wins over
// Pop for a "Latin Pop" night.
//
// Every show has one, so a genre chip never hides a show for want of a label.
// Where the classification says nothing, the syncs take a best guess
// (guessGenre.ts, and lib/venues/sync.ts for venue-website shows).
//
// Stored in `shows.genre` (lib/shows/repository.ts).

export const GENRES = [
  { id: 'electronic', label: 'Electronic' },
  { id: 'hip-hop',    label: 'Hip-Hop / Rap' },
  { id: 'rock',       label: 'Rock' },
  { id: 'indie-alt',  label: 'Indie / Alt' },
  { id: 'pop',        label: 'Pop' },
  { id: 'latin',      label: 'Latin' },
  { id: 'rnb-soul',   label: 'R&B / Soul' },
  { id: 'country-folk', label: 'Country / Folk' },
  { id: 'jazz-blues', label: 'Jazz / Blues' },
  { id: 'classical',  label: 'Classical' },
  { id: 'other',      label: 'Other' },
] as const

export type GenreId = (typeof GENRES)[number]['id']

// What the Filters sheet shows: fewer chips than genres, so they fit two lines
// on a small phone. Shows keep their own genre, so these can be regrouped
// without touching the data. `other` has no chip.
export const GENRE_CHIPS: { label: string; ids: GenreId[] }[] = [
  { label: 'Rock / Indie',     ids: ['rock', 'indie-alt'] },
  { label: 'Pop',              ids: ['pop'] },
  { label: 'Hip-Hop / R&B',    ids: ['hip-hop', 'rnb-soul'] },
  { label: 'Electronic',       ids: ['electronic'] },
  { label: 'Country',          ids: ['country-folk'] },
  { label: 'Jazz / Classical', ids: ['jazz-blues', 'classical'] },
  { label: 'Latin',            ids: ['latin'] },
]

// The chips a set of picked genres has switched on, for the line that says
// what's applied.
export function chipLabels(picked: GenreId[]): string[] {
  return GENRE_CHIPS.filter(c => c.ids.every(id => picked.includes(id))).map(c => c.label)
}

const GENRE_IDS = new Set<string>(GENRES.map(g => g.id))

export function isGenreId(value: string): value is GenreId {
  return GENRE_IDS.has(value)
}

// The order matters: a more specific bucket is tried before the broad ones,
// so "Latin Pop" is Latin, "Alternative Rock" and "Indie Pop" are Indie / Alt,
// and "Hip-Hop/Rap" is never read as Pop.
export function genreFromClassification(genre?: string | null, subGenre?: string | null): GenreId | null {
  const g = (genre ?? '').toLowerCase()
  const s = (subGenre ?? '').toLowerCase()
  const either = (re: RegExp) => re.test(g) || re.test(s)

  if (either(/latin|reggaeton|salsa|cumbia|bachata|banda|norte[nñ]o/)) return 'latin'
  // Named outright as the genre, ahead of a sub-genre like "Country Pop".
  if (/^(country|folk)$/.test(g)) return 'country-folk'
  if (/^(jazz|blues)$/.test(g)) return 'jazz-blues'
  if (g === 'classical') return 'classical'
  if (either(/indie|alternative|shoegaze|dream pop|post-punk/)) return 'indie-alt'
  if (either(/electronic|dance|edm|house|techno|trance|dubstep|drum ?(and|&|n) ?bass|electro/)) return 'electronic'
  if (either(/hip[- ]?hop|\brap\b|trap/)) return 'hip-hop'
  if (either(/r&b|rnb|rhythm (and|&) blues|\bsoul\b|neo-soul|funk/)) return 'rnb-soul'
  // "Pop" / "Pop Rock" is pop.
  if (g === 'pop') return 'pop'
  if (/rock|metal|punk|hard ?core/.test(g) || /rock|metal|punk|hard ?core/.test(s)) return 'rock'
  if (/\bpop\b/.test(g) || /\bpop\b/.test(s)) return 'pop'
  if (either(/jazz|blues|swing|big band/)) return 'jazz-blues'
  if (either(/country|folk|bluegrass|americana/)) return 'country-folk'
  if (either(/classical|opera|orchestra|symphon|choral|chamber/)) return 'classical'
  if (either(/reggae|world|comedy|children|spoken word|magic|variety/)) return 'other'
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

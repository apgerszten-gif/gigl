// The shareable Wrapped card for Instagram stories: what goes on it, how that
// travels in the image's address, and how it's read back. Types and plain
// functions only, so the phone and the image route (app/api/wrapped/card)
// both import it.
//
// Nothing is stored: the card is drawn from the address each time, and the
// address carries only what's printed on it (artists, venues, dates,
// their own star ratings),
// never a location or an account.

export interface ShareCardShow {
  // YYYY-MM-DD, for the tape date.
  date:   string
  artist: string
  venue:  string
  // Their own rating of the show, out of 5 (drawn as stars), when rated.
  stars:  number | null
  // The artist's photo, from artist_images: Ticketmaster's CDN or Gigl's own
  // storage. Anything else is dropped, so the card route never fetches an
  // address someone typed into the link.
  image?: string | null
}

export interface ShareCardData {
  // Up to MAX_SHOWS, newest first.
  shows: ShareCardShow[]
  // Top artists they haven't seen live, in Wrapped's order: listed dimmed
  // under the shows, so the card isn't just one or two names.
  rest:  string[]
}

export const MAX_SHOWS = 4
export const MAX_REST = 9
const MAX_TEXT = 60

export const SHARE_LINK = 'https://www.gigl.space'

const GIGL_STORAGE = 'djjqrjljgwnvwwzbbevp.supabase.co'

function photo(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 300) return null
  try {
    const u = new URL(value)
    const allowed = u.hostname === GIGL_STORAGE || u.hostname.endsWith('.ticketm.net')
    return u.protocol === 'https:' && allowed ? u.toString() : null
  } catch {
    return null
  }
}

const clean = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : ''

export function shareCardUrl(data: ShareCardData): string {
  return `/api/wrapped/card?d=${encodeURIComponent(JSON.stringify(data))}`
}

// Reads the address back into a card, dropping anything that isn't the shape
// above. Null when there's nothing to draw.
export function readShareCard(raw: string | null): ShareCardData | null {
  if (!raw || raw.length > 4000) return null
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return null }
  const input = parsed as Partial<ShareCardData> | null
  if (!input || typeof input !== 'object') return null

  const shows = (Array.isArray(input.shows) ? input.shows : []).slice(0, MAX_SHOWS).flatMap(show => {
    const artist = clean(show?.artist)
    const date = typeof show?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(show.date) ? show.date : ''
    if (!artist) return []
    const stars = typeof show?.stars === 'number' && show.stars >= 0.5 && show.stars <= 5 ? show.stars : null
    return [{ date, artist, venue: clean(show?.venue), stars, image: photo(show?.image) }]
  })
  const rest = (Array.isArray(input.rest) ? input.rest : []).slice(0, MAX_REST).map(clean).filter(Boolean)

  if (shows.length === 0 && rest.length === 0) return null
  return { shows, rest }
}

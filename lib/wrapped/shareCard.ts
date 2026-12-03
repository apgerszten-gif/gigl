// The shareable Wrapped card for Instagram stories: what goes on it, how that
// travels in the image's address, and how it's read back. Types and plain
// functions only, so the phone and the image route (app/api/wrapped/card)
// both import it.
//
// Nothing is stored: the card is drawn from the address each time, and the
// address carries only what's printed on it (artists, venues, dates, ranks),
// never a location or an account.

export type ShareCardKind = 'seen' | 'top'

export interface ShareCardShow {
  // YYYY-MM-DD, for the tape date.
  date:   string
  artist: string
  venue:  string
  // Place on their Wrapped, when the act is one of their top artists.
  rank:   number | null
}

export interface ShareCardArtist {
  artist: string
  // Seen at a show they logged here, or one they saved; otherwise nothing.
  status: 'live' | 'going' | ''
}

export interface ShareCardData {
  // How many of their top artists they've seen live.
  total: number
  // Up to MAX_SHOWS, newest first.
  shows: ShareCardShow[]
  // Up to MAX_TOP, in Wrapped's order.
  top:   ShareCardArtist[]
  // Top artists they haven't seen live, in Wrapped's order: listed dimmed
  // under the shows on the "seen" card so it isn't just one or two names.
  rest:  string[]
}

export const MAX_SHOWS = 4
export const MAX_TOP = 5
export const MAX_REST = 8
const MAX_TEXT = 60

export const SHARE_LINK = 'https://www.gigl.space'

const clean = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : ''

export function shareCardUrl(kind: ShareCardKind, data: ShareCardData): string {
  return `/api/wrapped/card?kind=${kind}&d=${encodeURIComponent(JSON.stringify(data))}`
}

// Reads the address back into a card, dropping anything that isn't the shape
// above. Null when there's nothing to draw.
export function readShareCard(kind: string | null, raw: string | null): { kind: ShareCardKind; data: ShareCardData } | null {
  if (kind !== 'seen' && kind !== 'top') return null
  if (!raw || raw.length > 4000) return null
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return null }
  const input = parsed as Partial<ShareCardData> | null
  if (!input || typeof input !== 'object') return null

  const shows = (Array.isArray(input.shows) ? input.shows : []).slice(0, MAX_SHOWS).flatMap(show => {
    const artist = clean(show?.artist)
    const date = typeof show?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(show.date) ? show.date : ''
    if (!artist) return []
    const rank = typeof show?.rank === 'number' && show.rank >= 1 && show.rank <= 99 ? Math.round(show.rank) : null
    return [{ date, artist, venue: clean(show?.venue), rank }]
  })
  const top = (Array.isArray(input.top) ? input.top : []).slice(0, MAX_TOP).flatMap(entry => {
    const artist = clean(entry?.artist)
    if (!artist) return []
    const status: ShareCardArtist['status'] = entry?.status === 'live' || entry?.status === 'going' ? entry.status : ''
    return [{ artist, status }]
  })
  const rest = (Array.isArray(input.rest) ? input.rest : []).slice(0, MAX_REST).map(clean).filter(Boolean)
  const total = typeof input.total === 'number' && input.total >= 0 && input.total <= 99 ? Math.round(input.total) : shows.length

  if (kind === 'seen' && shows.length === 0) return null
  if (kind === 'top' && top.length === 0) return null
  return { kind, data: { total, shows, top, rest } }
}

import type { SupabaseClient } from '@supabase/supabase-js'
import { boardCities } from './boardCity'
import { nameKey } from './nameKey'
import { nightId } from './openers'

// Top reviewers (/leaders): who has reviewed the most shows in words, ever.
// A log with stars and no words doesn't count. The same reviews make every
// board, everywhere, one city or one venue, so switching boards reads nothing.

export interface Review {
  userId: string
  // The night: reviewing the openers too is still one show reviewed.
  showId: string
  // Likes from anyone but the reviewer.
  hearts: number
  at:     string
  // Null when nobody knows where the show was: such a review still counts
  // everywhere and at its venue.
  city:   string | null
  venue:  string | null
}

export interface Person { username: string; avatarUrl: string | null }

export interface ReviewerData {
  reviews: Review[]
  people:  Record<string, Person>
}

export type Board =
  | { kind: 'everywhere' }
  | { kind: 'city';  city: string }
  | { kind: 'venue'; venue: string; city: string | null }

export interface RankedReviewer extends Person {
  userId: string
  rank:   number
  count:  number
}

// ── Boards ───────────────────────────────────────────────────────────────────

// Which board the address asks for, and back again (/leaders?venue=…&city=…).
export function boardFromParams(get: (key: string) => string | null): Board {
  const city = get('city')?.trim() || null
  const venue = get('venue')?.trim() || null
  return venue ? { kind: 'venue', venue, city } : city ? { kind: 'city', city } : { kind: 'everywhere' }
}

function onBoard(review: Review, board: Board): boolean {
  if (board.kind === 'everywhere') return true
  if (board.kind === 'city') return review.city != null && nameKey(review.city) === nameKey(board.city)
  return review.venue != null
    && nameKey(review.venue) === nameKey(board.venue)
    && nameKey(review.city ?? '') === nameKey(board.city ?? '')
}

// Most shows reviewed first. A tie shares its rank (1, 2, 3, 3, 3, 6); within
// one, the most hearts from other people go first, then whoever got to that
// many reviews first.
export function rankReviewers({ reviews, people }: ReviewerData, board: Board): RankedReviewer[] {
  const tally = new Map<string, { shows: Set<string>; hearts: number; last: string }>()
  for (const review of reviews) {
    if (!people[review.userId] || !onBoard(review, board)) continue
    const entry = tally.get(review.userId) ?? { shows: new Set<string>(), hearts: 0, last: '' }
    entry.shows.add(review.showId)
    entry.hearts += review.hearts
    if (review.at > entry.last) entry.last = review.at
    tally.set(review.userId, entry)
  }

  const sorted = Array.from(tally.entries())
    .map(([userId, t]) => ({ ...people[userId], userId, count: t.shows.size, hearts: t.hearts, last: t.last }))
    .sort((a, b) => b.count - a.count || b.hearts - a.hearts || a.last.localeCompare(b.last) || a.username.localeCompare(b.username))

  return sorted.map(({ userId, username, avatarUrl, count }) => ({
    userId, username, avatarUrl, count,
    rank: sorted.findIndex(other => other.count === count) + 1,
  }))
}

export interface BoardOption { board: Exclude<Board, { kind: 'everywhere' }>; count: number }

// Every city and venue with a review, busiest first.
export function boardOptions(reviews: Review[]): { cities: BoardOption[]; venues: BoardOption[] } {
  const cities = new Map<string, BoardOption>()
  const venues = new Map<string, BoardOption>()
  const counted = new Set<string>()
  const add = (map: Map<string, BoardOption>, key: string, board: BoardOption['board'], once: string) => {
    if (counted.has(`${board.kind}|${key}|${once}`)) return
    counted.add(`${board.kind}|${key}|${once}`)
    const option = map.get(key) ?? { board, count: 0 }
    option.count += 1
    map.set(key, option)
  }
  for (const { city, venue, userId, showId } of reviews) {
    const once = `${userId}|${showId}`
    if (city) add(cities, nameKey(city), { kind: 'city', city }, once)
    if (venue) add(venues, `${nameKey(venue)}|${nameKey(city ?? '')}`, { kind: 'venue', venue, city }, once)
  }
  const busiest = (map: Map<string, BoardOption>) =>
    Array.from(map.values()).sort((a, b) => b.count - a.count || boardName(a.board).localeCompare(boardName(b.board)))
  return { cities: busiest(cities), venues: busiest(venues) }
}

export function boardName(board: Board): string {
  return board.kind === 'everywhere' ? 'Everywhere' : board.kind === 'city' ? board.city : board.venue
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13
  return `${n}${teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

// What reviewing more shows would do for someone: "1 more review ties 6th".
export function nextStep(ranked: RankedReviewer[], userId: string): string {
  const me = ranked.find(r => r.userId === userId)
  if (!me) return ranked.length === 0 ? '1st is open' : '1 review gets you on the board'
  if (me.rank === 1) {
    const tied = ranked.some(r => r.userId !== userId && r.rank === 1)
    return tied ? '1 more review takes 1st' : 'You’re in the lead'
  }
  // `ranked` runs high to low, so the last one above is the next to catch.
  const above = ranked.filter(r => r.count > me.count)
  const target = above[above.length - 1]
  const more = target.count - me.count
  return `${more} more ${more === 1 ? 'review ties' : 'reviews tie'} ${ordinal(target.rank)}`
}

// ── Reading ──────────────────────────────────────────────────────────────────

// Supabase answers at most 1,000 rows a request, so anything that grows is
// read a page at a time, in a fixed order.
const PAGE = 1000
const ID_CHUNK = 100

interface ReviewLog {
  id: string; user_id: string; artist_id: string; created_at: string
  venue: string | null; stage: string | null; city: string | null; lat: number | null; lng: number | null
}

// Null when a read fails, which must not look like an empty board. Read with
// the viewer's session, it leaves out anyone blocked either way (the read
// policy on logged_shows).
export async function loadReviewers(client: SupabaseClient): Promise<ReviewerData | null> {
  const logs: ReviewLog[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('logged_shows')
      .select('id, user_id, artist_id, created_at, venue, stage, city, lat, lng')
      .filter('review', 'match', '\\S')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) { console.error('[leaders] reviews query failed:', error.message); return null }
    logs.push(...((data ?? []) as ReviewLog[]))
    if ((data ?? []).length < PAGE) break
  }

  const author = new Map(logs.map(l => [l.id, l.user_id]))
  const hearts = new Map<string, number>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('show_likes').select('logged_show_id, user_id').order('id').range(from, from + PAGE - 1)
    // Hearts only settle ties, so the board stands without them.
    if (error) { console.error('[leaders] hearts query failed:', error.message); break }
    for (const like of data ?? []) {
      if (author.has(like.logged_show_id) && author.get(like.logged_show_id) !== like.user_id) {
        hearts.set(like.logged_show_id, (hearts.get(like.logged_show_id) ?? 0) + 1)
      }
    }
    if ((data ?? []).length < PAGE) break
  }

  const people: Record<string, Person> = {}
  const ids = Array.from(new Set(logs.map(l => l.user_id)))
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await client
      .from('profiles').select('id, username, avatar_url').in('id', ids.slice(i, i + ID_CHUNK))
    if (error) { console.error('[leaders] profiles query failed:', error.message); return null }
    for (const p of data ?? []) if (p.username) people[p.id] = { username: p.username, avatarUrl: p.avatar_url }
  }

  // Not a venue: a festival set's `stage`.
  const cityOf = boardCities()
  const reviews: Review[] = logs.map(l => ({
    userId: l.user_id, showId: nightId(l.artist_id), hearts: hearts.get(l.id) ?? 0, at: l.created_at,
    city: cityOf(l), venue: l.stage ? null : l.venue?.trim() || null,
  }))

  // A log with no city joins the one city its venue is known in, or keeps a
  // board of its own when there are several (nine cities have a Fillmore).
  const citiesOf = new Map<string, Map<string, string>>()
  for (const { venue, city } of reviews) {
    if (!venue || !city) continue
    const known = citiesOf.get(nameKey(venue)) ?? new Map<string, string>()
    known.set(nameKey(city), city)
    citiesOf.set(nameKey(venue), known)
  }
  for (const [i, review] of Array.from(reviews.entries())) {
    // One with a town but no board is known to be somewhere else.
    if (!review.venue || review.city || logs[i].city?.trim()) continue
    const known = Array.from(citiesOf.get(nameKey(review.venue))?.values() ?? [])
    if (known.length === 1) review.city = known[0]
  }

  return { reviews, people }
}

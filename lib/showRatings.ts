import type { SupabaseClient } from '@supabase/supabase-js'
import { computeShowScore, isRated } from './rating'

// What Gigl's own logs say about a show: the average of everyone's star
// rating (out of 5) and how many people gave one. `performance` is the
// Performance stars alone, for an artist's own average.
export interface ShowRating {
  score:       number
  performance: number
  count:       number
  // Set on an artist's page for a night they opened: the logs rate the
  // headliner's set, so they stay on the row and out of the artist's totals.
  headliners?: boolean
}

export interface RatedLog {
  artist_id:          string
  performance_rating: number | null
  venue_rating:       number | null
}

// Show id (logged_shows.artist_id) -> its rating. Logs missing Performance
// or Venue are left out, the same as everywhere a score is shown.
export function tallyRatings(logs: RatedLog[]): Record<string, ShowRating> {
  const sums: Record<string, { total: number; performance: number; count: number }> = {}
  for (const log of logs) {
    if (!isRated(log)) continue
    const entry = (sums[log.artist_id] ??= { total: 0, performance: 0, count: 0 })
    entry.total += computeShowScore(log.performance_rating!, log.venue_rating!)
    entry.performance += log.performance_rating!
    entry.count += 1
  }
  const ratings: Record<string, ShowRating> = {}
  for (const [id, { total, performance, count }] of Object.entries(sums)) {
    ratings[id] = { score: total / count, performance: performance / count, count }
  }
  return ratings
}

// Every log's score counts once, so a show ten people rated weighs ten times
// one that a single person did.
export function overallRating(ratings: Record<string, ShowRating>): ShowRating | null {
  let total = 0
  let performance = 0
  let count = 0
  for (const rating of Object.values(ratings)) {
    if (rating.headliners) continue
    total += rating.score * rating.count
    performance += rating.performance * rating.count
    count += rating.count
  }
  return count > 0 ? { score: total / count, performance: performance / count, count } : null
}

// PostgREST puts `in` filters in the URL, so ids go up in chunks.
const ID_CHUNK = 100

// Ratings for the given catalogue ids, read without a session: like the other
// server-rendered pages, these count every log, blocked or not.
export async function ratingsForShows(client: SupabaseClient, ids: string[]): Promise<Record<string, ShowRating>> {
  const unique = Array.from(new Set(ids))
  const logs: RatedLog[] = []
  for (let i = 0; i < unique.length; i += ID_CHUNK) {
    const { data, error } = await client
      .from('logged_shows')
      .select('artist_id, performance_rating, venue_rating')
      .in('artist_id', unique.slice(i, i + ID_CHUNK))
    if (error) {
      // Ratings only decorate the list; it still works without them.
      console.error('show ratings lookup failed:', error.message)
      break
    }
    logs.push(...(data ?? []))
  }
  return tallyRatings(logs)
}

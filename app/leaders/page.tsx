import type { Metadata } from 'next'
import { LeadersClient } from '@/components/LeadersClient'
import { fetchArtistImagesByKey } from '@/lib/artistImages'
import { loadReviewers, type Board } from '@/lib/leaders'
import { markInvocation, timeMark } from '@/lib/queryTiming'
import { MIN_ARTIST_RATINGS, defaultRankMetric, isRankMetric, loadRankings } from '@/lib/rankings'
import { supabase } from '@/lib/supabase'

// Read and ranked here at request time, so the page arrives with its boards
// rather than a spinner. Everything on it is public; what depends on who's
// looking (your own place, people you've blocked) is LeadersClient's.
//
// Both lines are needed. Without the first, Next would build this once and
// serve that copy until the next deploy. The first alone still keeps every
// Supabase read inside it in the Data Cache forever (Next 14.2): Rankings,
// this page's earlier self, went on listing logs deleted weeks before.
export const dynamic = 'force-dynamic'
export const fetchCache = 'default-no-store'

export const metadata: Metadata = { title: 'Leaders · Gigl' }

type Param = string | string[] | undefined
const one = (value: Param) => (Array.isArray(value) ? value[0] : value)?.trim() || null

export default async function LeadersPage({ searchParams }: { searchParams: Record<string, Param> }) {
  const pageStart = Date.now()
  const { cold } = markInvocation()
  console.log(`[perf] leaders:page start cold=${cold}`)

  const [reviewers, { artists }] = await Promise.all([loadReviewers(supabase), loadRankings(supabase)])
  const images = await fetchArtistImagesByKey(supabase, artists.filter(a => a.count >= MIN_ARTIST_RATINGS).map(a => a.key))
  timeMark('leaders:page total', pageStart)

  const city = one(searchParams.city)
  const venue = one(searchParams.venue)
  const by = one(searchParams.by)
  const board: Board = venue ? { kind: 'venue', venue, city } : city ? { kind: 'city', city } : { kind: 'everywhere' }

  return (
    <LeadersClient
      initialView={one(searchParams.view) === 'artists' ? 'artists' : 'reviewers'}
      initialBoard={board}
      initialMetric={isRankMetric(by) ? by : defaultRankMetric('artists')}
      initialReviewers={reviewers}
      initialRankings={artists}
      artistImages={images}
    />
  )
}

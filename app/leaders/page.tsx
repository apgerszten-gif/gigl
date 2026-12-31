import type { Metadata } from 'next'
import { LeadersClient } from '@/components/LeadersClient'
import { fetchArtistImagesByKey } from '@/lib/artistImages'
import { loadReviewers } from '@/lib/leaders'
import { markInvocation, timeMark } from '@/lib/queryTiming'
import { MIN_RATINGS, loadRankings } from '@/lib/rankings'
import { supabase } from '@/lib/supabase'

// Both sides, whichever the address asks for (LeadersClient reads that).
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

export default async function LeadersPage() {
  const pageStart = Date.now()
  const { cold } = markInvocation()
  console.log(`[perf] leaders:page start cold=${cold}`)

  const [reviewers, rankings] = await Promise.all([loadReviewers(supabase), loadRankings(supabase)])
  const images = await fetchArtistImagesByKey(supabase, (rankings?.artists ?? []).filter(a => a.count >= MIN_RATINGS).map(a => a.key))
  timeMark('leaders:page total', pageStart)

  return (
    <LeadersClient
      initialReviewers={reviewers}
      initialRankings={rankings}
      artistImages={images}
    />
  )
}

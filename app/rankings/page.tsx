import { supabase } from '@/lib/supabase'
import { defaultRankMetric, isRankMetric, loadRankings } from '@/lib/rankings'
import { RankingsClient } from '@/components/RankingsClient'
import { markInvocation, timeMark } from '@/lib/queryTiming'

// Server component: the leaderboard read has no per-user filter (RLS already
// allows public select on logged_shows), so it's fetched and ranked here at
// request time instead of client-side behind a loading spinner. The search
// and what the stars rank on stay in RankingsClient, since they're
// interactive. The page is artists ranked on everyone's ratings, and nothing
// else: an older link's ?view=venues or ?filter=following opens the same.
//
// This route has no dynamic segment, so without this Next.js would prerender
// it once at build time and serve that frozen snapshot to every visitor
// until the next deploy — force per-request rendering since the underlying
// data changes as soon as anyone logs a show.
export const dynamic = 'force-dynamic'
// force-dynamic only re-renders the page. In Next 14.2 the Supabase reads
// inside it were still kept in the Data Cache forever, so Rankings went on
// listing logs deleted weeks earlier (the retired email accounts' Lollapalooza
// and Outside Lands sets) and missed every rating made since.
export const fetchCache = 'default-no-store'

interface Props { searchParams: { by?: string | string[] } }

export default async function RankingsPage({ searchParams }: Props) {
  const pageStart = Date.now()
  const { cold } = markInvocation()
  console.log(`[perf] rankings:page start cold=${cold}`)

  const rankings = await loadRankings(supabase)
  timeMark('rankings:page total', pageStart)

  const by = Array.isArray(searchParams.by) ? searchParams.by[0] : searchParams.by
  return (
    <RankingsClient
      initial={rankings.artists}
      initialMetric={isRankMetric(by) ? by : defaultRankMetric('artists')}
    />
  )
}

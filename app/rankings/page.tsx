import { redirect } from 'next/navigation'
import { isRankMetric } from '@/lib/rankings'

// Rankings is the Artists side of Leaders now. Links people have shared, and
// home-screen shortcuts, still open it.
//
// Pages that say "see app/rankings/page.tsx" for why they need both
// force-dynamic and fetchCache: that note is in app/leaders/page.tsx now.
export default function RankingsPage({ searchParams }: { searchParams: { by?: string | string[] } }) {
  const by = Array.isArray(searchParams.by) ? searchParams.by[0] : searchParams.by
  redirect(isRankMetric(by) ? `/leaders?view=artists&by=${by}` : '/leaders?view=artists')
}

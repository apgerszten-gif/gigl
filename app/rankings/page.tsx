import { redirect } from 'next/navigation'

// Rankings is the Top rated side of Leaders now. Links people have shared, and
// home-screen shortcuts, still open it.
//
// Pages that say "see app/rankings/page.tsx" for why they need both
// force-dynamic and fetchCache: that note is in app/leaders/page.tsx now.
export default function RankingsPage({ searchParams }: { searchParams: { view?: string | string[] } }) {
  const view = Array.isArray(searchParams.view) ? searchParams.view[0] : searchParams.view
  redirect(view === 'venues' ? '/leaders?view=venues' : '/leaders?view=artists')
}

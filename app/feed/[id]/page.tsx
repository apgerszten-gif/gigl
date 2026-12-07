import type { Metadata } from 'next'
import { supabase } from '@/lib/supabase'
import { generateMetadata as reviewMetadata } from '../../r/[username]/[showId]/page'
import { OpenOnFeed } from './OpenOnFeed'

// /feed/<log id> - one review, the link a Feed card's text icon sends
// (textReview in lib/share.ts). This server half writes the same link
// preview as the review's own page (/r/<handle>/<show id>); the page itself
// goes straight on to the Feed with that review open over it (?review=).

export const dynamic = 'force-dynamic'
export const fetchCache = 'default-no-store'

interface Props {
  params: { id: string }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { data: log } = await supabase
    .from('logged_shows')
    .select('user_id, artist_id')
    .eq('id', decodeURIComponent(params.id))
    .maybeSingle()
  if (!log) return { title: 'Gigl' }
  const { data: profile } = await supabase.from('profiles').select('username').eq('id', log.user_id).maybeSingle()
  if (!profile?.username) return { title: 'Gigl' }
  return reviewMetadata({
    params: { username: encodeURIComponent(profile.username), showId: encodeURIComponent(log.artist_id) },
    searchParams: {},
  })
}

export default function FeedReviewPage({ params }: Props) {
  return <OpenOnFeed id={decodeURIComponent(params.id)} />
}

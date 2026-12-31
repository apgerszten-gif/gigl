import { supabase } from '@/lib/supabase'
import { notFound } from 'next/navigation'
import { PeopleListPage } from '@/components/PeopleList'

// Read fresh on every visit: Next 14 would otherwise keep the first answer
// to every Supabase read here forever (see app/rankings/page.tsx).
export const fetchCache = 'default-no-store'

export default async function FollowingPage({ params }: { params: { username: string } }) {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, username, display_name')
    .eq('username', params.username)
    .maybeSingle()

  if (profileError) {
    return <PeopleListPage title="Following" backHref={`/u/${params.username}`} people={null} emptyText="" />
  }
  if (!profile) notFound()

  const { data: followRows, error: followsError } = await supabase.from('follows').select('following_id').eq('follower_id', profile.id)
  const ids = (followRows ?? []).map(r => r.following_id)

  // Null, from either read, means it failed rather than that there's nobody.
  const people = followsError
    ? null
    : ids.length > 0
      ? (await supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', ids)).data
      : []

  return (
    <PeopleListPage
      title={`${profile.display_name || `@${profile.username}`} follows`}
      backHref={`/u/${profile.username}`}
      people={people}
      emptyText="Not following anyone yet"
    />
  )
}

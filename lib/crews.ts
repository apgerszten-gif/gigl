import type { SupabaseClient } from '@supabase/supabase-js'

// The "crew" on a show listed under "Going to" on a public profile: who else is
// going who follows, and is followed by, the profile's owner. Nothing is stored
// for it. A crew is read out of saved_shows through get_show_crews() (end of
// supabase-schema.sql) and joining is saving the show to your own list
// (lib/savedShows.ts), so a crew can't be out of step with the saved shows.
// Takes the client so the server page passes its own and nothing here pulls in
// the browser one.

export interface CrewMember {
  user_id:      string
  username:     string
  display_name: string | null
  avatar_url:   string | null
}

// Show id -> the people going with the profile's owner. Null when the read
// fails (including before the SQL has been run), so a caller keeps what it had.
export async function loadShowCrews(client: SupabaseClient, profileId: string): Promise<Record<string, CrewMember[]> | null> {
  const { data, error } = await client.rpc('get_show_crews', { profile_id: profileId })
  if (error) {
    console.error('show crews failed:', error.message)
    return null
  }
  const crews: Record<string, CrewMember[]> = {}
  for (const row of (data ?? []) as (CrewMember & { show_id: string })[]) {
    const { show_id, ...member } = row
    ;(crews[show_id] ??= []).push(member)
  }
  return crews
}

// Whether two people follow each other. Only mutual followers can join each
// other's shows, the way only mutuals appear in each other's crews.
export async function loadMutualFollow(client: SupabaseClient, viewerId: string, otherId: string): Promise<boolean> {
  const { data, error } = await client.from('follows').select('follower_id, following_id')
    .or(`and(follower_id.eq.${viewerId},following_id.eq.${otherId}),and(follower_id.eq.${otherId},following_id.eq.${viewerId})`)
  if (error) throw new Error(error.message)
  return (data ?? []).length === 2
}

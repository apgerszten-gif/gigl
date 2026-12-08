import type { SupabaseClient } from '@supabase/supabase-js'

// The upcoming saved shows on a person's public profile (/u/<name>).
// saved_shows itself is owner-only, so a visitor reads them through
// get_public_saved_shows() (end of supabase-schema.sql), which returns only
// what the page draws. Takes the client so the server page passes its own and
// nothing here pulls in the browser one.

export interface PublicSavedShow {
  id:        string
  show_id:   string
  artist:    string
  venue:     string
  city:      string
  state:     string
  show_date: string
  image_url: string | null
}

// Empty when the person has nothing coming up, or the SQL hasn't been run yet:
// a profile is never worth failing over this section, so an error is logged
// and read as "none".
export async function loadPublicSavedShows(client: SupabaseClient, profileId: string): Promise<PublicSavedShow[]> {
  const { data, error } = await client.rpc('get_public_saved_shows', { profile_id: profileId })
  if (error) {
    console.error('public saved shows failed:', error.message)
    return []
  }
  return (data ?? []) as PublicSavedShow[]
}

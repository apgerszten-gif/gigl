'use client'

import { createClient } from '@/lib/supabase/client'
import { discardPendingLogForArtist, waitForPendingFlush } from '@/lib/pendingLogs'

// Deletes one of your own logs, everywhere it can be edited from (Update log,
// the editor on You, and the Wrapped and photo finder log sheets). Goes
// through the server, because a log that took part in a battle can't be
// deleted from the browser: its matchups block it and people can't remove
// those (lib/moderation.ts).
//
// Resolves to an error message to show, or null once it's gone. Already gone
// counts as gone. After it, nothing local brings it back: a queued save for
// the show is dropped (and any sync already running is let finish first, so
// it can't write the log back) and the Feed's and You's remembered cards are
// cleared.
export async function deleteLog(userId: string, logId: string, artistId: string): Promise<string | null> {
  // Before asking the server, so a save still queued can't land after it.
  discardPendingLogForArtist(userId, artistId)
  await waitForPendingFlush()

  const supabase = createClient()
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch('/api/logs/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ id: logId }),
    })
    if (!res.ok && res.status !== 404) {
      const body = await res.json().catch(() => ({}))
      return body.error ?? "Couldn't delete it. Try again in a minute."
    }
  } catch {
    return "Couldn't reach Gigl. Check your connection and try again."
  }

  forgetCachedCards(userId)
  return null
}

// A log found by its show rather than its id, for screens that only know the
// show (the Wrapped and photo finder log sheets). One that only exists in the
// queue, not saved yet, just has that dropped.
export async function deleteLogForShow(userId: string, artistId: string): Promise<string | null> {
  discardPendingLogForArtist(userId, artistId)
  await waitForPendingFlush()
  const { data, error } = await createClient().from('logged_shows').select('id').eq('user_id', userId).eq('artist_id', artistId).maybeSingle()
  if (error) return "Couldn't reach Gigl. Check your connection and try again."
  if (!data) { forgetCachedCards(userId); return null }
  return deleteLog(userId, data.id, artistId)
}

function forgetCachedCards(userId: string): void {
  try {
    localStorage.removeItem('gigl_feed_cache')
    localStorage.removeItem(`gigl_profile_cache:${userId}`)
  } catch { /* nothing cached */ }
}

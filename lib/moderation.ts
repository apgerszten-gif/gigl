import { supabaseAdmin } from './supabaseAdmin'

// Taking a log down, from /admin's latest logs or from a report. Permanent.
//
// Likes, reactions, comments and highlight tags go with it (their foreign
// keys cascade). Battle matchups don't cascade, so any the log was part of
// are removed first, or the delete would fail on them.
//
// Returns false when the log was already gone.
export async function removeLog(id: string): Promise<boolean> {
  const admin = supabaseAdmin()
  const { error: matchupError } = await admin.from('matchups').delete().or(`winner_id.eq.${id},loser_id.eq.${id}`)
  if (matchupError) throw new Error(`removing matchups failed: ${matchupError.message}`)

  const { data, error } = await admin.from('logged_shows').delete().eq('id', id).select('id')
  if (error) throw new Error(`removing the log failed: ${error.message}`)
  return !!data && data.length > 0
}

// Someone deleting their own log (from Update log, You, or the Wrapped and
// photo finder log sheets). The same removal, but only when the log is
// theirs: the id comes from the browser, and this runs with the service role,
// so it checks the owner itself.
//
// Also takes the log's photos and videos out of storage, as the privacy page
// says deleting a log does, and ends a saved-show reminder for the show so
// "How was it?" doesn't come back for a log they just deleted. Files are only
// removed from the owner's own folder, never from a path taken from media_urls
// (see lib/accountDeletion.ts: a log's owner can point those at any file).
//
// Returns false when there's no such log of theirs, e.g. it was already gone.
export async function removeOwnLog(userId: string, id: string): Promise<boolean> {
  const admin = supabaseAdmin()
  const { data, error } = await admin.from('logged_shows').select('id, artist_id, photo_url, media_urls').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`looking up the log failed: ${error.message}`)
  if (!data) return false

  const removed = await removeLog(id)

  // The log is gone; what's left is tidying, which must not turn a delete
  // that worked into an error.
  try {
    const urls = [data.photo_url, ...((data.media_urls as string[] | null) ?? [])].filter((u): u is string => typeof u === 'string')
    const paths = Array.from(new Set(urls.map(u => ownFilePath(u, userId)).filter((p): p is string => !!p)))
    if (paths.length > 0) {
      const { error: storageError } = await admin.storage.from(MEDIA_BUCKET).remove(paths)
      if (storageError) console.error('removing a deleted log\'s files failed:', storageError.message)
    }
    const { error: reminderError } = await admin.from('saved_shows').update({ dismissed_at: new Date().toISOString() })
      .eq('user_id', userId).eq('show_id', data.artist_id).is('dismissed_at', null)
    if (reminderError) console.error('ending the saved-show reminder failed:', reminderError.message)
  } catch (err) {
    console.error('tidying up after a deleted log failed:', err)
  }
  return removed
}

const MEDIA_BUCKET = 'show-photos'

// The storage path of a public show-photos URL, only when it sits in that
// person's own folder.
function ownFilePath(url: string, userId: string): string | null {
  const marker = `/storage/v1/object/public/${MEDIA_BUCKET}/`
  const at = url.indexOf(marker)
  if (at < 0) return null
  const path = decodeURIComponent(url.slice(at + marker.length).split('?')[0])
  return path.startsWith(`${userId}/`) && !path.includes('..') ? path : null
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

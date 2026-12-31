import { supabaseAdmin } from './supabaseAdmin'

// Taking a log down, from /admin's latest logs or from a report. Permanent.
//
// Likes, reactions, comments and highlight tags go with it (their foreign
// keys cascade). Battle matchups don't cascade, so any the log was part of
// are removed first, or the delete would fail on them. Its photos and videos
// come out of storage too: their links are public, so one left behind could
// still be opened by anyone who had it.
//
// Returns false when the log was already gone.
export async function removeLog(id: string): Promise<boolean> {
  const admin = supabaseAdmin()
  const { data: log, error: readError } = await admin
    .from('logged_shows').select('user_id, photo_url, media_urls').eq('id', id).maybeSingle()
  if (readError) throw new Error(`looking up the log failed: ${readError.message}`)
  if (!log) return false

  const { error: matchupError } = await admin.from('matchups').delete().or(`winner_id.eq.${id},loser_id.eq.${id}`)
  if (matchupError) throw new Error(`removing matchups failed: ${matchupError.message}`)

  const { data, error } = await admin.from('logged_shows').delete().eq('id', id).select('id')
  if (error) throw new Error(`removing the log failed: ${error.message}`)
  if (!data || data.length === 0) return false

  // The log is gone; a file that won't go mustn't turn that into an error.
  await removeLogFiles(log.user_id, [log.photo_url, ...((log.media_urls as string[] | null) ?? [])])
    .catch(err => console.error('removing a deleted log\'s files failed:', err))
  return true
}

// A deleted log's files, only from its owner's own folder and never from a
// path taken from media_urls as it stands (see lib/accountDeletion.ts: a
// log's owner can point those at any file). A file another of their logs
// shows as well stays.
async function removeLogFiles(ownerId: string, urls: (string | null)[]): Promise<void> {
  const pathsIn = (list: (string | null)[]) =>
    list.map(u => (typeof u === 'string' ? ownFilePath(u, ownerId) : null)).filter((p): p is string => !!p)
  const paths = Array.from(new Set(pathsIn(urls)))
  if (paths.length === 0) return

  const admin = supabaseAdmin()
  const { data: others, error: othersError } = await admin
    .from('logged_shows').select('photo_url, media_urls').eq('user_id', ownerId)
  if (othersError) throw new Error(othersError.message)
  const kept = new Set((others ?? []).flatMap(l => pathsIn([l.photo_url, ...((l.media_urls as string[] | null) ?? [])])))

  const unused = paths.filter(p => !kept.has(p))
  if (unused.length === 0) return
  const { error } = await admin.storage.from(MEDIA_BUCKET).remove(unused)
  if (error) throw new Error(error.message)
}

// Someone deleting their own log (from Update log, You, or the Wrapped and
// photo finder log sheets). The same removal, but only when the log is
// theirs: the id comes from the browser, and this runs with the service role,
// so it checks the owner itself.
//
// Also ends a saved-show reminder for the show, so "How was it?" doesn't come
// back for a log they just deleted.
//
// Returns false when there's no such log of theirs, e.g. it was already gone.
export async function removeOwnLog(userId: string, id: string): Promise<boolean> {
  const admin = supabaseAdmin()
  const { data, error } = await admin.from('logged_shows').select('id, artist_id').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`looking up the log failed: ${error.message}`)
  if (!data) return false

  const removed = await removeLog(id)

  // The log is gone; what's left is tidying, which must not turn a delete
  // that worked into an error.
  try {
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
  // The oldest logs hold the path alone.
  if (at < 0 && url.includes('://')) return null
  const path = decodeURIComponent(url.slice(at < 0 ? 0 : at + marker.length).split('?')[0])
  return path.startsWith(`${userId}/`) && !path.includes('..') ? path : null
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

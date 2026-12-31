// Where "Edit" on one of your own logs goes: the log screen (/log-show),
// which finds your existing log for that show and opens it as "Update log",
// with its ratings, review, photos and tags all editable. Used by the Edit
// buttons on You (timeline and ranked) and on your own cards in the Feed.
//
// `returnTo` is where saving lands: back where you tapped Edit, rather than
// on the "Logged" screen meant for a new log. The log screen only follows the
// paths it knows (see app/log-show/page.tsx).
//
// logThisShowHref is the same screen for someone else's log: "+ Log this show"
// on their Feed card starts your own log of it, and `poster` is offered under
// "Went with" there, never tagged unasked. It has no returnTo, so saving ends
// on the "Logged" screen like any new log.
export interface EditableLog {
  artist_id:   string
  artist_name: string
  stage?:      string | null
  day?:        string | null
  venue?:      string | null
  show_date?:  string | null
}

export function editLogHref(log: EditableLog, returnTo?: '/feed' | '/profile'): string {
  const params = new URLSearchParams({
    artistId:   log.artist_id,
    artistName: log.artist_name,
    ...(log.stage ? { stage: log.stage } : {}),
    ...(log.day ? { day: log.day } : {}),
    ...(log.venue ? { venue: log.venue } : {}),
    ...(log.show_date ? { showDate: log.show_date } : {}),
    ...(returnTo ? { returnTo } : {}),
  })
  return `/log-show?${params.toString()}`
}

export function logThisShowHref(log: EditableLog, poster: string | null): string {
  return editLogHref(log) + (poster ? `&with=${encodeURIComponent(poster)}` : '')
}

import { supabaseAdmin } from './supabaseAdmin'
import { reviewLink } from './reviewLink'
import { dayBefore, dayOf } from './adminStatsBuild'

// The morning-after review text: "How was Geese last night? Rate it here".
// Gigl works out who is due one and writes it; one of the team sends it from
// their own phone, a tap per person, on /admin/texts. Nothing here sends
// anything. Server-only (service role).
//
// Who is due one: a show from the last three nights (Pacific) that its owner
// saved with a phone account, so with consent recorded in text_opt_in_at; that
// hasn't been texted, skipped, logged, dismissed, rescheduled or cancelled; whose owner hasn't been marked "Don't text again".
//
//   saved_shows.review_texted_at    when its text was sent, or SKIPPED_AT
//   profiles.review_texts_off_at    they replied STOP: no more of these

const NIGHTS_ON_LIST = 3

// How long someone stays under Texted: a STOP can come back days later, and
// that row is where it's acted on.
const TEXTED_DAYS = 7

// "Skip this show" settles a show without a text. It's kept in the column that
// already means "don't ask about this one again", as a time no text could
// have been sent at, so it needs no column of its own.
const SKIPPED_AT = '1970-01-01T00:00:00.000Z'

// Same rule as lib/savedShows.ts: a Ticketmaster listing the sync stopped
// seeing this long before its date was probably cancelled.
const CANCELLED_AFTER_DAYS = 3

interface Person {
  userId:    string
  name:      string
  avatarUrl: string | null
  artist:    string
  venue:     string
  // Other shows the same text covers.
  more:      number
  // The saved shows it covers, newest first.
  showIds:   string[]
}

export interface DueText extends Person {
  night:   string // the show's date, YYYY-MM-DD
  label:   string // "Last night", or the weekday
  phone:   string // E.164
  message: string
}

export interface SentText extends Person {
  // Whether Undo would put them back on the list. Not once they've rated it
  // or it's more than three nights ago.
  canUndo: boolean
}

export interface ReviewTexts { due: DueText[]; texted: SentText[] }

interface SavedRow {
  id: string; user_id: string; show_id: string; artist: string; venue: string
  show_date: string; text_opt_in_at: string | null; dismissed_at: string | null; review_texted_at: string | null
}

interface ProfileRow {
  id: string; username: string | null; display_name: string | null; avatar_url: string | null; review_texts_off_at: string | null
}

const SAVED_COLUMNS = 'id, user_id, show_id, artist, venue, show_date, text_opt_in_at, dismissed_at, review_texted_at'

function daysBetween(fromIso: string, toIso: string): number {
  return (Date.parse(toIso.slice(0, 10)) - Date.parse(fromIso.slice(0, 10))) / 86_400_000
}

const weekday = (day: string) =>
  new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))

// RegExp(), not a literal: the build target is too old for the u flag in one.
const NAME = new RegExp("^\\p{L}[\\p{L}'’-]+$", 'u')

// The first name to greet someone by, or null when the profile doesn't give
// one: no display name, a handle in its place, or a first word that isn't a name.
function firstName(profile: ProfileRow): string | null {
  const full = (profile.display_name ?? '').trim()
  if (!full || full.toLowerCase() === (profile.username ?? '').toLowerCase()) return null
  const first = full.split(/\s+/)[0]
  if (!NAME.test(first)) return null
  return first[0].toUpperCase() + first.slice(1)
}

async function senderName(userId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin()
    .from('profiles').select('display_name').eq('id', userId).maybeSingle()
  if (error) throw new Error(`reading the sender's name failed: ${error.message}`)
  return (data?.display_name ?? '').trim().split(/\s+/)[0] || null
}

function rows<T>(what: string, { data, error }: { data: unknown; error: { message: string } | null }): T[] {
  // Never carry on without one of these: each is a reason not to text someone.
  if (error) throw new Error(`reading ${what} failed: ${error.message}`)
  return (data ?? []) as T[]
}

export async function loadReviewTexts(senderId: string): Promise<ReviewTexts> {
  const db = supabaseAdmin()
  const lastNight = dayBefore(dayOf(new Date()))
  let firstNight = lastNight
  for (let i = 1; i < NIGHTS_ON_LIST; i++) firstNight = dayBefore(firstNight)
  const textedSince = new Date(Date.now() - TEXTED_DAYS * 86_400_000).toISOString()

  const [waiting, texted] = await Promise.all([
    db.from('saved_shows').select(SAVED_COLUMNS)
      .is('review_texted_at', null)
      .is('dismissed_at', null)
      .not('text_opt_in_at', 'is', null)
      .gte('show_date', firstNight)
      .lte('show_date', lastNight)
      .then(res => rows<SavedRow>('saved shows', res)),
    db.from('saved_shows').select(SAVED_COLUMNS)
      .gte('review_texted_at', textedSince)
      .then(res => rows<SavedRow>('texted shows', res)),
  ])
  const all = [...waiting, ...texted]
  if (all.length === 0) return { due: [], texted: [] }

  const showIds = Array.from(new Set(all.map(s => s.show_id)))
  const userIds = Array.from(new Set(all.map(s => s.user_id)))
  const [logged, listings, profiles, accounts, sender] = await Promise.all([
    db.from('logged_shows').select('user_id, artist_id').in('artist_id', showIds).in('user_id', userIds)
      .then(res => rows<{ user_id: string; artist_id: string }>('logs', res)),
    db.from('shows').select('id, show_date, last_seen_at').in('id', showIds)
      .then(res => rows<{ id: string; show_date: string | null; last_seen_at: string | null }>('the catalogue', res)),
    db.from('profiles').select('id, username, display_name, avatar_url, review_texts_off_at').in('id', userIds)
      .then(res => rows<ProfileRow>('profiles', res)),
    db.rpc('admin_users').in('id', userIds)
      .then(res => rows<{ id: string; phone: string | null }>('phone numbers', res)),
    senderName(senderId),
  ])
  const loggedPairs = new Set(logged.map(l => `${l.user_id}|${l.artist_id}`))
  const listing = new Map(listings.map(l => [l.id, l]))
  const profile = new Map(profiles.map(p => [p.id, p]))
  const phone = new Map(accounts.filter(a => a.phone).map(a => [a.id, a.phone!.startsWith('+') ? a.phone! : `+${a.phone}`]))

  const canAsk = (s: SavedRow) => {
    if (!s.text_opt_in_at || s.dismissed_at || s.show_date < firstNight || s.show_date > lastNight) return false
    if (loggedPairs.has(`${s.user_id}|${s.show_id}`)) return false
    const show = listing.get(s.show_id)
    // Rescheduled. The saved row, and the date its link logs, only move once
    // its owner opens the app (loadSavedShows), so there's no right thing to
    // ask until then.
    if (show?.show_date && show.show_date !== s.show_date) return false
    if (!s.show_id.startsWith('tm-')) return true
    // The syncs delete a show Ticketmaster says is cancelled, and keep past
    // ones for a year, so a missing row this soon after was cancelled too.
    return !!show && !(show.last_seen_at && daysBetween(show.last_seen_at, s.show_date) > CANCELLED_AFTER_DAYS)
  }

  // Someone with several shows gets one text, about the most recent.
  function group(list: SavedRow[]): Map<string, SavedRow[]> {
    const byUser = new Map<string, SavedRow[]>()
    for (const s of [...list].sort((a, b) => b.show_date.localeCompare(a.show_date) || a.artist.localeCompare(b.artist))) {
      const p = profile.get(s.user_id)
      if (!p || p.review_texts_off_at || !phone.has(s.user_id)) continue
      byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s])
    }
    return byUser
  }
  function person(userId: string, shows: SavedRow[]): Person {
    const p = profile.get(userId)!
    return {
      userId,
      name:      p.display_name?.trim() || (p.username ? `@${p.username}` : 'No name yet'),
      avatarUrl: p.avatar_url,
      artist:    shows[0].artist,
      venue:     shows[0].venue,
      more:      shows.length - 1,
      showIds:   shows.map(s => s.id),
    }
  }

  const due = Array.from(group(waiting.filter(canAsk)).entries()).map(([userId, shows]): DueText => {
    const night = shows[0].show_date
    const isLastNight = night === lastNight
    const first = firstName(profile.get(userId)!)
    const hello = `Hey${first ? ` ${first}` : ''}, it's ${sender ? `${sender} from Gigl` : 'Gigl'}.`
    const link = reviewLink(shows[0].id)
    return {
      ...person(userId, shows),
      night,
      label:   isLastNight ? 'Last night' : weekday(night),
      phone:   phone.get(userId)!,
      message: `${hello} How was ${shows[0].artist} ${isLastNight ? 'last night' : `on ${weekday(night)}`}? Rate it here: ${link}`,
    }
  })
  due.sort((a, b) => b.night.localeCompare(a.night) || a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name))

  const sent = Array.from(group(texted).entries()).map(([userId, shows]) => {
    // Their latest text. Every show one text covered carries the same time.
    const at = shows.reduce((latest, s) => (Date.parse(s.review_texted_at!) > Date.parse(latest) ? s.review_texted_at! : latest), shows[0].review_texted_at!)
    const covered = shows.filter(s => s.review_texted_at === at)
    return { at, text: { ...person(userId, covered), canUndo: covered.some(canAsk) } as SentText }
  })
  sent.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

  return { due, texted: sent.map(s => s.text) }
}

async function settle(ids: string[], at: string): Promise<void> {
  // Only shows still waiting, so a repeat of the same tap changes nothing.
  const { error } = await supabaseAdmin()
    .from('saved_shows').update({ review_texted_at: at }).in('id', ids).is('review_texted_at', null)
  if (error) throw new Error(error.message)
}

export const markTexted = (ids: string[]) => settle(ids, new Date().toISOString())
export const skipShows = (ids: string[]) => settle(ids, SKIPPED_AT)

export async function undoTexted(ids: string[]): Promise<void> {
  const { error } = await supabaseAdmin().from('saved_shows').update({ review_texted_at: null }).in('id', ids)
  if (error) throw new Error(error.message)
}

export async function stopTexting(userId: string): Promise<void> {
  const { error } = await supabaseAdmin()
    .from('profiles').update({ review_texts_off_at: new Date().toISOString() }).eq('id', userId)
  if (error) throw new Error(error.message)
}

import type { SupabaseClient } from '@supabase/supabase-js'
import { nameKey } from './nameKey'

// Openers get their own logs. The catalogue has one row per night, under its
// headliner, so an opener's log carries that row's id with the act on the end:
//
//   tm-G5dIZ_4fT1TgR               The Strokes
//   tm-G5dIZ_4fT1TgR.opener-beach-house   Beach House, the same night
//
// Everything that has to tell the two apart, or put a night back together,
// goes through this file. There is no row in `shows` for an opener's id: look
// the night up by nightId(). The marker is picked to survive every place an id
// goes: storage refuses "~", /artist/<id> loses ":", and "-" and "_" are
// already in ids.

const MARK = '.opener-'
const SLUG_MAX = 60

// A short stand-in for what a slug can't hold.
function hash(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

// a-z, 0-9 and hyphens. A name that loses letters on the way (another script,
// all symbols, very long) gets its hash too, so two such acts on one bill
// can't share an id and overwrite each other.
function actSlug(name: string): string {
  const key = nameKey(name)
  const slug = key.replace(/&/g, ' and ').replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const lossy = !slug || slug.length > SLUG_MAX || /[^\x00-\x7f]/.test(key)
  return lossy ? [slug.slice(0, SLUG_MAX).replace(/-+$/, ''), hash(key)].filter(Boolean).join('-') : slug
}

// The night an id belongs to: the headliner's own id, whichever act it's for.
export function nightId(showId: string): string {
  const at = showId.lastIndexOf(MARK)
  return at > 0 ? showId.slice(0, at) : showId
}

export function isOpenerId(showId: string): boolean {
  return nightId(showId) !== showId
}

// `showId` may be the headliner's id or another opener's from that night.
export function openerId(showId: string, act: string): string {
  return `${nightId(showId)}${MARK}${actSlug(act)}`
}

// A listed night as one of its support acts' own show. The photo is dropped:
// a listing's is of its headliner.
export function asOpener<T extends { id: string; artist: string; support?: string[]; imageUrl: string | null }>(
  show: T, act: string,
): T & { headliner: string } {
  return { ...show, id: openerId(show.id, act), artist: act, support: undefined, imageUrl: null, headliner: show.artist }
}

// The support act a search named, when it named neither the headliner nor the
// place: "beach house" is after Beach House, not The Strokes they opened for.
export function searchedAct(show: { artist: string; support?: string[]; venue: string; city: string }, query: string): string | null {
  const typed = nameKey(query)
  if (typed.length < 3) return null
  if ([show.artist, show.venue, show.city].some(name => nameKey(name).includes(typed))) return null
  const acts = (show.support ?? []).filter(act => nameKey(act).includes(typed))
  return acts.find(act => nameKey(act) === typed) ?? acts[0] ?? null
}

// One log per person per night, the headliner's where there is one. An
// opener's log carries the same venue stars, so without this one night would
// count a person's view of the room once per act.
export function oneLogPerNight<T extends { user_id: string; artist_id: string }>(logs: T[]): T[] {
  const kept = new Map<string, T>()
  for (const log of logs) {
    const key = `${log.user_id}|${nightId(log.artist_id)}`
    const has = kept.get(key)
    if (!has || (isOpenerId(has.artist_id) && !isOpenerId(log.artist_id))) kept.set(key, log)
  }
  return Array.from(kept.values())
}

export function countNights(logs: { artist_id: string }[]): number {
  return new Set(logs.map(log => nightId(log.artist_id))).size
}

const ID_CHUNK = 100

// Who headlined each opener's night, by night id: from the catalogue, or from
// someone's log of the headliner for a night it doesn't have (setlist.fm).
// Reads nothing when none of the ids is an opener's.
export async function headlinersOf(client: SupabaseClient, showIds: string[]): Promise<Record<string, string>> {
  const nights = Array.from(new Set(showIds.filter(isOpenerId).map(nightId)))
  const found: Record<string, string> = {}
  for (let i = 0; i < nights.length; i += ID_CHUNK) {
    const chunk = nights.slice(i, i + ID_CHUNK)
    const { data, error } = await client.from('shows').select('id, artist').in('id', chunk)
    if (error) console.error('headliners lookup failed:', error.message)
    for (const row of data ?? []) found[row.id] = row.artist
    const missing = chunk.filter(id => !found[id])
    if (missing.length === 0) continue
    const { data: logs, error: logsError } = await client.from('logged_shows').select('artist_id, artist_name').in('artist_id', missing)
    if (logsError) console.error('headliners lookup failed:', logsError.message)
    for (const log of logs ?? []) if (log.artist_name) found[log.artist_id] = log.artist_name
  }
  return found
}

// ── The log screen ───────────────────────────────────────────────────────────

export interface NightLog {
  artist_id:          string
  artist_name:        string
  performance_rating: number | null
  venue_rating:       number | null
}

export interface Night {
  // Null when nobody knows, or when this log is the headliner's.
  headliner: string | null
  // Everyone on the bill, headliner first, this act included.
  acts: { id: string; name: string }[]
  // What this person has already logged of the night, this act included.
  mine: NightLog[]
  // A set from an imported festival. The rest of its lineup is listed in its
  // own right, so nobody on it is anyone's opener.
  festival: boolean
  city:  string
  state: string
}

// More support acts than this is a festival filed under its first act, whose
// lineup would bury the sheet.
const MAX_SUPPORT = 5

// The rest of a night, for logging one act of it. `waiting` is what this
// person has logged that hasn't synced yet, which stands over the stored row.
export async function readNight(client: SupabaseClient, showId: string, userId: string | null, waiting: NightLog[] = []): Promise<Night> {
  const night = nightId(showId)
  const prefix = night.replace(/[\\%_]/g, ch => `\\${ch}`)
  const [{ data: row, error }, { data: stored, error: logsError }] = await Promise.all([
    client.from('shows').select('artist, support, city, state, source').eq('id', night).maybeSingle(),
    userId
      ? client.from('logged_shows').select('artist_id, artist_name, performance_rating, venue_rating').eq('user_id', userId).like('artist_id', `${prefix}%`)
      : Promise.resolve({ data: [] as NightLog[], error: null }),
  ])
  if (error) console.error('night lookup failed:', error.message)
  if (logsError) console.error('own logs of the night failed:', logsError.message)

  const byId = new Map<string, NightLog>()
  for (const log of [...((stored ?? []) as NightLog[]), ...waiting]) if (nightId(log.artist_id) === night) byId.set(log.artist_id, log)

  const headliner = (row?.artist as string | undefined)
    ?? byId.get(night)?.artist_name
    ?? (isOpenerId(showId) ? (await headlinersOf(client, [showId]))[night] : undefined)
    ?? null
  const support = ((row?.support ?? []) as string[]).map(act => act.trim()).filter(Boolean)
  const acts = new Map<string, string>()
  if (headliner) acts.set(night, headliner)
  if (support.length <= MAX_SUPPORT) {
    for (const act of support) if (!headliner || nameKey(act) !== nameKey(headliner)) acts.set(openerId(night, act), act)
  }
  return {
    headliner: isOpenerId(showId) ? headliner : null,
    acts: Array.from(acts, ([id, name]) => ({ id, name })),
    mine: Array.from(byId.values()),
    // Both are source 'user' in the catalogue; only one someone typed in has
    // an id that says so (scripts/import-festival.mjs).
    festival: row?.source === 'user' && !night.startsWith('user-'),
    city: row?.city ?? '', state: row?.state ?? '',
  }
}

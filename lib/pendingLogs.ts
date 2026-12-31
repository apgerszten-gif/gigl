'use client'

import { createClient } from '@/lib/supabase/client'
import { starOut } from '@/lib/blockedWords'
import { computeShowScore, deriveLegacyEmoji } from '@/lib/rating'
import { syncShowTags } from '@/lib/tags'
import { resolveMediaUrls } from '@/lib/media'
import { clearFormDraft } from '@/lib/formDraft'
import { saveShow, type SavableShow } from '@/lib/savedShows'

const QUEUE_KEY = 'gigl_pending_logs'

export interface PendingLogPayload {
  user_id:            string
  artist_id:          string
  artist_name:        string
  stage:              string | null
  day:                string | null
  venue:              string | null
  show_date:          string | null
  performance_rating: number
  venue_rating:       number
  review:             string | null
  tags:               string[] | null
  photo_url:          string | null
  media_urls:         string[] | null
  emoji:              string
}

// What is actually written. A field left out isn't touched by the upsert, so
// an earlier log for the show keeps what it has; null removes it.
type Omittable = 'stage' | 'day' | 'venue' | 'show_date' | 'review' | 'tags' | 'photo_url' | 'media_urls'
export type LogWrite = Omit<PendingLogPayload, Omittable> & Partial<Pick<PendingLogPayload, Omittable>>

interface QueuedLog {
  localId:   string
  createdAt: number
  payload:   LogWrite
  // Everyone tagged on the log (lib/tags.ts). Kept beside the payload, not
  // in it, because the payload is written to logged_shows as it stands.
  // Missing means leave the log's tags as they are.
  taggedUserIds?: string[]
  // Photos or tagged people written without sight of the stored log: they
  // join the ones already there instead of replacing them.
  addsPhotos?: boolean
  addsPeople?: boolean
}

function readQueue(): QueuedLog[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(QUEUE_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

function writeQueue(queue: QueuedLog[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue))
}

// The same file with another framing is the same photo; the later one wins.
export function joinMedia(first: string[], then: string[]): string[] {
  const byFile = new Map(first.map(url => [url.split('?')[0], url]))
  for (const url of then) byFile.set(url.split('?')[0], url)
  return Array.from(byFile.values())
}

const joinPeople = (first: string[], then: string[]) => Array.from(new Set([...first, ...then]))

// Called the instant the user hits "Save log" — persists the rating to
// localStorage before any network call, so a dropped connection can never
// lose it. Re-queuing for the same user/artist (e.g. once media finishes
// uploading a moment later) replaces the earlier entry rather than
// duplicating it. Anything the new save leaves out is carried over from the
// entry it replaces, which may not have synced yet.
//
// `unseen`: written without sight of the stored log. `replaces`: the caller's
// form showed the waiting save, so a review or photo missing from this one was
// taken out there and isn't carried over. `unseenPeople`: who was already
// tagged hadn't loaded, whatever else had, so these people only add to them.
export function enqueuePendingLog(
  payload: LogWrite,
  taggedUserIds?: string[],
  { unseen = false, replaces = false, unseenPeople = false }: { unseen?: boolean; replaces?: boolean; unseenPeople?: boolean } = {},
): void {
  const sameShow = (q: QueuedLog) => q.payload.user_id === payload.user_id && q.payload.artist_id === payload.artist_id
  const queue = readQueue()
  const waiting = queue.find(sameShow)

  const carried: Partial<LogWrite> = { ...waiting?.payload }
  if (replaces) {
    delete carried.review
    delete carried.tags
    delete carried.photo_url
    delete carried.media_urls
  }
  const merged: LogWrite = { ...carried, ...payload }

  // Unseen photos or people on top of a waiting list add to it, and the list
  // stays what it was: a whole one, or itself only additions.
  let addsPhotos = waiting?.addsPhotos
  if (payload.media_urls !== undefined) {
    const onto = unseen ? carried.media_urls : undefined
    if (onto) {
      merged.media_urls = joinMedia(onto, payload.media_urls ?? [])
      merged.photo_url  = merged.media_urls[0]
    }
    addsPhotos = onto ? waiting?.addsPhotos : unseen
  }
  let people = waiting?.taggedUserIds
  let addsPeople = waiting?.addsPeople
  if (taggedUserIds !== undefined) {
    const onto = unseenPeople || (unseen && !replaces) ? waiting?.taggedUserIds : undefined
    people = onto ? joinPeople(onto, taggedUserIds) : taggedUserIds
    addsPeople = onto ? waiting?.addsPeople : unseen || unseenPeople
  }

  writeQueue([...queue.filter(q => !sameShow(q)), {
    localId:       `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt:     Date.now(),
    payload:       merged,
    taggedUserIds: people,
    addsPhotos,
    addsPeople,
  }])
}

const waitingFor = (userId: string, artistId: string) =>
  readQueue().find(q => q.payload.user_id === userId && q.payload.artist_id === artistId)

// Which parts of the waiting save only add to what is stored.
export function pendingLogAdds(userId: string, artistId: string): { photos: boolean; people: boolean } {
  const entry = waitingFor(userId, artistId)
  return { photos: !!entry?.addsPhotos, people: !!entry?.addsPeople }
}

// Whether the waiting save is the whole log, written by a screen that had the
// stored one in view. Only such a screen writes a photo list to replace it.
export function pendingLogIsWhole(userId: string, artistId: string): boolean {
  const entry = waitingFor(userId, artistId)
  return !!entry && entry.payload.media_urls !== undefined && !entry.addsPhotos
}

// What to write for an entry: its additions on top of the stored log. Null
// while that can't be read, so the entry waits.
async function addedToStored(supabase: ReturnType<typeof createClient>, entry: QueuedLog): Promise<Pick<QueuedLog, 'payload' | 'taggedUserIds'> | null> {
  const { payload, taggedUserIds, addsPhotos, addsPeople } = entry
  const photos = addsPhotos ? payload.media_urls : undefined
  const people = addsPeople ? taggedUserIds : undefined
  // Nobody to add leaves the log's tags alone; it doesn't clear them.
  const asItStands = { payload, taggedUserIds: addsPeople && !taggedUserIds?.length ? undefined : taggedUserIds }
  if (!photos?.length && !people?.length) return asItStands

  const { data: stored, error } = await supabase
    .from('logged_shows')
    .select('id, photo_url, media_urls')
    .eq('user_id', payload.user_id)
    .eq('artist_id', payload.artist_id)
    .maybeSingle()
  if (error) return null
  if (!stored) return asItStands

  const write = { ...asItStands }
  if (photos?.length) {
    const urls = joinMedia(resolveMediaUrls(stored), photos)
    write.payload = { ...payload, photo_url: urls[0], media_urls: urls }
  }
  if (people?.length) {
    const { data: rows, error: tagError } = await supabase
      .from('show_tags').select('tagged_user_id').eq('logged_show_id', stored.id).not('tagged_user_id', 'is', null)
    if (tagError) return null
    write.taggedUserIds = joinPeople((rows ?? []).map(r => r.tagged_user_id as string), people)
  }
  return write
}

// A log written without sight of the one the account may already hold for
// this show: a draft from before sign-up, or a quick re-rate in the Wrapped
// and photo finder sheets. A blank here means nothing was filled in, not
// "remove it", so blanks are left out (as are photos, which these never
// carry). Removing is done where the stored log is on screen.
export function unseenLogWrite(userId: string, draft: GuestDraft): LogWrite {
  const { stage, day, venue, show_date, review, tags, ...rated } = draft
  return {
    ...rated,
    ...(stage     ? { stage }     : {}),
    ...(day       ? { day }       : {}),
    ...(venue     ? { venue }     : {}),
    ...(show_date ? { show_date } : {}),
    ...(review    ? { review }    : {}),
    ...(tags?.length ? { tags }   : {}),
    user_id: userId,
    emoji:   deriveLegacyEmoji(computeShowScore(draft.performance_rating, draft.venue_rating)),
  }
}

// Lets the log-show screen prefill from a not-yet-synced local rating if
// the user re-opens the same artist before the background sync completes.
export function getPendingLogForArtist(userId: string, artistId: string): LogWrite | null {
  return readQueue().find(q => q.payload.user_id === userId && q.payload.artist_id === artistId)?.payload ?? null
}

// Every rating of theirs still waiting to sync, for a list that marks the
// shows they've logged.
export function getPendingLogs(userId: string): LogWrite[] {
  return readQueue().filter(q => q.payload.user_id === userId).map(q => q.payload)
}

// Forgets everything still waiting locally for a show: a queued save (which
// the next sync would otherwise write back as a new log), a signed-out draft
// and anything typed on the log screen. Used once someone deletes that log.
export function discardPendingLogForArtist(userId: string, artistId: string): void {
  try {
    writeQueue(readQueue().filter(q => !(q.payload.user_id === userId && q.payload.artist_id === artistId)))
    if (getGuestDraftForArtist(artistId)) clearGuestDraft()
    clearFormDraft(userId, artistId)
  } catch {
    // Storage blocked: nothing was queued here to begin with.
  }
}

// The tags waiting with that rating, if it carries any.
export function getPendingTagsForArtist(userId: string, artistId: string): string[] | undefined {
  return readQueue().find(q => q.payload.user_id === userId && q.payload.artist_id === artistId)?.taggedUserIds
}

// Where the show was, saved onto the log so Near me on the Feed can place it
// (lib/shows/locate.ts works it out from the show's id). Kept out of the
// payload, like the tags, and best-effort and unawaited: the rating is what
// this queue protects, and a log that isn't placed yet only drops out of
// Near me until scripts/backfill-log-places.mjs catches it.
function saveLogPlace(supabase: ReturnType<typeof createClient>, logId: string, showId: string) {
  fetch(`/api/shows/locate?${new URLSearchParams({ id: showId })}`)
    .then(res => (res.ok ? res.json() : null))
    .then(async (body: { place: { city: string; lat: number; lng: number } | null } | null) => {
      if (!body?.place) return
      const { error } = await supabase.from('logged_shows').update(body.place).eq('id', logId)
      if (error) console.error('saving where the show was failed:', error.message)
    })
    .catch(err => console.error('locating the show failed:', err))
}

let flushing = false
// Asked for again while a flush was running (a video finishing its upload
// re-queues its log): go round once more instead of dropping the request.
let flushAgain = false

// Attempts to sync every queued rating to Supabase. Safe to call repeatedly
// (on save, app foreground, reconnect, mount) — no-ops if a flush is already
// in progress or the queue is empty. An entry that fails to sync just stays
// queued for the next trigger rather than being dropped; resilientFetch
// already retries transient network failures within a single attempt here.
export async function flushPendingLogs(): Promise<void> {
  if (flushing) { flushAgain = true; return }
  flushing = true
  try {
   do {
    flushAgain = false
    const supabase = createClient()
    for (const entry of readQueue()) {
      // Deleted (or replaced) since this pass began: don't write it back.
      if (!readQueue().some(q => q.localId === entry.localId)) continue
      const write = await addedToStored(supabase, entry)
      if (!write) continue
      const { data, error } = await supabase
        .from('logged_shows')
        .upsert({ ...write.payload, ...(write.payload.review ? { review: starOut(write.payload.review) } : {}) }, { onConflict: 'user_id,artist_id' })
        .select('id')
        .single()

      if (!error) {
        // A new log only has an id now, so its tags can only be written
        // here. Best-effort: the rating is what this queue protects.
        if (write.taggedUserIds && data?.id) {
          await syncShowTags(supabase, data.id, write.taggedUserIds)
            .catch(err => console.error('syncing tags failed:', err))
        }
        if (data?.id) saveLogPlace(supabase, data.id, entry.payload.artist_id)
        writeQueue(readQueue().filter(q => q.localId !== entry.localId))
      }
    }
   } while (flushAgain)
  } finally {
    flushing = false
  }
}

// Resolves once no sync is running, so a delete can't be undone by a save that
// was already on its way up. Gives up after a few seconds rather than hang.
export async function waitForPendingFlush(): Promise<void> {
  for (let i = 0; flushing && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50))
}

// ── Guest drafts ─────────────────────────────────────────────────────────────
//
// Someone who hasn't signed up can still write a whole log; the account is
// only asked for when they hit Save. The draft is parked here the moment
// they do, before the sign-up sheet opens, so a page reload while they're
// off fetching a code (or a sheet they close and come back to) doesn't cost
// them what they wrote. There's no user yet, so it can't go in the queue
// above - once they're signed in, the log screen saves it the normal way
// and clears it.
//
// One draft at a time: it's whatever they last tried to post. Photos aren't
// kept - a File can't be written to localStorage - so they only survive as
// long as the log screen stays open, which the sheet is built around.

const GUEST_DRAFT_KEY = 'gigl_guest_draft'

export type GuestDraft = Omit<PendingLogPayload, 'user_id' | 'photo_url' | 'media_urls' | 'emoji'>

// As it's stored: with everyone tagged on it, whom the queue keeps beside a
// log's payload rather than in it.
type StoredGuestDraft = GuestDraft & { taggedUserIds?: string[] }

export function saveGuestDraft(draft: GuestDraft, taggedUserIds?: string[]): void {
  try {
    localStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify({ ...draft, taggedUserIds }))
  } catch {
    // Storage full or blocked: the draft still lives in the page's own state.
  }
}

export function getGuestDraftForArtist(artistId: string): StoredGuestDraft | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(GUEST_DRAFT_KEY)
    const draft: StoredGuestDraft | null = raw ? JSON.parse(raw) : null
    return draft?.artist_id === artistId ? draft : null
  } catch {
    return null
  }
}

export function hasGuestDraft(): boolean {
  try {
    return !!localStorage.getItem(GUEST_DRAFT_KEY)
  } catch {
    return false
  }
}

export function clearGuestDraft(): void {
  try {
    localStorage.removeItem(GUEST_DRAFT_KEY)
  } catch {
    // nothing to clear
  }
}

// The sign-up sheet promises "make an account and it goes up on the feed",
// but people also close it and sign up later from the feed card or the You
// tab. Then the log screen isn't there to save the draft, so this moves it
// into the queue under the new account instead (without photos, which the
// draft never kept). Returns whether there was a draft to move.
export function queueGuestDraft(userId: string): boolean {
  let stored: StoredGuestDraft | null = null
  try {
    const raw = localStorage.getItem(GUEST_DRAFT_KEY)
    stored = raw ? JSON.parse(raw) : null
  } catch {
    return false
  }
  if (!stored) return false
  const { taggedUserIds, ...draft } = stored
  if (!draft.artist_id || !draft.performance_rating || !draft.venue_rating) return false

  // Signed out, their own name comes up to tag like anyone else's.
  const people = taggedUserIds?.filter(id => id !== userId)
  enqueuePendingLog(unseenLogWrite(userId, draft), people?.length ? people : undefined, { unseen: true })
  clearGuestDraft()
  return true
}

// ── A show saved from a landing page ─────────────────────────────────────────
//
// The nimino page (app/nimino) rates a show before there is an account, and
// the rating goes through the guest draft above. It also parks the show here,
// so that once there is an account it is saved with consent to the morning-
// after text (lib/reviewTexts.ts); the page carries the line that says so.
// Only phone accounts: an email account has no number to text, and the
// consent line isn't shown to those. Kept until the save works, since right
// after sign-up the new profile row may not exist yet.

const QR_SAVE_KEY = 'gigl_qr_save'

export function stashShowToSave(show: SavableShow): void {
  try {
    localStorage.setItem(QR_SAVE_KEY, JSON.stringify(show))
  } catch {
    // Storage full or blocked: the rating still goes through the draft.
  }
}

export async function saveStashedShow(userId: string, hasPhone: boolean): Promise<void> {
  let show: SavableShow | null = null
  try {
    const raw = localStorage.getItem(QR_SAVE_KEY)
    show = raw ? JSON.parse(raw) : null
  } catch {
    return
  }
  if (!show) return
  if (!hasPhone) { localStorage.removeItem(QR_SAVE_KEY); return }
  try {
    await saveShow(userId, show, true)
    localStorage.removeItem(QR_SAVE_KEY)
  } catch (err) {
    console.error('saving the show from the landing page failed:', err)
  }
}

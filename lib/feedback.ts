import type { SupabaseClient } from '@supabase/supabase-js'
import { SEND_ONCE_HEADER } from './supabaseFetch'

// "Talk to Gigl." (components/FeedbackChat.tsx): someone sends a bug, an idea
// or some love, with an optional screenshot and an optional star rating, and
// the team answers from /admin/feedback. The tables, their grants and the
// private feedback-shots bucket are at the end of supabase-schema.sql.
//
// feedback holds each thread's first message; feedback_messages the rest of
// the conversation, team replies (written by the admin API with the service
// role) and the person's follow-ups. Everything here runs as the signed-in
// person, so RLS keeps it to their own threads.
//
// Until that SQL has run, loadMyFeedback() answers null and every write
// throws an error isFeedbackNotSetUp() recognises, so the chat can say
// feedback isn't switched on yet instead of failing.
//
// No 'use client' and no React on purpose: /api/admin/feedback imports
// isMissingTable, FEEDBACK_BUCKET and FEEDBACK_MAX_LENGTH from here, and Next
// won't build a route handler that imports a module importing React's hooks.
// The unread dot's hook is in lib/feedbackUnread.ts for that reason. The
// upload and the signed URLs only run in the browser.

export type FeedbackKind = 'bug' | 'idea' | 'love'
export type FeedbackStatus = 'new' | 'replied' | 'done'

export interface FeedbackMessage {
  id:         string
  fromTeam:   boolean
  // A team reply's signature ("Alex"); null on the person's own follow-ups.
  authorName: string | null
  body:       string
  createdAt:  string
}

export interface FeedbackThread {
  id:        string
  kind:      FeedbackKind
  body:      string
  // An object in the private feedback-shots bucket; draw it through
  // feedbackShotUrl().
  shotPath:  string | null
  rating:    number | null
  status:    FeedbackStatus
  page:      string | null
  createdAt: string
  // Oldest first.
  messages:  FeedbackMessage[]
}

export interface FeedbackDraft {
  kind:  FeedbackKind
  body:  string
  file?: File | Blob | null
  // usePathname() where the chat was opened.
  page?: string | null
}

export const FEEDBACK_BUCKET = 'feedback-shots'
// The tables' check constraints: a message is 1 to 2,000 characters.
export const FEEDBACK_MAX_LENGTH = 2000

// How many of someone's threads the chat shows, the most recently active kept.
const HISTORY_LIMIT = 30
// Screenshots are shrunk in the browser before they go up.
const SHOT_LONGEST_SIDE = 1600
const SHOT_QUALITY = 0.82
const SIGNED_URL_SECONDS = 60 * 60
// New threads and replies are sent once, never retried behind the person's
// back (a retried insert whose first answer was only slow stores the message
// twice); this long is allowed before "Couldn't send that" instead. Each of
// uploadShot's own tries gets longer, since a slow phone needs a while to
// send a few hundred KB, and those tries are safe to repeat.
const SEND_TIMEOUT_MS = '20000'
const UPLOAD_TIMEOUT_MS = '30000'

const THREAD_COLUMNS = 'id, kind, body, shot_path, rating, status, page, created_at'
const MESSAGE_COLUMNS = 'id, from_team, author_name, body, created_at'

// ── Not set up yet ───────────────────────────────────────────────────────

// The SQL hasn't run: Postgres's 42P01 (no such table), or PostgREST's
// PGRST205 and its other "schema cache" misses.
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message ?? '')
}

const NOT_SET_UP = 'feedback-not-set-up'

function notSetUp(): Error {
  const error = new Error("Feedback isn't switched on yet.") as Error & { code?: string }
  error.code = NOT_SET_UP
  return error
}

// True for the error every write throws while the tables or the bucket are
// missing. Any other error's message is a plain line to show as it is.
export function isFeedbackNotSetUp(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { code?: unknown }).code === NOT_SET_UP
}

// ── Rows ─────────────────────────────────────────────────────────────────

interface MessageRow {
  id:          string
  from_team:   boolean
  author_name: string | null
  body:        string
  created_at:  string
}

interface ThreadRow {
  id:                 string
  kind:               FeedbackKind
  body:               string
  shot_path:          string | null
  rating:             number | null
  status:             FeedbackStatus
  page:               string | null
  created_at:         string
  feedback_messages?: MessageRow[] | null
}

function toMessage(row: MessageRow): FeedbackMessage {
  return { id: row.id, fromTeam: row.from_team, authorName: row.author_name, body: row.body, createdAt: row.created_at }
}

function toThread(row: ThreadRow): FeedbackThread {
  const messages = (row.feedback_messages ?? []).map(toMessage)
  messages.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  return {
    id:        row.id,
    kind:      row.kind,
    body:      row.body,
    shotPath:  row.shot_path,
    rating:    row.rating,
    status:    row.status,
    page:      row.page,
    createdAt: row.created_at,
    messages,
  }
}

function clip(value: string | null | undefined, max: number): string | null {
  const text = (value ?? '').trim().slice(0, max)
  return text || null
}

function checkedBody(body: string): string {
  const text = body.trim()
  if (!text) throw new Error('Write something first.')
  if (text.length > FEEDBACK_MAX_LENGTH) throw new Error('That one is too long. Try something shorter.')
  return text
}

// ── Reading ──────────────────────────────────────────────────────────────

// When a thread last moved: its newest message, or its first one.
export function threadActivity(thread: FeedbackThread): string {
  return thread.messages.length ? thread.messages[thread.messages.length - 1].createdAt : thread.createdAt
}

// Your own threads, the 30 most recently active, in the order they last
// moved, each with its messages oldest first. (The chat lays every line out
// by when it was sent itself: historyLines in components/FeedbackChat.tsx.)
// null when the tables haven't been made yet.
export async function loadMyFeedback(client: SupabaseClient, userId: string): Promise<FeedbackThread[] | null> {
  const { data, error } = await client
    .from('feedback')
    .select(`${THREAD_COLUMNS}, feedback_messages(${MESSAGE_COLUMNS})`)
    .eq('user_id', userId)
    // updated_at is stamped by the trigger on every message either way.
    .order('updated_at', { ascending: false })
    .limit(HISTORY_LIMIT)
  if (error) {
    if (isMissingTable(error)) return null
    console.error('feedback: loading threads failed:', error.message)
    throw new Error("Couldn't load your messages.")
  }
  const threads = ((data ?? []) as unknown as ThreadRow[]).map(toThread)
  return threads.sort((a, b) => Date.parse(threadActivity(a)) - Date.parse(threadActivity(b)))
}

// A screenshot is private, so it's shown through a signed URL that lasts an
// hour. Kept for most of that hour so a re-render doesn't ask again. null if
// it can't be signed (gone, or not yours).
const signedUrls = new Map<string, { url: string; until: number }>()

export async function feedbackShotUrl(client: SupabaseClient, path: string): Promise<string | null> {
  const cached = signedUrls.get(path)
  if (cached && cached.until > Date.now()) return cached.url
  const { data, error } = await client.storage.from(FEEDBACK_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS)
  if (error || !data?.signedUrl) {
    console.warn('feedback: signing a screenshot failed:', error?.message)
    return null
  }
  signedUrls.set(path, { url: data.signedUrl, until: Date.now() + (SIGNED_URL_SECONDS - 10 * 60) * 1000 })
  return data.signedUrl
}

// ── Sending ──────────────────────────────────────────────────────────────

// Scales the picked image down to 1600px on its longest side (never up) and
// re-encodes it as a JPEG, so a phone screenshot goes up as a few hundred KB.
async function shrinkScreenshot(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error("Couldn't read that image. Try a JPEG or PNG."))
      el.src = url
    })
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("Couldn't read that image. Try a JPEG or PNG.")

    const scale = Math.min(1, SHOT_LONGEST_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const width = Math.max(1, Math.round(img.naturalWidth * scale))
    const height = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error("Couldn't process that image.")
    // A JPEG has no transparency, so a PNG's clear parts would come out black.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Couldn't process that image.")), 'image/jpeg', SHOT_QUALITY)
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function randomName(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

// A phone connection drops mid-upload more often than it refuses one, so
// this tries three times, as lib/mediaUpload.ts does. Each try is a single
// request with a long timeout (SEND_ONCE_HEADER), not resilientFetch's 4s
// ones, which would cut off any upload slower than that every time.
async function uploadShot(client: SupabaseClient, path: string, blob: Blob): Promise<void> {
  let message = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 1500 * attempt))
    let error: { message: string; status?: number } | null = null
    try {
      error = (await client.storage.from(FEEDBACK_BUCKET).upload(path, blob, {
        contentType: 'image/jpeg', upsert: false, headers: { [SEND_ONCE_HEADER]: UPLOAD_TIMEOUT_MS },
      })).error
    } catch (e) {
      message = (e as Error)?.message || 'the upload was interrupted'
      continue
    }
    if (!error) return
    message = error.message
    if (/bucket not found/i.test(error.message)) throw notSetUp()
    // The name is random and new, so if it's already there this upload put
    // it there: a try that got through but whose answer was lost.
    if (/already exists|duplicate/i.test(error.message)) return
    // Refused (too big, wrong type, not allowed): trying again won't help.
    if (error.status && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) break
  }
  console.error('feedback: screenshot upload failed:', message)
  throw new Error("Couldn't upload the screenshot. Try again, or send it without.")
}

// Sends a new thread: the screenshot first (shrunk, into the sender's own
// folder of feedback-shots), then the row. Returns the thread as stored, with
// no messages yet. Throws a plain line to show if anything fails, and the
// isFeedbackNotSetUp() error while the SQL hasn't run.
export async function sendFeedback(client: SupabaseClient, userId: string, draft: FeedbackDraft): Promise<FeedbackThread> {
  const body = checkedBody(draft.body)

  let shotPath: string | null = null
  if (draft.file) {
    const blob = await shrinkScreenshot(draft.file)
    shotPath = `${userId}/${randomName()}.jpg`
    await uploadShot(client, shotPath, blob)
  }

  const { data, error } = await client
    .from('feedback')
    .insert({
      user_id:    userId,
      kind:       draft.kind,
      body,
      shot_path:  shotPath,
      page:       clip(draft.page, 200),
      user_agent: clip(typeof navigator === 'undefined' ? null : navigator.userAgent, 400),
    })
    .select(THREAD_COLUMNS)
    .single()
    .setHeader(SEND_ONCE_HEADER, SEND_TIMEOUT_MS)
  if (error) {
    if (isMissingTable(error)) throw notSetUp()
    console.error('feedback: sending failed:', error.message)
    throw new Error("Couldn't send that. Try again.")
  }
  return toThread({ ...(data as unknown as ThreadRow), feedback_messages: [] })
}

// "How's Gigl so far?": 1 to 5 stars on one of your threads.
export async function rateFeedback(client: SupabaseClient, id: string, rating: number): Promise<void> {
  const stars = Math.round(rating)
  if (!(stars >= 1 && stars <= 5)) throw new Error('A rating is 1 to 5 stars.')
  const { error } = await client.from('feedback').update({ rating: stars }).eq('id', id)
  if (error) {
    if (isMissingTable(error)) throw notSetUp()
    console.error('feedback: saving the rating failed:', error.message)
    throw new Error("Couldn't save that. Try again.")
  }
}

// Another message from you on one of your threads, usually answering the
// team. The thread goes back to 'new' in the inbox (the trigger in the SQL).
export async function sendFollowUp(client: SupabaseClient, feedbackId: string, body: string): Promise<FeedbackMessage> {
  const text = checkedBody(body)
  const { data, error } = await client
    .from('feedback_messages')
    .insert({ feedback_id: feedbackId, body: text })
    .select(MESSAGE_COLUMNS)
    .single()
    .setHeader(SEND_ONCE_HEADER, SEND_TIMEOUT_MS)
  if (error) {
    if (isMissingTable(error)) throw notSetUp()
    console.error('feedback: sending a follow-up failed:', error.message)
    throw new Error("Couldn't send that. Try again.")
  }
  return toMessage(data as unknown as MessageRow)
}

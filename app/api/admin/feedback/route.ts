import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { SEND_ONCE_HEADER } from '@/lib/supabaseFetch'
import { refuseUnlessAdmin } from '@/lib/adminAuth'
import { getAuthenticatedUserId } from '@/lib/apiAuth'
import { UUID } from '@/lib/moderation'
// lib/feedback.ts has no React in it, so a route can import its values (the
// unread dot's hook is kept apart in lib/feedbackUnread.ts for that reason).
import {
  FEEDBACK_BUCKET, FEEDBACK_MAX_LENGTH, isMissingTable,
  type FeedbackKind, type FeedbackMessage, type FeedbackStatus,
} from '@/lib/feedback'
import { FEEDBACK_STATUSES, type AdminFeedbackCounts, type AdminFeedbackThread } from '@/lib/feedbackAdmin'

// /api/admin/feedback - the team's side of "Talk to Gigl" (components/
// FeedbackChat.tsx), for /admin/feedback and the Feedback link on /admin.
// Admin accounts only (lib/adminAuth.ts). Everything runs with the service
// role, so it sees every thread and can sign every screenshot.
//
//   GET                  threads, newest activity first (100), with counts
//       ?status=new      only that status (new, replied or done)
//       ?counts=1        only the counts, for /admin's link
//   POST  { id, body }   a team reply, signed with the admin's first name;
//                        the trigger in the SQL marks the thread replied
//   PATCH { id, status } 'done' or 'new' (Mark done / Reopen)
//         + updatedAt    the thread's updatedAt as the card showed it: if a
//                        message has come in since, nothing changes and the
//                        answer is 409, so a follow-up can't be put away unseen
//
// Answers { feedback: null } while the feedback SQL at the end of
// supabase-schema.sql hasn't been run, so the page can say so.

export const fetchCache = 'default-no-store'
export const dynamic = 'force-dynamic'

const LIMIT = 100
const SIGNED_URL_SECONDS = 60 * 60
const NOT_SET_UP = "Feedback isn't set up yet. Run the feedback SQL at the end of supabase-schema.sql."

interface MessageRow {
  id:          string
  from_team:   boolean
  author_name: string | null
  body:        string
  created_at:  string
}

interface ThreadRow {
  id:                string
  user_id:           string
  kind:              FeedbackKind
  body:              string
  shot_path:         string | null
  page:              string | null
  user_agent:        string | null
  rating:            number | null
  status:            FeedbackStatus
  created_at:        string
  updated_at:        string
  feedback_messages: MessageRow[] | null
}

interface ProfileRow {
  id:           string
  username:     string | null
  display_name: string | null
  avatar_url:   string | null
}

const isStatus = (value: unknown): value is FeedbackStatus =>
  typeof value === 'string' && (FEEDBACK_STATUSES as string[]).includes(value)

function toMessage(row: MessageRow): FeedbackMessage {
  return { id: row.id, fromTeam: row.from_team, authorName: row.author_name, body: row.body, createdAt: row.created_at }
}

// How many threads are in each status. null when the table is missing. Not
// head requests: a HEAD answer has no body, so a missing table's error code
// wouldn't come back with it.
async function readCounts(): Promise<AdminFeedbackCounts | null> {
  const admin = supabaseAdmin()
  const results = await Promise.all(FEEDBACK_STATUSES.map(status =>
    admin.from('feedback').select('id', { count: 'exact' }).eq('status', status).limit(1)))
  const counts = { new: 0, replied: 0, done: 0 } as AdminFeedbackCounts
  for (let i = 0; i < results.length; i++) {
    const { error, count } = results[i]
    if (error) {
      if (isMissingTable(error)) return null
      throw new Error(`counting ${FEEDBACK_STATUSES[i]} failed: ${error.message}`)
    }
    counts[FEEDBACK_STATUSES[i]] = count ?? 0
  }
  return counts
}

export async function GET(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  const params = req.nextUrl.searchParams
  const status = params.get('status')
  if (status !== null && !isStatus(status)) {
    return NextResponse.json({ error: 'Status is new, replied or done.' }, { status: 400 })
  }

  try {
    if (params.get('counts')) {
      const counts = await readCounts()
      return NextResponse.json(counts ? { counts } : { feedback: null, counts: null })
    }

    const admin = supabaseAdmin()
    let query = admin
      .from('feedback')
      .select('id, user_id, kind, body, shot_path, page, user_agent, rating, status, created_at, updated_at, feedback_messages(id, from_team, author_name, body, created_at)')
      .order('updated_at', { ascending: false })
      .limit(LIMIT)
    if (status) query = query.eq('status', status)

    const [{ data, error }, counts] = await Promise.all([query, readCounts()])
    if (error) {
      if (isMissingTable(error)) return NextResponse.json({ feedback: null, counts: null })
      throw new Error(`reading threads failed: ${error.message}`)
    }
    if (!counts) return NextResponse.json({ feedback: null, counts: null })
    const rows = (data ?? []) as unknown as ThreadRow[]

    // feedback.user_id points at auth.users, not profiles, so PostgREST
    // can't embed the profile; it's read on its own.
    const userIds = Array.from(new Set(rows.map(r => r.user_id)))
    const paths = rows.map(r => r.shot_path).filter((p): p is string => !!p)
    const [{ data: people, error: peopleError }, signed] = await Promise.all([
      userIds.length
        ? admin.from('profiles').select('id, username, display_name, avatar_url').in('id', userIds)
        : Promise.resolve({ data: [] as ProfileRow[], error: null }),
      paths.length
        ? admin.storage.from(FEEDBACK_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (peopleError) console.error('[admin/feedback] reading profiles failed:', peopleError.message)
    // A screenshot that can't be signed is left off rather than failing the list.
    if (signed.error) console.error('[admin/feedback] signing screenshots failed:', signed.error.message)

    const person = new Map(((people ?? []) as ProfileRow[]).map(p => [p.id, p]))
    const shotUrl = new Map<string, string>()
    for (const s of signed.data ?? []) if (s.path && s.signedUrl) shotUrl.set(s.path, s.signedUrl)

    const feedback: AdminFeedbackThread[] = rows.map(r => {
      const p = person.get(r.user_id)
      const messages = (r.feedback_messages ?? []).map(toMessage)
      messages.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      return {
        id:        r.id,
        kind:      r.kind,
        body:      r.body,
        page:      r.page,
        userAgent: r.user_agent,
        rating:    r.rating,
        status:    r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        shotUrl:   r.shot_path ? shotUrl.get(r.shot_path) ?? null : null,
        person:    p ? { id: p.id, username: p.username, displayName: p.display_name, avatarUrl: p.avatar_url } : null,
        messages,
      }
    })

    return NextResponse.json({ feedback, counts })
  } catch (err) {
    console.error('[admin/feedback]', err)
    return NextResponse.json({ error: "Couldn't load feedback." }, { status: 500 })
  }
}

// A reply's signature: the first word of the admin's display name, else
// their username, as in "— Alex".
async function signatureFor(userId: string | null): Promise<string> {
  if (!userId) return 'Gigl'
  const { data } = await supabaseAdmin()
    .from('profiles').select('username, display_name').eq('id', userId).maybeSingle()
  const first = (data?.display_name ?? '').trim().split(/\s+/)[0]
  return (first || data?.username || 'Gigl').slice(0, 40)
}

export async function POST(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  const payload = await req.json().catch(() => null)
  const id = payload?.id
  const body = typeof payload?.body === 'string' ? payload.body.trim() : ''
  if (typeof id !== 'string' || !UUID.test(id)) return NextResponse.json({ error: 'Not a feedback id.' }, { status: 400 })
  if (!body) return NextResponse.json({ error: 'Write something first.' }, { status: 400 })
  if (body.length > FEEDBACK_MAX_LENGTH) {
    return NextResponse.json({ error: `That's over ${FEEDBACK_MAX_LENGTH.toLocaleString()} characters.` }, { status: 400 })
  }

  const authorName = await signatureFor(await getAuthenticatedUserId(req))
  const { data, error } = await supabaseAdmin()
    .from('feedback_messages')
    .insert({ feedback_id: id, from_team: true, author_name: authorName, body })
    .select('id, from_team, author_name, body, created_at')
    .single()
    // Sent once: a retried insert whose first answer was only slow would
    // post the reply twice.
    .setHeader(SEND_ONCE_HEADER, '20000')
  if (error) {
    if (isMissingTable(error)) return NextResponse.json({ feedback: null, error: NOT_SET_UP }, { status: 503 })
    // 23503: the thread it answers is gone (the account was deleted).
    if (error.code === '23503') return NextResponse.json({ error: 'That message is gone.' }, { status: 404 })
    console.error('[admin/feedback] reply failed:', error)
    return NextResponse.json({ error: "Couldn't send the reply. Try again." }, { status: 500 })
  }
  return NextResponse.json({ message: toMessage(data as MessageRow) })
}

export async function PATCH(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  const payload = await req.json().catch(() => null)
  const id = payload?.id
  const status = payload?.status
  const updatedAt = payload?.updatedAt
  if (typeof id !== 'string' || !UUID.test(id)) return NextResponse.json({ error: 'Not a feedback id.' }, { status: 400 })
  if (status !== 'done' && status !== 'new') return NextResponse.json({ error: "Status is 'done' or 'new'." }, { status: 400 })
  if (updatedAt !== undefined && (typeof updatedAt !== 'string' || isNaN(Date.parse(updatedAt)))) {
    return NextResponse.json({ error: 'Not a time.' }, { status: 400 })
  }

  const admin = supabaseAdmin()
  // Only if nothing has been said since the card was drawn: the trigger
  // stamps updated_at on every message (and sets a person's back to 'new').
  let update = admin.from('feedback').update({ status }).eq('id', id)
  if (typeof updatedAt === 'string') update = update.eq('updated_at', updatedAt)
  const { data, error } = await update.select('id, status')
  if (error) {
    if (isMissingTable(error)) return NextResponse.json({ feedback: null, error: NOT_SET_UP }, { status: 503 })
    console.error('[admin/feedback] status change failed:', error)
    return NextResponse.json({ error: "Couldn't save that. Try again." }, { status: 500 })
  }
  if (!data || data.length === 0) {
    if (typeof updatedAt === 'string') {
      const { data: still } = await admin.from('feedback').select('id').eq('id', id).maybeSingle()
      if (still) return NextResponse.json({ error: 'Something new came in. Have a look first.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'That message is gone.' }, { status: 404 })
  }
  return NextResponse.json({ id, status })
}

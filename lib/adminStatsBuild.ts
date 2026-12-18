import type { User } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { QR_SOURCES, isQrSource } from '@/lib/visitor'
import type { AdminLog, AdminSignup, AdminStats, QrCounts, QrCountsByCode, WrappedSummary } from '@/lib/adminStats'
import { parseWrappedPopup, popupEndsAt } from '@/lib/wrapped/popup'
import { readVenueSyncMode, readVenueSyncReport } from '@/lib/venues/settings'
import { readReviewTextsMode, readReviewTextsReport } from '@/lib/reviewTexts'
import { preludeConfigured } from '@/lib/prelude'

// Everything the admin page (app/admin) shows: one day's QR funnel, sign-ups,
// texting and logs, plus the latest logs and sign-ups. Server only (service
// role). GET /api/admin/stats asks for today; the nightly snapshot
// (/api/cron/admin-snapshot) asks for the day that just ended.

// "Today" is Pacific time, the same day analytics.funnel_by_day uses.
const TIME_ZONE = 'America/Los_Angeles'

// Prelude's US price per code: €0.032 for the verification plus €0.0043 for
// the text itself.
const PRELUDE_EUR_PER_CODE = 0.0363

const LATEST = 25
const PAGE = 1000 // PostgREST's row cap per request
const USERS_PAGE = 200 // auth's list is slower per row; smaller pages fail less when the database is struggling

// Phone sign-up went live on this day. retire_email_accounts
// (supabase-schema.sql) banned the email accounts made before it, but they
// still sit in auth.users with their signup_source.
const PHONE_SIGNUP_LIVE = new Date('2026-11-11T00:00:00Z')

// The Pacific day an instant falls on, as YYYY-MM-DD.
export const dayOf = (at: string | Date | number) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(at))

// Midnight at the start of a Pacific day, as an instant. Tries both Pacific
// offsets and keeps the one that lands exactly on that day's first moment,
// which also gets the days the clocks change right.
export function startOfDay(day: string): Date {
  for (const offset of ['-08:00', '-07:00']) {
    const at = new Date(`${day}T00:00:00${offset}`)
    if (dayOf(at) === day && dayOf(at.getTime() - 1) !== day) return at
  }
  return new Date(`${day}T00:00:00-08:00`)
}

// The day before a YYYY-MM-DD day.
export function dayBefore(day: string): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

function dayAfter(day: string): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

// The accounts, from public.admin_users() (end of supabase-schema.sql), which
// reads auth.users directly. Auth's own list-users endpoint answered 500 when
// the database was short of memory, so it is only the fallback for a project
// that hasn't run that SQL yet.
async function allUsers(): Promise<User[]> {
  const users: User[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin().rpc('admin_users').range(from, from + PAGE - 1)
    if (error) return allUsersFromAuth()
    const rows = (data ?? []) as {
      id: string; phone: string | null; created_at: string
      phone_confirmed_at: string | null; last_sign_in_at: string | null; signup_source: string | null
    }[]
    users.push(...rows.map(r => ({
      id: r.id,
      phone: r.phone || undefined,
      created_at: r.created_at,
      phone_confirmed_at: r.phone_confirmed_at ?? undefined,
      last_sign_in_at: r.last_sign_in_at ?? undefined,
      user_metadata: r.signup_source ? { signup_source: r.signup_source } : {},
    }) as unknown as User))
    if (rows.length < PAGE) return users
  }
}

async function allUsersFromAuth(): Promise<User[]> {
  const users: User[] = []
  for (let page = 1; page <= 250; page++) {
    const { data, error } = await supabaseAdmin().auth.admin.listUsers({ page, perPage: USERS_PAGE })
    if (error) throw error
    users.push(...data.users)
    if (data.users.length < USERS_PAGE) break
  }
  return users
}

interface EventRow { kind: string; visitor_id: string; source: string }
// A QR scan or visit with the moment it happened, for the by-day view.
interface DatedEventRow extends EventRow { created_at: string }

async function eventsBetween(since: string, until: string): Promise<EventRow[]> {
  const rows: EventRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin()
      .from('site_events')
      .select('kind, visitor_id, source')
      .gte('created_at', since)
      .lt('created_at', until)
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

// Every scan and QR visit since the codes went up, for the QR section's all
// time. Only the printed codes' rows, so a few hundred where site_events as a
// whole has thousands.
async function qrEventsAllTime(): Promise<DatedEventRow[]> {
  const rows: DatedEventRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin()
      .from('site_events')
      .select('kind, visitor_id, source, created_at')
      .in('kind', ['scan', 'visit'])
      .in('source', [...QR_SOURCES])
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

// Each QR code's scans, phones, visitors and sign-ups among the given events
// and finished accounts, then all codes together. signups is null when the
// account list couldn't be read.
function qrCounts(events: EventRow[], signups: User[] | null): QrCountsByCode {
  const count = (fromCode: (source: string | null | undefined) => boolean): QrCounts => {
    const scans = events.filter(e => e.kind === 'scan' && fromCode(e.source))
    const visits = events.filter(e => e.kind === 'visit' && fromCode(e.source))
    return {
      scans: scans.length,
      phones: new Set(scans.map(e => e.visitor_id)).size,
      visitors: new Set(visits.map(e => e.visitor_id)).size,
      signups: signups && signups.filter(u => fromCode(u.user_metadata?.signup_source)).length,
    }
  }
  return {
    ...Object.fromEntries(QR_SOURCES.map(code => [code, count(source => source === code)])),
    all: count(isQrSource),
  } as QrCountsByCode
}

// The same numbers for every Pacific day since the first QR scan, newest first,
// with the days nothing happened on included as zeros. Phones and visitors are
// distinct within the day, so one phone scanning on two days is on both.
// Sign-ups are the accounts made that day, credited to the code they came
// through. signups is null throughout when the account list couldn't be read.
export function qrByDay(events: DatedEventRow[], signups: User[] | null, lastDay: string): { day: string; counts: QrCountsByCode }[] {
  const eventsByDay = new Map<string, DatedEventRow[]>()
  for (const e of events) {
    const day = dayOf(e.created_at)
    eventsByDay.set(day, [...(eventsByDay.get(day) ?? []), e])
  }
  const signupsByDay = new Map<string, User[]>()
  for (const u of signups ?? []) {
    if (!isQrSource(u.user_metadata?.signup_source)) continue
    const day = dayOf(u.created_at)
    signupsByDay.set(day, [...(signupsByDay.get(day) ?? []), u])
  }
  const days = Array.from(new Set([...Array.from(eventsByDay.keys()), ...Array.from(signupsByDay.keys())])).sort()
  if (!days.length) return []
  const out: { day: string; counts: QrCountsByCode }[] = []
  // Capped, so a stray old row can't make this loop for years.
  for (let day = days[0], n = 0; day <= lastDay && n < 400; day = dayAfter(day), n++) {
    out.push({ day, counts: qrCounts(eventsByDay.get(day) ?? [], signups && (signupsByDay.get(day) ?? [])) })
  }
  return out.reverse()
}

async function countLogs(since?: string, until?: string): Promise<number> {
  let query = supabaseAdmin().from('logged_shows').select('id', { count: 'exact', head: true })
  if (since) query = query.gte('created_at', since)
  if (until) query = query.lt('created_at', until)
  const { count, error } = await query
  if (error) throw error
  return count ?? 0
}

interface LogRow {
  id: string
  artist_name: string
  venue: string | null
  stage: string | null
  day: string | null
  performance_rating: number | null
  venue_rating: number | null
  review: string | null
  media_urls: string[] | null
  created_at: string
  profiles: { username: string | null } | { username: string | null }[] | null
}

async function latestLogs(): Promise<AdminLog[]> {
  const { data, error } = await supabaseAdmin()
    .from('logged_shows')
    .select('id, artist_name, venue, stage, day, performance_rating, venue_rating, review, media_urls, created_at, profiles(username)')
    .order('created_at', { ascending: false })
    .limit(LATEST)
  if (error) throw error
  return ((data ?? []) as unknown as LogRow[]).map(row => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
    const rated = row.performance_rating != null && row.venue_rating != null
    return {
      id: row.id,
      username: profile?.username ?? null,
      artistName: row.artist_name,
      stage: row.stage,
      day: row.day,
      venue: row.venue,
      score: rated ? (row.performance_rating! + row.venue_rating!) / 2 : 0,
      review: row.review?.trim() || null,
      photos: row.media_urls?.length ?? 0,
      createdAt: row.created_at,
    }
  })
}

async function signupMethod(): Promise<'phone' | 'email' | null> {
  const { data, error } = await supabaseAdmin()
    .from('app_settings')
    .select('value')
    .eq('key', 'signup_method')
    .maybeSingle()
  if (error) return null // most likely the table hasn't been created yet
  return data?.value === 'email' ? 'email' : 'phone'
}

async function themeSetting(): Promise<'light' | 'dark'> {
  const { data } = await supabaseAdmin()
    .from('app_settings')
    .select('value')
    .eq('key', 'theme')
    .maybeSingle()
  return data?.value === 'dark' ? 'dark' : 'light'
}

// Battle Mode's switch (lib/battleMode.ts). No row means off.
async function battleMode(): Promise<boolean> {
  const { data } = await supabaseAdmin()
    .from('app_settings')
    .select('value')
    .eq('key', 'battle_mode')
    .maybeSingle()
  return data?.value === true
}

// The Wrapped popup's switch and its funnel since it was last switched on:
// distinct phones that saw it, added screenshots, logged a show and signed
// up from it (site_events kind 'wrapped', app/api/wrapped/event).
async function wrappedSummary(): Promise<WrappedSummary> {
  const { data } = await supabaseAdmin()
    .from('app_settings')
    .select('value')
    .eq('key', 'wrapped_popup')
    .maybeSingle()
  const setting = parseWrappedPopup(data?.value)
  const summary: WrappedSummary = {
    on: setting.on,
    since: setting.since,
    endsAt: setting.since ? popupEndsAt(setting).toISOString() : null,
    seen: 0, added: 0, logged: 0, signedUp: 0,
  }
  if (!setting.since) return summary

  const rows: EventRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data: page, error } = await supabaseAdmin()
      .from('site_events')
      .select('kind, visitor_id, source')
      .eq('kind', 'wrapped')
      .gte('created_at', setting.since)
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) { console.error('[admin/stats] wrapped events failed:', error.message); return summary }
    rows.push(...(page ?? []))
    if (!page || page.length < PAGE) break
  }
  const phones = (step: string) => new Set(rows.filter(r => r.source === step).map(r => r.visitor_id)).size
  return { ...summary, seen: phones('seen'), added: phones('added'), logged: phones('logged'), signedUp: phones('signed_up') }
}

// Runs one of the page's reads and, if it fails, says which one: supabase-js
// auth errors often have no readable message ("{}"), which says nothing.
async function step<T>(name: string, run: Promise<T>): Promise<T> {
  try {
    return await run
  } catch (err) {
    const e = err as { name?: string; status?: number; code?: string; message?: string }
    const bits = [e?.name, e?.status, e?.code].filter(Boolean).join(' ')
    const message = e?.message && e.message !== '{}' ? e.message : ''
    throw new Error([name, bits, message].filter(Boolean).join(': '))
  }
}

// One Pacific day's numbers (today when no day is given). The totals and the
// latest lists are as they stand now, whichever day is asked for.
export async function buildAdminStats(day: string = dayOf(new Date())): Promise<AdminStats> {
  const today = day
  const since = startOfDay(day).toISOString()
  const until = startOfDay(dayAfter(day)).toISOString()
  let usersError: string | null = null

  const [users, events, qrEvents, logsToday, logsTotal, logs, method, venueMode, venueReport, wrapped, theme, battle, textsMode, textsReport] = await Promise.all([
    // The account list is the heaviest read here. If it fails the rest of
    // the page still loads, and says so.
    step('allUsers', allUsers()).catch((err: Error) => { usersError = err.message; return [] as User[] }),
    step('eventsBetween', eventsBetween(since, until)),
    // Only the QR section's all-time view needs it, so a failure hides that
    // view rather than the page.
    step('qrEventsAllTime', qrEventsAllTime()).catch((err: Error) => {
      console.error('[admin/stats]', err.message)
      return null
    }),
    step('countLogs(day)', countLogs(since, until)),
    step('countLogs(all)', countLogs()),
    step('latestLogs', latestLogs()),
    step('signupMethod', signupMethod()),
    step('readVenueSyncMode', readVenueSyncMode()),
    step('readVenueSyncReport', readVenueSyncReport()),
    step('wrappedSummary', wrappedSummary()),
    step('themeSetting', themeSetting()),
    step('battleMode', battleMode()),
    step('readReviewTextsMode', readReviewTextsMode()),
    step('readReviewTextsReport', readReviewTextsReport()),
  ])

  // A phone account exists from the moment its code is requested; it only
  // counts as signed up once the code was typed in.
  const finished = (u: User) => !u.phone || !!u.phone_confirmed_at
  // Who counts as a sign-up for the QR codes: any finished account, phone,
  // email or Google, except the retired email accounts.
  const retired = (u: User) => !u.phone && new Date(u.created_at) < PHONE_SIGNUP_LIVE
  const qrSignups = (list: User[]) => usersError ? null : list.filter(u => finished(u) && !retired(u))
  const isToday = (at?: string | null) => !!at && dayOf(at) === today
  const createdToday = users.filter(u => isToday(u.created_at))
  const signedUpToday = createdToday.filter(finished)
  const newNumbers = createdToday.filter(u => !!u.phone)
  const returningPhoneSignIns = users.filter(u => !!u.phone && !isToday(u.created_at) && isToday(u.last_sign_in_at))

  const distinct = (rows: EventRow[]) => new Set(rows.map(r => r.visitor_id)).size
  const scans = events.filter(e => e.kind === 'scan')
  const visits = events.filter(e => e.kind === 'visit')
  const ticketTaps = events.filter(e => e.kind === 'ticket')

  // The newest accounts. From the full list when it loaded; when auth's
  // list fails (it did, after the database ran out of memory) from the
  // profiles table, asking auth for just those few accounts.
  let latestSignups: AdminSignup[]
  if (users.length > 0) {
    const newest = [...users].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, LATEST)
    const { data: profiles } = await supabaseAdmin()
      .from('profiles')
      .select('id, username')
      .in('id', newest.map(u => u.id))
    const usernames = new Map((profiles ?? []).map(p => [p.id as string, p.username as string | null]))
    latestSignups = newest.map(u => ({
      id: u.id,
      username: usernames.get(u.id) ?? null,
      method: u.phone ? 'phone' : 'email',
      fromQr: isQrSource(u.user_metadata?.signup_source),
      unfinished: !finished(u),
      createdAt: u.created_at,
    }))
  } else {
    const { data: recent } = await supabaseAdmin()
      .from('profiles')
      .select('id, username, created_at')
      .order('created_at', { ascending: false })
      .limit(LATEST)
    const found = await Promise.allSettled(
      (recent ?? []).map(p => supabaseAdmin().auth.admin.getUserById(p.id as string)),
    )
    latestSignups = (recent ?? []).map((p, i) => {
      const result = found[i]
      const u = result.status === 'fulfilled' ? result.value.data?.user : null
      return {
        id: p.id as string,
        username: (p.username as string | null) ?? null,
        method: u ? (u.phone ? 'phone' : 'email') : 'phone',
        fromQr: isQrSource(u?.user_metadata?.signup_source),
        unfinished: u ? !finished(u) : false,
        createdAt: p.created_at as string,
      }
    })
  }

  const stats: AdminStats = {
    generatedAt: new Date().toISOString(),
    today: {
      scans: scans.length,
      phonesScanned: distinct(scans),
      opens: visits.length,
      visitors: distinct(visits),
      visitorsFromQr: distinct(visits.filter(e => isQrSource(e.source))),
      // The headline count is phone sign-ups only (Dec 2026, the owner's call);
      // email and Google ones are still in the line under it.
      signups: signedUpToday.filter(u => !!u.phone).length,
      signupsByPhone: signedUpToday.filter(u => !!u.phone).length,
      signupsByEmail: signedUpToday.filter(u => !u.phone).length,
      signupsFromQr: signedUpToday.filter(u => isQrSource(u.user_metadata?.signup_source)).length,
      newNumbers: newNumbers.length,
      unfinishedNumbers: newNumbers.filter(u => !finished(u)).length,
      returningPhoneSignIns: returningPhoneSignIns.length,
      logs: logsToday,
      preludeEur: (newNumbers.length + returningPhoneSignIns.length) * PRELUDE_EUR_PER_CODE,
      ticketTaps: ticketTaps.length,
      ticketPhones: distinct(ticketTaps),
    },
    totals: {
      // Phone accounts only, like today's sign-ups: the retired email accounts
      // still sit in auth.users and would inflate it.
      accounts: users.filter(u => !!u.phone && finished(u)).length,
      logs: logsTotal,
      preludeEurAtLeast: (users.filter(u => !!u.phone).length + returningPhoneSignIns.length) * PRELUDE_EUR_PER_CODE,
    },
    signupMethod: method,
    theme,
    latestLogs: logs,
    latestSignups,
    // The totals only; /admin/venues asks for the per-venue list.
    venueSync: {
      mode: venueMode,
      lastRun: venueReport && {
        ranAt: venueReport.ranAt,
        mode: venueReport.mode,
        durationMs: venueReport.durationMs,
        deadlineHit: venueReport.deadlineHit,
        totals: venueReport.totals,
      },
    },
    wrapped,
    battleMode: battle,
    reviewTexts: { mode: textsMode, configured: preludeConfigured(), lastRun: textsReport },
    qrCodes: {
      day: qrCounts(events, qrSignups(createdToday)),
      allTime: qrEvents && qrCounts(qrEvents, qrSignups(users)),
      byDay: qrEvents && qrByDay(qrEvents, qrSignups(users), today),
    },
    usersError,
  }
  return stats
}

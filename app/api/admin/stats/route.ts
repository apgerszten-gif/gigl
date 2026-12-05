import { NextRequest, NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { refuseUnlessAdmin } from '@/lib/adminAuth'
import type { AdminLog, AdminSignup, AdminStats, WrappedSummary } from '@/lib/adminStats'
import { parseWrappedPopup, popupEndsAt } from '@/lib/wrapped/popup'
import { readVenueSyncMode, readVenueSyncReport } from '@/lib/venues/settings'

// GET /api/admin/stats — everything the admin page (app/admin) shows: today's
// QR funnel, sign-ups, texting and logs, plus the latest logs and sign-ups.
// Admin accounts only (lib/adminAuth.ts).

// supabase-js reads go in the Data Cache without this - see the search route.
export const fetchCache = 'default-no-store'
export const dynamic = 'force-dynamic'

// "Today" is Pacific time, the same day analytics.funnel_by_day uses.
const TIME_ZONE = 'America/Los_Angeles'

// Prelude's US price per code: €0.032 for the verification plus €0.0043 for
// the text itself.
const PRELUDE_EUR_PER_CODE = 0.0363

const LATEST = 25
const PAGE = 1000 // PostgREST's row cap per request
const USERS_PAGE = 200 // auth's list is slower per row; smaller pages fail less when the database is struggling

const dayOf = (at: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(at))

// Midnight today, Pacific time, as an instant.
function startOfToday(): Date {
  const now = new Date()
  const offset = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(now).find(p => p.type === 'timeZoneName')?.value.replace('GMT', '')
  return new Date(`${dayOf(now)}T00:00:00${offset || '+00:00'}`)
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

async function eventsSince(since: string): Promise<EventRow[]> {
  const rows: EventRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin()
      .from('site_events')
      .select('kind, visitor_id, source')
      .gte('created_at', since)
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

async function countLogs(since?: string): Promise<number> {
  let query = supabaseAdmin().from('logged_shows').select('id', { count: 'exact', head: true })
  if (since) query = query.gte('created_at', since)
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

export async function GET(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  const since = startOfToday().toISOString()
  const today = dayOf(new Date())
  let usersError: string | null = null

  try {
    const [users, events, logsToday, logsTotal, logs, method, venueMode, venueReport, wrapped, theme, battle] = await Promise.all([
      // The account list is the heaviest read here. If it fails the rest of
      // the page still loads, and says so.
      step('allUsers', allUsers()).catch((err: Error) => { usersError = err.message; return [] as User[] }),
      step('eventsSince', eventsSince(since)),
      step('countLogs(today)', countLogs(since)),
      step('countLogs(all)', countLogs()),
      step('latestLogs', latestLogs()),
      step('signupMethod', signupMethod()),
      step('readVenueSyncMode', readVenueSyncMode()),
      step('readVenueSyncReport', readVenueSyncReport()),
      step('wrappedSummary', wrappedSummary()),
      step('themeSetting', themeSetting()),
      step('battleMode', battleMode()),
    ])

    // A phone account exists from the moment its code is requested; it only
    // counts as signed up once the code was typed in.
    const finished = (u: User) => !u.phone || !!u.phone_confirmed_at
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
        fromQr: u.user_metadata?.signup_source === 'qr',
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
          fromQr: u?.user_metadata?.signup_source === 'qr',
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
        visitorsFromQr: distinct(visits.filter(e => e.source === 'qr')),
        signups: signedUpToday.length,
        signupsByPhone: signedUpToday.filter(u => !!u.phone).length,
        signupsByEmail: signedUpToday.filter(u => !u.phone).length,
        signupsFromQr: signedUpToday.filter(u => u.user_metadata?.signup_source === 'qr').length,
        newNumbers: newNumbers.length,
        unfinishedNumbers: newNumbers.filter(u => !finished(u)).length,
        returningPhoneSignIns: returningPhoneSignIns.length,
        logs: logsToday,
        preludeEur: (newNumbers.length + returningPhoneSignIns.length) * PRELUDE_EUR_PER_CODE,
        ticketTaps: ticketTaps.length,
        ticketPhones: distinct(ticketTaps),
      },
      totals: {
        accounts: users.filter(finished).length,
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
      usersError,
    }
    return NextResponse.json(stats)
  } catch (err) {
    console.error('[admin/stats] failed:', err)
    // Admin accounts only reach this far, so the cause is safe to show.
    const cause = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : ''
    return NextResponse.json({ error: cause ? `Couldn't load the numbers: ${cause}` : "Couldn't load the numbers." }, { status: 500 })
  }
}

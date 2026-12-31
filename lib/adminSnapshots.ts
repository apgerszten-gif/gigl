import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { buildAdminStats, dayBefore, dayOf } from '@/lib/adminStatsBuild'
import type { AdminSnapshot, AdminSnapshotDay, AdminStats } from '@/lib/adminStats'

// A copy of /admin as each Pacific day ended, kept in public.admin_snapshots
// (end of supabase-schema.sql; no read policy, so only the service role sees
// it). Written by /api/cron/admin-snapshot just after midnight Pacific and
// read by /admin/history. Server only.
//
// A copy never holds anyone's username or review: deleting an account or a
// log promises they're gone, and a copy would keep them. It holds the ids,
// and readSnapshot() looks the words up as they are now, so whatever has been
// deleted since comes back as "Deleted". Copies saved before December 30 2026
// did hold them until the update at the end of supabase-schema.sql is run;
// what they hold is never shown.

const TABLE = 'admin_snapshots'

// 42P01: the table hasn't been created yet.
export const isMissingTable = (error: { code?: string; message?: string }) =>
  error.code === '42P01' || /does not exist|schema cache/i.test(error.message ?? '')

async function openReports(): Promise<number | null> {
  const { count, error } = await supabaseAdmin()
    .from('reports')
    .select('id', { count: 'exact', head: true })
    .is('resolved_at', null)
  return error ? null : count ?? 0
}

// The day that most recently finished, Pacific time.
export const lastFullDay = () => dayBefore(dayOf(new Date()))

function withoutNames(stats: AdminStats): AdminStats {
  return {
    ...stats,
    latestLogs:    stats.latestLogs.map(log => ({ ...log, username: null, review: null })),
    latestSignups: stats.latestSignups.map(s => ({ ...s, username: null })),
  }
}

async function withNamesNow(stats: AdminStats): Promise<AdminStats> {
  const bare = withoutNames(stats)
  const admin = supabaseAdmin()
  const [logs, people] = await Promise.all([
    admin.from('logged_shows').select('id, review, profiles(username)').in('id', bare.latestLogs.map(l => l.id)),
    admin.from('profiles').select('id, username').in('id', bare.latestSignups.map(s => s.id)),
  ])
  if (logs.error) throw logs.error
  if (people.error) throw people.error

  type LogNow = { id: string; review: string | null; profiles: { username: string | null } | { username: string | null }[] | null }
  const logNow = new Map(((logs.data ?? []) as unknown as LogNow[]).map(l => [l.id, l]))
  const personNow = new Map((people.data ?? []).map(p => [p.id as string, p.username as string | null]))
  return {
    ...bare,
    latestLogs: bare.latestLogs.map(log => {
      const now = logNow.get(log.id)
      if (!now) return { ...log, deleted: true }
      const profile = Array.isArray(now.profiles) ? now.profiles[0] : now.profiles
      return { ...log, username: profile?.username ?? null, review: now.review?.trim() || null }
    }),
    latestSignups: bare.latestSignups.map(s => personNow.has(s.id)
      ? { ...s, username: personNow.get(s.id) ?? null }
      : { ...s, deleted: true }),
  }
}

export async function takeSnapshot(day: string = lastFullDay()): Promise<AdminSnapshot> {
  const [stats, reports] = await Promise.all([buildAdminStats(day), openReports()])
  const snapshot: AdminSnapshot = { day, takenAt: stats.generatedAt, stats: withoutNames(stats), openReports: reports }
  const { error } = await supabaseAdmin()
    .from(TABLE)
    .upsert({ day, taken_at: snapshot.takenAt, snapshot }, { onConflict: 'day' })
  if (error) throw new Error(isMissingTable(error) ? 'admin_snapshots table missing: run its SQL in Supabase' : error.message)
  return snapshot
}

// Every saved day, newest first, with its headline numbers.
export async function listSnapshots(): Promise<AdminSnapshotDay[]> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select('day, taken_at, scans:snapshot->stats->today->scans, visitors:snapshot->stats->today->visitors, signups:snapshot->stats->today->signups, logs:snapshot->stats->today->logs')
    .order('day', { ascending: false })
    .limit(1000)
  if (error) throw error
  return (data ?? []).map(r => ({
    day: r.day as string,
    takenAt: r.taken_at as string,
    scans: Number(r.scans ?? 0),
    visitors: Number(r.visitors ?? 0),
    signups: Number(r.signups ?? 0),
    logs: Number(r.logs ?? 0),
  }))
}

export async function readSnapshot(day: string): Promise<AdminSnapshot | null> {
  const { data, error } = await supabaseAdmin()
    .from(TABLE)
    .select('snapshot')
    .eq('day', day)
    .maybeSingle()
  if (error) throw error
  const snapshot = data?.snapshot as AdminSnapshot | undefined
  return snapshot ? { ...snapshot, stats: await withNamesNow(snapshot.stats) } : null
}

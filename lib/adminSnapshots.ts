import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { buildAdminStats, dayBefore, dayOf } from '@/lib/adminStatsBuild'
import type { AdminSnapshot, AdminSnapshotDay } from '@/lib/adminStats'

// A copy of /admin as each Pacific day ended, kept in public.admin_snapshots
// (end of supabase-schema.sql; no read policy, so only the service role sees
// it). Written by /api/cron/admin-snapshot just after midnight Pacific and
// read by /admin/history. Server only.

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

export async function takeSnapshot(day: string = lastFullDay()): Promise<AdminSnapshot> {
  const [stats, reports] = await Promise.all([buildAdminStats(day), openReports()])
  const snapshot: AdminSnapshot = { day, takenAt: stats.generatedAt, stats, openReports: reports }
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
  return (data?.snapshot as AdminSnapshot | undefined) ?? null
}

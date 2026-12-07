import { NextRequest, NextResponse } from 'next/server'
import { refuseUnlessAdmin } from '@/lib/adminAuth'
import { takeSnapshot } from '@/lib/adminSnapshots'

// Saves a copy of /admin for the Pacific day that just ended, for
// /admin/history (lib/adminSnapshots.ts). Scheduled from vercel.json at 08:10
// UTC, which is just after midnight Pacific in winter and just after 1am in
// summer: either way the day before is over.
//
// Callers: Vercel Cron (Bearer CRON_SECRET), or an admin, who can add
// ?day=YYYY-MM-DD to save (or redo) a particular day. A day redone later
// has the same day's numbers, but its totals and latest lists are as of the
// redo, and its returning phone sign-ins undercount (only each account's
// latest sign-in is known).
export const maxDuration = 60
export const dynamic     = 'force-dynamic'
export const fetchCache  = 'default-no-store'

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  const fromCron = !!secret && req.headers.get('authorization') === `Bearer ${secret}`
  if (!fromCron) {
    const refused = await refuseUnlessAdmin(req)
    if (refused) return refused
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: 'Snapshots are not configured.' }, { status: 500 })
  }

  const day = req.nextUrl.searchParams.get('day') ?? undefined
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return NextResponse.json({ error: 'day must be YYYY-MM-DD' }, { status: 400 })
  }

  try {
    const snapshot = await takeSnapshot(day)
    console.log('[admin-snapshot] saved', snapshot.day, snapshot.stats.today)
    return NextResponse.json({ day: snapshot.day, takenAt: snapshot.takenAt, today: snapshot.stats.today })
  } catch (err) {
    console.error('[admin-snapshot] failed:', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't save the snapshot." }, { status: 500 })
  }
}

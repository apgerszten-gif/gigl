import { NextRequest, NextResponse } from 'next/server'
import { refuseUnlessAdmin } from '@/lib/adminAuth'
import { isMissingTable, listSnapshots, readSnapshot } from '@/lib/adminSnapshots'

// GET /api/admin/snapshots — the days /admin was saved on, newest first;
// with ?day=YYYY-MM-DD, that day's whole copy. For /admin/history. Admin
// accounts only. Answers { days: null } before the table's SQL has been run.
export const fetchCache = 'default-no-store'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  const day = req.nextUrl.searchParams.get('day')
  try {
    if (day) {
      const snapshot = await readSnapshot(day)
      return snapshot
        ? NextResponse.json({ snapshot })
        : NextResponse.json({ error: 'No snapshot for that day.' }, { status: 404 })
    }
    return NextResponse.json({ days: await listSnapshots() })
  } catch (err) {
    const e = err as { code?: string; message?: string }
    if (isMissingTable(e)) return NextResponse.json({ days: null })
    console.error('[admin/snapshots] failed:', err)
    return NextResponse.json({ error: e?.message ?? "Couldn't load the snapshots." }, { status: 500 })
  }
}

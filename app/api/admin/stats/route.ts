import { NextRequest, NextResponse } from 'next/server'
import { refuseUnlessAdmin } from '@/lib/adminAuth'
import { buildAdminStats } from '@/lib/adminStatsBuild'

// GET /api/admin/stats — everything the admin page (app/admin) shows for
// today (lib/adminStatsBuild.ts). Admin accounts only (lib/adminAuth.ts).

// supabase-js reads go in the Data Cache without this - see the search route.
export const fetchCache = 'default-no-store'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  try {
    return NextResponse.json(await buildAdminStats())
  } catch (err) {
    console.error('[admin/stats] failed:', err)
    // Admin accounts only reach this far, so the cause is safe to show.
    const cause = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : ''
    return NextResponse.json({ error: cause ? `Couldn't load the numbers: ${cause}` : "Couldn't load the numbers." }, { status: 500 })
  }
}

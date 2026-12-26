import { NextRequest, NextResponse } from 'next/server'
import { refuseUnlessAdmin } from '@/lib/adminAuth'
import { getAuthenticatedUserId } from '@/lib/apiAuth'
import { UUID } from '@/lib/moderation'
import { loadReviewTexts, markTexted, skipShows, stopTexting, undoTexted } from '@/lib/reviewTexts'

// /api/admin/review-texts - the morning-after texts an admin sends from their
// own phone (lib/reviewTexts.ts), for /admin/texts and its link on /admin.
// Admin accounts only (lib/adminAuth.ts): GET answers with phone numbers.
// Nothing here sends a text.
//
//   GET                              { due, texted }
//       ?count=1                     { due: how many }, for /admin's link
//   POST { action, showIds }         'texted' once Messages has been opened,
//                                    'undo' to put them back on the list,
//                                    'skip' to settle a show without a text
//   POST { action: 'stop', userId }  they replied STOP

export const dynamic    = 'force-dynamic'
export const fetchCache = 'default-no-store'

const MAX_SHOWS = 50

const BY_SHOW: Record<string, (ids: string[]) => Promise<void>> = {
  texted: markTexted,
  undo:   undoTexted,
  skip:   skipShows,
}

export async function GET(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  try {
    const senderId = (await getAuthenticatedUserId(req))!
    const list = await loadReviewTexts(senderId)
    return NextResponse.json(req.nextUrl.searchParams.get('count') ? { due: list.due.length } : list)
  } catch (err) {
    console.error('[admin/review-texts] loading failed:', err)
    return NextResponse.json({ error: "Couldn't load the texts." }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const refused = await refuseUnlessAdmin(req)
  if (refused) return refused

  const body = await req.json().catch(() => null)
  const action = body?.action
  try {
    if (action === 'stop') {
      if (typeof body.userId !== 'string' || !UUID.test(body.userId)) {
        return NextResponse.json({ error: 'Not a person.' }, { status: 400 })
      }
      await stopTexting(body.userId)
      return NextResponse.json({ ok: true })
    }

    const change = typeof action === 'string' && Object.hasOwn(BY_SHOW, action) ? BY_SHOW[action] : null
    if (!change) return NextResponse.json({ error: 'action is texted, undo, skip or stop.' }, { status: 400 })
    const ids: unknown = body.showIds
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_SHOWS || !ids.every(id => typeof id === 'string' && UUID.test(id))) {
      return NextResponse.json({ error: 'Not a list of saved shows.' }, { status: 400 })
    }
    await change(ids as string[])
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error(`[admin/review-texts] ${action} failed:`, err)
    return NextResponse.json({ error: "Couldn't save that. Try again." }, { status: 500 })
  }
}

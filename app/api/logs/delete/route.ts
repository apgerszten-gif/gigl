import { NextRequest, NextResponse } from 'next/server'
import { getAuthenticatedUserId } from '@/lib/apiAuth'
import { removeOwnLog, UUID } from '@/lib/moderation'

// POST /api/logs/delete { id } - deletes one of the signed-in person's own
// logs, with its comments, likes, reactions and tags (see
// lib/moderation.ts). The browser can't do this itself once the log has a
// battle matchup: matchups block the delete and people can't remove them.
export async function POST(req: NextRequest) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('[logs/delete] SUPABASE_SERVICE_ROLE_KEY is not set')
    return NextResponse.json({ error: "Deleting isn't available right now." }, { status: 503 })
  }

  const userId = await getAuthenticatedUserId(req)
  if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })

  const body = await req.json().catch(() => null) as { id?: unknown } | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!UUID.test(id)) return NextResponse.json({ error: 'Which show?' }, { status: 400 })

  try {
    const removed = await removeOwnLog(userId, id)
    if (!removed) return NextResponse.json({ error: 'That show is already gone.' }, { status: 404 })
  } catch (err) {
    console.error(`[logs/delete] ${userId} ${id}:`, err)
    return NextResponse.json({ error: "Couldn't delete it. Try again in a minute." }, { status: 500 })
  }

  return NextResponse.json({ deleted: true })
}

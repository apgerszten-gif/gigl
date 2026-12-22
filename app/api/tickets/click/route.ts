import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { SEND_ONCE_HEADER } from '@/lib/supabaseFetch'
import { isCountedHost } from '@/lib/visitor'

// POST /api/tickets/click - someone tapped "Get tickets" on an upcoming show
// (components/ShowRows.tsx). A site_events row of kind 'ticket' with the
// show's id as its source, so /admin can count taps and a show id's prefix
// says whose link it was (tm- Ticketmaster, venue- a venue's own site).
// Production hosts only and written with the service role, like visits.
//
// Needs the 'ticket' kind added to site_events' check (end of
// supabase-schema.sql). Until that's run, inserts fail and are only logged.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHOW_ID = /^[\w.:-]{1,200}$/

export async function POST(req: NextRequest) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return new NextResponse(null, { status: 204 })
  if (!isCountedHost(req.headers.get('host'))) return new NextResponse(null, { status: 204 })

  const body = await req.json().catch(() => null) as { visitorId?: unknown; showId?: unknown } | null
  const visitorId = typeof body?.visitorId === 'string' && UUID.test(body.visitorId) ? body.visitorId : null
  const showId = typeof body?.showId === 'string' && SHOW_ID.test(body.showId) ? body.showId : null
  if (!visitorId || !showId) return NextResponse.json({ error: 'Bad click.' }, { status: 400 })

  const { error } = await supabaseAdmin()
    .from('site_events')
    .insert({ kind: 'ticket', visitor_id: visitorId, source: showId })
    // Sent once, or a slow answer counts it up to three times.
    .setHeader(SEND_ONCE_HEADER, '10000')
  if (error) console.error('[tickets/click] not recorded:', error.message)

  return new NextResponse(null, { status: 204 })
}

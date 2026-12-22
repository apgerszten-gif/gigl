import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { SEND_ONCE_HEADER } from '@/lib/supabaseFetch'
import { isCountedHost, type QrSource } from '@/lib/visitor'

// Where a QR code lands (app/qr for the original code, app/qr/tee for the
// T-shirts, app/qr/car for the parking-lot cards). Counts the scan with the
// code's source, then sends the phone on to the feed tagged ?src=<source>,
// so the visit it turns into, and any sign-up after it, are credited to that
// code as well (lib/visitor.ts).
//
// The scan is counted on the server before any page loads, so it includes
// people whose phone gave up on festival signal before the feed appeared -
// the gap between scans and visits is exactly them. Link-preview bots are
// left out. Each phone gets a random id in a cookie so a repeat scan can be
// told apart from a new person; nothing else about the phone is kept.

const OLD_HOST = 'gigl-review.vercel.app'
const HOME     = 'https://www.gigl.space'
const COOKIE   = 'gigl_scanner'

// Until the end of Saturday Dec 19 2026 (the nimino weekend, midnight
// Pacific), every code lands on the nimino page (app/nimino) instead of the
// feed. Only scans reach it: nothing else links there. After that, the feed.
const NIMINO_UNTIL = Date.parse('2026-12-20T08:00:00Z')

// Ahead of that, the goodnoise holiday party at Lodge Room (Thu Dec 17): until
// 5pm Pacific on Friday, every code opens the venue page, whose past shows are
// that night's acts, each with its own Log button.
const LODGE_UNTIL = Date.parse('2026-12-19T01:00:00Z')
const LODGE_PAGE  = '/venues?name=Lodge+Room&city=Highland+Park'

const BOTS = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|embedly|curl|wget/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function handleScan(req: NextRequest, source: QrSource) {
  // Only the old address is sent across to the new one. Anywhere else the
  // redirect stays on the origin that answered, so /qr works in local dev
  // and on preview deployments.
  const origin = req.headers.get('host') === OLD_HOST ? HOME : req.nextUrl.origin
  const now = Date.now()
  const landing = new URL(now < LODGE_UNTIL ? LODGE_PAGE : now < NIMINO_UNTIL ? '/nimino' : '/feed', origin)
  landing.searchParams.set('src', source)
  const res = NextResponse.redirect(landing, 307)

  if (BOTS.test(req.headers.get('user-agent') ?? '')) return res
  if (!isCountedHost(req.headers.get('host'))) return res
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error(`[qr:${source}] SUPABASE_SERVICE_ROLE_KEY is not set; scan not recorded`)
    return res
  }

  let scanner = req.cookies.get(COOKIE)?.value
  if (!scanner || !UUID.test(scanner)) {
    scanner = crypto.randomUUID()
    res.cookies.set(COOKIE, scanner, {
      maxAge: 60 * 60 * 24 * 365, httpOnly: true, secure: true, sameSite: 'lax', path: '/',
    })
  }

  // Awaited, because a function can be frozen as soon as it has responded -
  // but capped, so a slow database costs a scan at most a second and never
  // the redirect itself.
  const insert = supabaseAdmin()
    .from('site_events')
    .insert({ kind: 'scan', visitor_id: scanner, source })
    // Sent once, or a slow answer counts the scan up to three times.
    .setHeader(SEND_ONCE_HEADER, '10000')
    .then(({ error }) => { if (error) console.error(`[qr:${source}] scan not recorded:`, error.message) })
  await Promise.race([insert, new Promise(resolve => setTimeout(resolve, 1000))])

  return res
}

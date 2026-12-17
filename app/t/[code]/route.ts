import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { savedShowIdFromCode } from '@/lib/reviewLink'

// GET /t/<code> - the link in a review text (lib/reviewTexts.ts, lib/reviewLink.ts).
// Forwards to the rating screen for the saved show the code names, the same
// screen "Rate it" on the Feed's "How was it?" card opens. A code that isn't
// one, a show that's gone, or a reminder the person dismissed ("Didn't go")
// lands on the Feed instead.

export const dynamic = 'force-dynamic'
export const fetchCache = 'default-no-store'

function to(req: NextRequest, path: string) {
  const res = NextResponse.redirect(new URL(path, req.nextUrl.origin), 307)
  res.headers.set('Cache-Control', 'no-store')
  return res
}

export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const id = savedShowIdFromCode(params.code)
  if (!id) return to(req, '/feed')

  try {
    const { data, error } = await supabaseAdmin()
      .from('saved_shows')
      .select('show_id, artist, venue, show_date, image_url, dismissed_at')
      .eq('id', id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data || data.dismissed_at) return to(req, '/feed')

    const q = new URLSearchParams({ artistId: data.show_id, artistName: data.artist, venue: data.venue, showDate: data.show_date })
    if (data.image_url) q.set('image', data.image_url)
    return to(req, `/log-show?${q.toString()}`)
  } catch (err) {
    // A link in a text should never land on an error page.
    console.error('[t] saved show lookup failed:', err instanceof Error ? err.message : err)
    return to(req, '/feed')
  }
}

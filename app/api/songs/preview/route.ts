import { NextRequest, NextResponse } from 'next/server'

// GET /api/songs/preview?id=… - redirects to a fresh 30-second Deezer preview
// for a track (stored links expire, so the id is what's kept).
export const fetchCache = 'default-no-store'

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!/^\d{1,12}$/.test(id)) return new NextResponse(null, { status: 400 })
  try {
    const res = await fetch(`https://api.deezer.com/track/${id}`, { signal: AbortSignal.timeout(6_000) })
    const preview = res.ok ? ((await res.json()) as { preview?: string }).preview : null
    if (preview?.startsWith('https://')) return NextResponse.redirect(preview)
  } catch { /* fall through */ }
  return new NextResponse(null, { status: 404 })
}

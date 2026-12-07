import { NextRequest, NextResponse } from 'next/server'
import { PlaylistError, playlistIdFrom, readPlaylist } from '@/lib/wrapped/playlist'

// POST /api/wrapped/playlist { url } - the artists on a Spotify playlist,
// most songs first: the Wrapped flow's "paste your Top Songs link", in place
// of a screenshot (lib/wrapped/playlist.ts). Open to people without an
// account, like /api/wrapped/read, so it's rate-limited per address.

export const dynamic = 'force-dynamic'

// /api/wrapped/match looks up at most 30 names.
const MAX_ARTISTS = 30

// Per address, in this instance's memory: a speed bump against a script.
const READS_PER_WINDOW = 10
const WINDOW_MS = 10 * 60 * 1000
const recentReads = new Map<string, number[]>()

function allowRead(address: string): boolean {
  const now = Date.now()
  const times = (recentReads.get(address) ?? []).filter(t => now - t < WINDOW_MS)
  if (times.length >= READS_PER_WINDOW) { recentReads.set(address, times); return false }
  times.push(now)
  recentReads.set(address, times)
  return true
}

export async function POST(req: NextRequest) {
  const address = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!allowRead(address)) {
    return NextResponse.json({ error: 'Too many tries in a row. Give it a few minutes.' }, { status: 429 })
  }

  const body = await req.json().catch(() => null) as { url?: unknown } | null
  const input = typeof body?.url === 'string' ? body.url.slice(0, 500) : ''
  const id = input ? await playlistIdFrom(input) : null
  if (!id) {
    return NextResponse.json({ error: "That isn't a Spotify playlist link. In Spotify, open Your Top Songs, tap ••• then Share, then Copy link." }, { status: 400 })
  }

  try {
    const playlist = await readPlaylist(id)
    if (playlist.artists.length === 0) {
      return NextResponse.json({ error: "That playlist has no songs we could read. Add a screenshot instead." }, { status: 422 })
    }
    return NextResponse.json({
      name:    playlist.name,
      songs:   playlist.songs,
      artists: playlist.artists.slice(0, MAX_ARTISTS),
      total:   playlist.artists.length,
    })
  } catch (err) {
    const message = err instanceof PlaylistError ? err.message : "Couldn't read that playlist. Add a screenshot instead."
    if (!(err instanceof PlaylistError)) console.error('[wrapped/playlist] failed:', err)
    return NextResponse.json({ error: message }, { status: 502 })
  }
}

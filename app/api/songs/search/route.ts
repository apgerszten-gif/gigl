import { NextRequest, NextResponse } from 'next/server'
import type { ProfileSong } from '@/lib/profileSong'

// GET /api/songs/search?q=… - tracks for the profile song picker, from
// Deezer's keyless search. Nothing is kept here.
export const fetchCache = 'default-no-store'

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80)
  if (q.length < 2) return NextResponse.json({ songs: [] })
  try {
    const res = await fetch(`https://api.deezer.com/search/track?limit=8&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json() as { data?: { id: number; title: string; artist?: { name: string }; album?: { cover_small?: string } }[] }
    const songs: ProfileSong[] = (json.data ?? []).map(t => ({
      id: t.id, title: t.title, artist: t.artist?.name ?? '', cover: t.album?.cover_small ?? '',
    }))
    return NextResponse.json({ songs })
  } catch (err) {
    console.error('songs/search failed:', err)
    return NextResponse.json({ error: 'Song search is temporarily unavailable.' }, { status: 502 })
  }
}

// Reading a Spotify playlist link, for the Wrapped flow's "paste your Top
// Songs link". Spotify's Web API won't open playlists Spotify made (Wrapped's
// "Your Top Songs" is one), and a new app is capped at five users anyway, so
// this reads the playlist's public embed page (open.spotify.com/embed/...),
// which carries every song with all its credited artists, collaborators
// included, as JSON in its __NEXT_DATA__ script. No sign-in, no key.
//
// It is reading Spotify's page, not an API: Spotify can change or block it
// at any time, which is why the screenshot stays as the fallback. The embed
// lists at most 100 songs, which is exactly a Top Songs playlist. Nothing
// is stored: the artists' names go on to /api/wrapped/match like a
// screenshot's.

const PLAYLIST_ID = /^[A-Za-z0-9]{22}$/

export interface PlaylistRead {
  name:    string
  songs:   number
  // Everyone credited, most songs first, then in playlist order.
  artists: { name: string; songs: number }[]
}

export class PlaylistError extends Error {}

// The playlist's id from what was pasted: an open.spotify.com link (any
// ?si=, locale prefix or /embed/), a spotify:playlist: URI, a spotify.link
// short link (followed to where it lands), or the bare id.
export async function playlistIdFrom(input: string): Promise<string | null> {
  const text = input.trim()
  if (PLAYLIST_ID.test(text)) return text
  const uri = text.match(/^spotify:playlist:([A-Za-z0-9]{22})$/)
  if (uri) return uri[1]

  const found = text.match(/https?:\/\/[^\s]+/)
  if (!found) return null
  let url: URL
  try { url = new URL(found[0]) } catch { return null }

  if (url.hostname === 'open.spotify.com') {
    const id = url.pathname.match(/\/playlist\/([A-Za-z0-9]{22})/)
    return id ? id[1] : null
  }
  // The share sheet on some phones hands out spotify.link short links.
  if (url.hostname === 'spotify.link' || url.hostname === 'spotify.app.link') {
    try {
      const res = await fetch(url, { redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(8000) })
      const landed = res.url.match(/open\.spotify\.com\/(?:[a-z-]+\/)?playlist\/([A-Za-z0-9]{22})/)
      if (landed) return landed[1]
      const html = await res.text()
      const inPage = html.match(/open\.spotify\.com\/(?:[a-z-]+\/)?playlist\/([A-Za-z0-9]{22})/)
      return inPage ? inPage[1] : null
    } catch {
      return null
    }
  }
  return null
}

interface EmbedTrack { title?: unknown; subtitle?: unknown }

export async function readPlaylist(id: string): Promise<PlaylistRead> {
  let html: string
  try {
    const res = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GiglBot/1.0; +https://www.gigl.space)', 'Accept-Language': 'en' },
    })
    if (res.status === 404) throw new PlaylistError("Spotify couldn't find that playlist. Check the link?")
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    html = await res.text()
  } catch (err) {
    if (err instanceof PlaylistError) throw err
    console.error('[wrapped/playlist] embed fetch failed:', err)
    throw new PlaylistError("Couldn't reach Spotify just now. Try again, or add a screenshot instead.")
  }

  const script = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  let entity: { name?: unknown; title?: unknown; trackList?: unknown } | undefined
  try {
    entity = script ? JSON.parse(script[1])?.props?.pageProps?.state?.data?.entity : undefined
  } catch {
    entity = undefined
  }
  const tracks = Array.isArray(entity?.trackList) ? entity!.trackList as EmbedTrack[] : null
  if (!tracks) {
    console.error('[wrapped/playlist] no track list on the embed page for', id)
    throw new PlaylistError("Couldn't read that playlist. Add a screenshot instead.")
  }

  // Each song's artists are one string, joined by a comma and a no-break
  // space; a comma inside a name ("Tyler, The Creator") has a plain space.
  const counts = new Map<string, { name: string; songs: number; first: number }>()
  tracks.forEach((track, i) => {
    if (typeof track?.subtitle !== 'string') return
    const names = track.subtitle.split(/, /).map(n => n.replace(/ /g, ' ').trim()).filter(Boolean)
    for (const name of Array.from(new Set(names))) {
      const key = name.toLowerCase()
      const entry = counts.get(key)
      if (entry) entry.songs += 1
      else counts.set(key, { name, songs: 1, first: i })
    }
  })

  const artists = Array.from(counts.values())
    .sort((a, b) => b.songs - a.songs || a.first - b.first)
    .map(({ name, songs }) => ({ name, songs }))
  const name = typeof entity?.name === 'string' ? entity.name : typeof entity?.title === 'string' ? entity.title : 'Your playlist'
  return { name, songs: tracks.length, artists }
}

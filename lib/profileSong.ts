// The song on a profile (profiles.song, end of supabase-schema.sql, run by
// hand). Only Deezer's track id is kept for audio: its preview links expire,
// so /api/songs/preview looks a fresh one up each time someone taps play.
export interface ProfileSong {
  id:     number
  title:  string
  artist: string
  cover:  string
}

export function parseSong(v: unknown): ProfileSong | null {
  const s = v as Partial<ProfileSong> | null
  return s && typeof s.id === 'number' && typeof s.title === 'string' && typeof s.artist === 'string'
    ? { id: s.id, title: s.title, artist: s.artist, cover: typeof s.cover === 'string' ? s.cover : '' }
    : null
}

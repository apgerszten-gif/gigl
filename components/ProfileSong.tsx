'use client'

import { useEffect, useRef, useState } from 'react'
import { Music2, Pause, Pencil, Play, Plus } from 'lucide-react'
import { Sheet } from '@/components/Sheet'
import { createClient } from '@/lib/supabase/client'
import { parseSong, type ProfileSong } from '@/lib/profileSong'
import { ErrorNote, fieldInput, inputBox } from '@/components/ui'

// The slim strip at the foot of a profile card: cover, title, artist, and a
// tap-to-play 30-second preview (never autoplays). On your own profile
// (`userId`) it has a pencil, and an "Add a profile song" row while empty.
// `compact` is the tile on the right of your header, a third of its width: a
// centred play button (pencil beside it), the title (2 lines at most) and the
// artist (3).
export function ProfileSongStrip({ song: initial, userId, compact = false }: { song: ProfileSong | null; userId?: string; compact?: boolean }) {
  const [song, setSong] = useState(initial)
  const [playing, setPlaying] = useState(false)
  const [picking, setPicking] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const audio = useRef<HTMLAudioElement | null>(null)

  useEffect(() => () => { audio.current?.pause() }, [])

  function toggle() {
    if (!song) return
    if (!audio.current) {
      audio.current = new Audio(`/api/songs/preview?id=${song.id}`)
      audio.current.onended = () => setPlaying(false)
      audio.current.onerror = () => setPlaying(false)
    }
    if (playing) { audio.current.pause(); setPlaying(false) }
    else { void audio.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false)) }
  }

  async function choose(next: ProfileSong | null) {
    audio.current?.pause(); audio.current = null; setPlaying(false)
    const before = song
    setSong(next); setPicking(false); setSaveFailed(false)
    if (!userId) return
    const { error } = await createClient().from('profiles').update({ song: next }).eq('id', userId)
    // Back to what's stored, with the picker open again to say so.
    if (error) { console.error('saving the profile song failed:', error.message); setSong(before); setSaveFailed(true); setPicking(true) }
  }

  function closePicker() { setPicking(false); setSaveFailed(false) }

  if (!song && !userId) return null

  return (
    <>
      {song && compact ? (
        <div className="ml-auto flex w-1/3 flex-shrink-0 flex-col items-center gap-1.5 rounded-card bg-ink/5 px-2 py-2 text-center leading-tight">
          <span className="relative flex w-full justify-center">
            <button type="button" onClick={toggle} aria-label={playing ? 'Pause preview' : 'Play 30-second preview'}
              className="w-7 h-7 flex-shrink-0 rounded-full bg-accent text-cream flex items-center justify-center">
              {playing ? <Pause className="w-3 h-3" fill="currentColor" strokeWidth={0} /> : <Play className="w-3 h-3 ml-0.5" fill="currentColor" strokeWidth={0} />}
            </button>
            {userId && (
              <button type="button" onClick={() => setPicking(true)} aria-label="Change profile song"
                className="absolute top-1/2 -translate-y-1/2 p-1 text-ink-faint" style={{ left: 'calc(50% + 18px)' }}>
                <Pencil className="w-3 h-3" />
              </button>
            )}
          </span>
          <span className="w-full min-w-0">
            <p className="line-clamp-2 break-words text-[12px] font-semibold">{song.title}</p>
            <p className="line-clamp-3 break-words text-[11px] text-ink-muted">{song.artist}</p>
          </span>
        </div>
      ) : song ? (
        <div className="flex items-center gap-2.5 border-t border-ink/10 pt-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {song.cover ? <img src={song.cover} alt="" className="w-8 h-8 rounded flex-shrink-0" /> : <Music2 className="w-8 h-8 p-1.5 text-ink-faint" />}
          <p className="flex-1 min-w-0 truncate text-[13px] leading-tight">
            <span className="font-semibold">{song.title}</span>
            <span className="text-ink-muted"> · {song.artist}</span>
          </p>
          <button type="button" onClick={toggle} aria-label={playing ? 'Pause preview' : 'Play 30-second preview'}
            className="w-8 h-8 flex-shrink-0 rounded-full bg-accent text-cream flex items-center justify-center">
            {playing ? <Pause className="w-3.5 h-3.5" fill="currentColor" strokeWidth={0} /> : <Play className="w-3.5 h-3.5 ml-0.5" fill="currentColor" strokeWidth={0} />}
          </button>
          {userId && (
            <button type="button" onClick={() => setPicking(true)} aria-label="Change profile song" className="p-1 text-ink-faint">
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : compact ? (
        <button type="button" onClick={() => setPicking(true)}
          className="ml-auto flex w-1/3 flex-shrink-0 flex-col items-center justify-center gap-1 rounded-card bg-ink/5 px-2 py-3 text-[12px] font-semibold text-accent">
          <Plus className="w-4 h-4" strokeWidth={2.5} /> Add a song
        </button>
      ) : (
        <button type="button" onClick={() => setPicking(true)}
          className="flex w-full items-center gap-2 border-t border-ink/10 pt-3 text-[13px] font-semibold text-accent">
          <Plus className="w-4 h-4" strokeWidth={2.5} /> Add a profile song
        </button>
      )}
      {picking && <SongPicker current={song} saveFailed={saveFailed} onPick={choose} onClose={closePicker} />}
    </>
  )
}

function SongPicker({ current, saveFailed, onPick, onClose }: { current: ProfileSong | null; saveFailed: boolean; onPick: (s: ProfileSong | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<ProfileSong[]>([])
  const [error, setError] = useState(false)

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return }
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/songs/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal })
        const json = await res.json()
        setError(!res.ok)
        setResults(((json.songs ?? []) as unknown[]).flatMap(s => parseSong(s) ?? []))
      } catch { /* superseded */ }
    }, 300)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q])

  return (
    <Sheet title="Profile song" blurb="Shows on your profile with a 30-second preview." onClose={onClose}>
      <label className={`${inputBox} block px-4 py-2.5 mt-3 focus-within:ring-2 focus-within:ring-accent/40`}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a song or artist" autoFocus className={fieldInput} />
      </label>
      {saveFailed && <div className="mt-3"><ErrorNote>Couldn&apos;t save that. Try again.</ErrorNote></div>}
      {error && <p className="mt-2 text-xs text-danger">Search is unavailable right now.</p>}
      <ul className="mt-2">
        {results.map(s => (
          <li key={s.id}>
            <button type="button" onClick={() => onPick(s)} className="flex w-full items-center gap-2.5 py-2 text-left">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.cover ? <img src={s.cover} alt="" className="w-8 h-8 rounded flex-shrink-0" /> : <Music2 className="w-8 h-8 p-1.5 text-ink-faint" />}
              <span className="min-w-0 truncate text-[13px]"><span className="font-semibold">{s.title}</span><span className="text-ink-muted"> · {s.artist}</span></span>
            </button>
          </li>
        ))}
      </ul>
      {current && <button type="button" onClick={() => onPick(null)} className="mt-2 text-[12px] text-ink-faint underline underline-offset-[3px]">Remove song</button>}
      <p className="mt-3 text-[10px] text-ink-faint">Songs and previews via Deezer.</p>
    </Sheet>
  )
}

// Your own strip: reads your song itself (its own query, so a profiles table
// without the column can't break You), then shows it with the pencil.
export function MyProfileSong({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const [song, setSong] = useState<ProfileSong | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    createClient().from('profiles').select('song').eq('id', userId).single()
      .then(({ data, error }) => {
        // Unread isn't "no song": leave the tile out rather than offer to add
        // one. 42703 is the column not being there yet.
        if (!live || (error && error.code !== '42703')) return
        setSong(parseSong((data as { song?: unknown } | null)?.song))
      })
    return () => { live = false }
  }, [userId])
  return song === undefined ? null : <ProfileSongStrip song={song} userId={userId} compact={compact} />
}

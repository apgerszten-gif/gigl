'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { ArtistPhoto, Card, Chip, DateTag, Place } from '@/components/ui'
import { useArtistImages } from '@/lib/useArtistImages'
import { createClient } from '@/lib/supabase/client'
import { nameKey } from '@/lib/nameKey'
import { loadSavedShows, type SavedShow } from '@/lib/savedShows'
import { fetchFollowedNames } from '@/lib/followedNames'
import { readWrappedArtists, type SavedWrapped } from '@/lib/wrapped/artists'
import { SpotifyMark } from './WrappedPopup'

// "Your 2026 Wrapped" on You: the artists someone kept from their Wrapped
// (lib/wrapped/artists.ts), how many of them they've logged a show by, what
// they've saved and followed, and the next saved show. "Open" goes back to
// their Coming up / Were you there? lists without a new screenshot
// (/feed?wrapped=open, components/wrapped/WrappedFlow.tsx). Shown only to
// someone who has been through the flow.

// Logged as "Gracie Abrams" or "Gracie Abrams with Role Model" both count.
function byArtist(logged: string, artist: string): boolean {
  const l = nameKey(logged)
  const a = nameKey(artist)
  return l === a || l.startsWith(`${a} `)
}

export function WrappedCard({ logs }: {
  // Your logs, as You already has them.
  logs: { artist_name: string }[]
}) {
  const { user } = useAuth()
  const [saved, setSaved]       = useState<SavedWrapped | null>(null)
  const [upcoming, setUpcoming] = useState<SavedShow[]>([])
  // null until known; stays null if follows can't be read.
  const [followed, setFollowed] = useState<Set<string> | null>(null)

  // The session's copy of the account can be an hour old, so a list added to
  // the account since (by scripts/backfill-wrapped-artists.mjs, or on another
  // phone) is read fresh from the server.
  useEffect(() => {
    if (!user) return
    let live = true
    setSaved(readWrappedArtists(user))
    createClient().auth.getUser()
      .then(({ data }) => { if (live && data.user) setSaved(readWrappedArtists(data.user)) })
      .catch(() => { /* keep the session's copy */ })
    return () => { live = false }
  }, [user])

  useEffect(() => {
    if (!user || !saved) return
    let live = true
    loadSavedShows(user.id)
      .then(({ upcoming: next }) => { if (live) setUpcoming(next) })
      .catch(err => console.error('Wrapped card saved shows failed:', err))
    fetchFollowedNames(user.id)
      .then(list => { if (live) setFollowed(new Set(list.filter(f => f.kind === 'artist').map(f => nameKey(f.name)))) })
      .catch(() => { /* no follows table yet: leave the chip out */ })
    return () => { live = false }
  }, [user, saved])

  if (!saved || saved.artists.length === 0) return null
  return <WrappedCardView saved={saved} logs={logs} upcoming={upcoming} followed={followed} />
}

// The card itself, without loading anything, so the style guide (/design)
// can show it with sample data.
export function WrappedCardView({ saved, logs, upcoming, followed }: {
  saved:    SavedWrapped
  logs:     { artist_name: string }[]
  upcoming: SavedShow[]
  // Followed artists' name keys; null hides the Following chip.
  followed: Set<string> | null
}) {
  const artists = useMemo(() => saved?.artists.map(a => a.name) ?? [], [saved])
  const photo = useArtistImages(artists)

  const seen      = new Set(artists.filter(a => logs.some(l => byArtist(l.artist_name, a))))
  const loggedFor = logs.filter(l => artists.some(a => byArtist(l.artist_name, a))).length
  const theirs    = upcoming.filter(s => artists.some(a => byArtist(s.artist, a)))
  const next      = theirs[0] ?? null
  const following = followed ? artists.filter(a => followed.has(nameKey(a))).length : null
  const ordered   = [...artists].sort((a, b) => Number(seen.has(b)) - Number(seen.has(a)))

  return (
    <Link href="/feed?wrapped=open" className="block" aria-label={`Your ${saved.season} Wrapped: open your shows`}>
      <Card className="p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-accent-light">
            <SpotifyMark className="w-3.5 h-3.5" />
            <span className="font-mono text-[11px] font-bold uppercase tracking-label">Your {saved.season} Wrapped</span>
          </span>
          <span className="flex items-center gap-0.5 text-[11px] font-semibold text-ink-muted">
            Open <ChevronRight className="w-3.5 h-3.5" strokeWidth={2.25} />
          </span>
        </div>

        <div>
          <p className="font-display text-[22px] font-bold leading-tight tracking-tight">
            Seen <span className="text-accent">{seen.size}</span> of your {artists.length} live<span className="text-accent">.</span>
          </p>
          <div className="mt-2 flex gap-1" aria-hidden="true">
            {artists.map((name, i) => (
              <span key={name} className={`h-1.5 flex-1 rounded-full ${i < seen.size ? 'bg-accent' : 'bg-ink/15'}`} />
            ))}
          </div>
        </div>

        {/* Seen live first, in colour; the rest dimmed until there's a log. */}
        {/* One row of eight on any phone; past eight, the last slot says how
            many more. */}
        <div className="grid grid-cols-8 gap-1.5" aria-hidden="true">
          {(ordered.length > 8 ? ordered.slice(0, 7) : ordered).map(name => (
            <div key={name} className={seen.has(name) ? '' : 'opacity-40 grayscale'}>
              <ArtistPhoto name={name} src={photo(name)} className="w-full aspect-square" iconSize={12} />
            </div>
          ))}
          {ordered.length > 8 && (
            <span className="aspect-square rounded-card border border-ink/20 flex items-center justify-center text-[11px] font-semibold text-ink-muted">
              +{ordered.length - 7}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Chip compact>{loggedFor} logged</Chip>
          <Chip compact>{theirs.length} {theirs.length === 1 ? 'show' : 'shows'} saved</Chip>
          {following != null && (
            <Chip compact>{following === artists.length ? `Following all ${artists.length}` : `Following ${following}`}</Chip>
          )}
        </div>

        {next && (
          <div className="rounded-card bg-paper/70 p-2.5 flex items-center gap-2.5">
            <ArtistPhoto name={next.artist} src={next.image_url ?? photo(next.artist)} className="w-11 h-11" iconSize={14}>
              <DateTag isoDate={next.show_date} />
            </ArtistPhoto>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-label text-ink-faint">Next up, saved</p>
              <p className="font-display text-[14px] font-bold leading-tight truncate">{next.artist}</p>
              <Place compact>{[next.venue, next.city, next.state].filter(Boolean).join(', ')}</Place>
            </div>
          </div>
        )}
      </Card>
    </Link>
  )
}

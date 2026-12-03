'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, Share2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/AuthProvider'
import { ArtistPhoto, Card, Chip, DateTag, Place, btnPrimary, btnSecondary } from '@/components/ui'
import { useArtistImages } from '@/lib/useArtistImages'
import { createClient } from '@/lib/supabase/client'
import { nameKey } from '@/lib/nameKey'
import { loadSavedShows, type SavedShow } from '@/lib/savedShows'
import { fetchFollowedNames } from '@/lib/followedNames'
import { readWrappedArtists, type SavedWrapped } from '@/lib/wrapped/artists'
import { SpotifyMark } from './WrappedPopup'
import { WrappedShare } from './WrappedShare'
import { MAX_REST, MAX_SHOWS, MAX_TOP, type ShareCardData } from '@/lib/wrapped/shareCard'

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

export function WrappedCard({ logs, invite = false, hero = false }: {
  // Your logs, as You already has them. Left out (the Feed), they're read here.
  logs?: { artist_name: string }[]
  // With no list yet (or signed out), show the short "add your Wrapped"
  // version that opens the popup, rather than nothing. The Feed does; You
  // doesn't.
  invite?: boolean
  // The Feed's top-of-screen version for someone who finished Wrapped: the
  // Instagram share is the card (WrappedShareHero) and the stats move behind
  // "See your shows". The count sheet comes up when they tap it.
  hero?: boolean
}) {
  const { user, loading } = useAuth()
  const [saved, setSaved]       = useState<SavedWrapped | null>(null)
  const [checked, setChecked]   = useState(false)
  const [upcoming, setUpcoming] = useState<SavedShow[]>([])
  // null until known; stays null if follows can't be read.
  const [followed, setFollowed] = useState<Set<string> | null>(null)
  const [ownLogs, setOwnLogs]   = useState<{ artist_name: string }[]>([])
  const [shareData, setShareData] = useState<ShareCardData | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [counting, setCounting] = useState(false)

  useEffect(() => {
    if (loading) return
    if (!user) { setSaved(readWrappedArtists(null)); setChecked(true) }
  }, [loading, user])

  // Only when the page didn't hand them over.
  useEffect(() => {
    if (logs || !user || !saved) return
    let live = true
    createClient().from('logged_shows').select('artist_name').eq('user_id', user.id)
      .then(({ data }) => { if (live && data) setOwnLogs(data) })
    return () => { live = false }
  }, [logs, user, saved])

  // The session's copy of the account can be an hour old, so a list added to
  // the account since (by scripts/backfill-wrapped-artists.mjs, or on another
  // phone) is read fresh from the server.
  useEffect(() => {
    if (!user) return
    let live = true
    setSaved(readWrappedArtists(user))
    setChecked(true)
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

  // The story card (components/wrapped/WrappedShare.tsx) for someone who has
  // already finished the flow. Their logs are read when they tap, with the
  // date and venue the card prints.
  async function openShare() {
    if (!user || !saved || preparing) return
    setPreparing(true)
    try {
      const { data } = await createClient().from('logged_shows')
        .select('artist_name, venue, city, show_date')
        .eq('user_id', user.id)
        .order('show_date', { ascending: false, nullsFirst: false })
        .limit(200)
      const built = buildShareData(saved, data ?? [], upcoming)
      setShareData(built)
      // The hero shows how many they've seen first, when it's more than none.
      setCounting(hero && built.total > 0)
    } finally {
      setPreparing(false)
    }
  }

  if (!checked) return null
  if (!user || !saved || saved.artists.length === 0) return invite ? <WrappedInvite /> : null
  const names = saved.artists.map(a => a.name)
  const going = names.filter(a => upcoming.some(u => byArtist(u.artist, a))).length
  return (
    <>
      {hero
        ? <WrappedShareHero saved={saved} logs={logs ?? ownLogs} onShare={openShare} sharing={preparing} />
        : <WrappedCardView saved={saved} logs={logs ?? ownLogs} upcoming={upcoming} followed={followed} onShare={openShare} sharing={preparing} />}
      {shareData && counting && (
        <WrappedCountSheet seen={shareData.total} total={names.length} going={going} onContinue={() => setCounting(false)} onClose={() => { setCounting(false); setShareData(null) }} />
      )}
      {shareData && !counting && <WrappedShare data={shareData} signedIn onFinish={() => setShareData(null)} />}
    </>
  )
}

// The Feed's version once Wrapped is done: the Instagram share is the card.
// The small card is a picture of the story image, so it keeps that image's
// own dark colours in both palettes.
export function WrappedShareHero({ saved, logs, onShare, sharing = false }: {
  saved:   SavedWrapped
  logs:    { artist_name: string }[]
  onShare: () => void
  sharing?: boolean
}) {
  const router = useRouter()
  const artists = saved.artists.map(a => a.name)
  const seen = artists.filter(a => logs.some(l => byArtist(l.artist_name, a)))
  const lines = [...seen, ...artists.filter(a => !seen.includes(a))].slice(0, 3)
  return (
    <Card className="p-3.5 space-y-2.5 relative overflow-hidden">
      <div className="grid grid-cols-[1fr_92px] gap-3.5 items-start">
        <div className="space-y-3">
          <span className="flex items-center gap-1.5 text-accent-light">
            <SpotifyMark className="w-3.5 h-3.5" />
            <span className="font-mono text-[11px] font-bold uppercase tracking-label">Your {saved.season} Wrapped</span>
          </span>
          <p className="font-display text-[25px] font-bold leading-[1.08] tracking-tight">
            Post it to your story<span className="text-accent">.</span>
          </p>
        </div>
        <div aria-hidden="true" className="rotate-3 h-[128px] rounded-[9px] px-[7px] py-[9px] overflow-hidden shadow-riso" style={{ background: '#1B1612', color: '#EDE4D1', border: '1px solid rgba(237,228,209,0.14)' }}>
          <p className="font-display text-[9px] font-bold">Gigl<span style={{ color: '#BF734A' }}>/</span></p>
          <p className="font-display text-[9px] font-bold leading-[1.1] my-1.5">
            {seen.length > 0 ? `${seen.length} of my top artists.` : 'My top artists.'}
            <br /><span style={{ color: '#BF734A' }}>{seen.length > 0 ? 'Seen live.' : 'Now on stage.'}</span>
          </p>
          {lines.map(name => (
            <p key={name} className="font-display text-[6.5px] font-bold mb-1 truncate" style={{ borderTop: '1px solid rgba(237,228,209,0.14)', paddingTop: 3, opacity: seen.includes(name) ? 1 : 0.4 }}>{name}</p>
          ))}
        </div>
      </div>
      <button type="button" onClick={onShare} disabled={sharing} className={`${btnPrimary} w-full py-3.5 text-sm ${sharing ? 'opacity-70' : ''}`}>
        <Share2 className="w-[18px] h-[18px]" strokeWidth={2.25} /> Share to Instagram
      </button>
      <button type="button" onClick={() => router.push('/feed?wrapped=open')} className="mx-auto flex items-center gap-0.5 text-[12px] font-semibold text-ink-muted">
        Take me back to Gigl x Wrapped <ChevronRight className="w-3.5 h-3.5" strokeWidth={2.25} />
      </button>
    </Card>
  )
}

// What shows first after the tap: how many of their artists they've seen,
// counting up, then on to the card picker.
function WrappedCountSheet({ seen, total, going, onContinue, onClose }: {
  seen: number; total: number; going: number
  onContinue: () => void
  onClose: () => void
}) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (seen <= 0) return
    const timer = setInterval(() => setShown(n => (n >= seen ? n : n + 1)), 280)
    return () => clearInterval(timer)
  }, [seen])
  return (
    <div className="fixed inset-0 z-[100] flex items-end bg-scrim" onClick={onClose}>
      <div role="dialog" aria-label="Your Wrapped" onClick={e => e.stopPropagation()} className="w-full max-w-md mx-auto rounded-t-[22px] bg-cream border-t border-ink/15 px-5 pt-6 pb-8 text-center space-y-3">
        <span className="flex items-center justify-center gap-1.5 text-accent-light">
          <SpotifyMark className="w-3.5 h-3.5" />
          <span className="font-mono text-[11px] font-bold uppercase tracking-label">Your Wrapped</span>
        </span>
        <p className="font-slab text-[84px] leading-[0.85] text-accent" aria-label={`${seen}`}>{shown}</p>
        <p className="font-display text-[24px] font-bold leading-tight tracking-tight">
          of your top {total} seen live<span className="text-accent">.</span>
        </p>
        <div className="flex gap-1" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i < shown ? 'bg-accent' : 'bg-ink/15'}`} />
          ))}
        </div>
        {going > 0 && <p className="text-[12.5px] text-ink-muted">{going} more {going === 1 ? 'is' : 'are'} on your saved list.</p>}
        <button type="button" onClick={onContinue} className={`${btnPrimary} w-full py-3.5 text-sm`}>Pick a card to share</button>
      </div>
    </div>
  )
}

// What the story card prints, from the kept list and what they've logged and
// saved since. A show counts when it's by one of their kept artists.
function buildShareData(
  saved: SavedWrapped,
  logs: { artist_name: string; venue: string | null; city: string | null; show_date: string | null }[],
  upcoming: SavedShow[],
): ShareCardData {
  const artists = saved.artists.map(a => a.name)
  const seenShows = logs.filter(l => artists.some(a => byArtist(l.artist_name, a)))
  const seen = new Set(artists.filter(a => seenShows.some(l => byArtist(l.artist_name, a))))
  const going = new Set(artists.filter(a => upcoming.some(s => byArtist(s.artist, a))))
  return {
    total: seen.size,
    shows: seenShows.slice(0, MAX_SHOWS).map(l => ({
      date:   l.show_date ?? '',
      artist: artists.find(a => byArtist(l.artist_name, a)) ?? l.artist_name,
      venue:  [l.venue, l.city].filter(Boolean).join(', '),
      rank:   saved.artists.findIndex(a => byArtist(l.artist_name, a.name)) + 1 || null,
    })),
    rest: artists.filter(a => !seen.has(a)).slice(0, MAX_REST),
    top: saved.artists.slice(0, MAX_TOP).map(a => ({
      artist: a.name,
      status: seen.has(a.name) ? 'live' as const : going.has(a.name) ? 'going' as const : '' as const,
    })),
  }
}

// Before someone has a list: the card's header, and a way to add one. A full
// page load to /feed?wrapped=1, which opens the popup wherever it's tapped.
export function WrappedInvite() {
  const season = String(new Date().getFullYear())
  return (
    <a href="/feed?wrapped=1" className="block" aria-label="Add your Wrapped">
      <Card className="p-3.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-accent-light">
            <SpotifyMark className="w-3.5 h-3.5" />
            <span className="font-mono text-[11px] font-bold uppercase tracking-label">Your {season} Wrapped</span>
          </span>
          <span className="flex items-center gap-0.5 text-[11px] font-semibold text-ink-muted">
            Add <ChevronRight className="w-3.5 h-3.5" strokeWidth={2.25} />
          </span>
        </div>
        <p className="font-display text-[17px] font-bold leading-tight tracking-tight">
          Which of your top artists have you seen live<span className="text-accent">?</span>
        </p>
        <p className="text-[12px] leading-snug text-ink-muted">
          Add your Spotify Wrapped or Apple Music Replay, and see who&apos;s playing near you.
        </p>
      </Card>
    </a>
  )
}

// The card itself, without loading anything, so the style guide (/design)
// can show it with sample data.
export function WrappedCardView({ saved, logs, upcoming, followed, onShare, sharing = false }: {
  saved:    SavedWrapped
  logs:     { artist_name: string }[]
  upcoming: SavedShow[]
  // Followed artists' name keys; null hides the Following chip.
  followed: Set<string> | null
  // Adds a Share button under the card (a sibling, not inside its link).
  onShare?: () => void
  sharing?: boolean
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
    <div className="space-y-2">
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
    {onShare && (
      <button type="button" onClick={onShare} disabled={sharing} className={`${btnSecondary} w-full py-3 text-xs ${sharing ? 'opacity-70' : ''}`}>
        <Share2 className="w-4 h-4" strokeWidth={2.25} /> Share your Wrapped to Instagram
      </button>
    )}
    </div>
  )
}

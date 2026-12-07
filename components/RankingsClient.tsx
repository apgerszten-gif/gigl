'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronRight, Search, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { BattleModeCard } from '@/components/BattleModeCard'
import { BattleRecordBadge } from '@/components/BattleRecordBadge'
import { useBattleMode } from '@/lib/battleMode'
import { AppHeader } from '@/components/AppHeader'
import { Logo } from '@/components/Logo'
import { RankingDetailSheet } from '@/components/RankingDetailSheet'
import BottomNav from '@/components/BottomNav'
import { ArtistPhoto, Card, Chip, EmptyState, Label, Stars, inputBox } from '@/components/ui'
import { useAuth } from '@/components/AuthProvider'
import { nameKey } from '@/lib/nameKey'
import { timeQuery } from '@/lib/queryTiming'
import { useArtistImages } from '@/lib/useArtistImages'
import { artistHref } from '@/lib/showLinks'
import {
  defaultRankMetric, loadRankings, rankMetricsFor, sortRankings,
  type ArtistRanking, type RankMetric,
} from '@/lib/rankings'

// Rankings is one list: artists, ranked on everyone's ratings. The All
// activity / Following and Artist rankings / Venue rankings bars that sat
// above it were taken out to simplify the page (Dec 2026); lib/rankings.ts
// still works out venues and a followed-people ranking if either comes back.
//
// What the stars rank on is kept in the URL (?by=both), so a shared link or a
// reload opens the same list. The default (see lib/rankings.ts) is left out.
// Older links' ?view=venues and ?filter=following are dropped here.
function rankingsUrl(metric: RankMetric): string {
  return metric === defaultRankMetric('artists') ? '/rankings' : `/rankings?by=${metric}`
}

// "Based on 111 ratings from everyone on Gigl." Whose ratings the list is
// built from, said outright: people couldn't tell whether Rankings came from
// their friends or from everyone.
function basisLine(ratings: number): string {
  return `Based on ${ratings} ${ratings === 1 ? 'rating' : 'ratings'} from everyone on Gigl.`
}

export function RankingsClient({ initial, initialMetric }: {
  initial:       ArtistRanking[]
  initialMetric: RankMetric
}) {
  const router   = useRouter()
  const supabase = createClient()
  const { user } = useAuth()

  const [rankings, setRankings] = useState<ArtistRanking[]>(initial)
  const [metric, setMetric]     = useState<RankMetric>(initialMetric)
  const [query, setQuery]       = useState('')
  // The card whose "N shows" or "N ratings" is open, in a sheet over the list.
  const [detail, setDetail]     = useState<{ name: string; showIds: string[]; mode: 'shows' | 'ratings' } | null>(null)
  const closeDetail = useCallback(() => setDetail(null), [])
  const [battleModeUnlocked, setBattleModeUnlocked]   = useState(false)
  const [battleCardDismissed, setBattleCardDismissed] = useState(false)
  const [battleAggMap, setBattleAggMap] = useState<Record<string, { wins: number; losses: number }>>({})
  // The /admin switch (lib/battleMode.ts): off hides the card and the
  // win-loss badges for everyone, and the records aren't read.
  const battleMode = useBattleMode()
  const showBattle = battleMode.on && battleModeUnlocked

  useEffect(() => {
    window.history.replaceState(null, '', rankingsUrl(metric))
  }, [metric])

  // Rankings has no built-in refresh — a visitor only ever saw a snapshot
  // from the moment they loaded the page. Subscribe to every insert/update/
  // delete on logged_shows and re-rank so a new rating anywhere shows up
  // here live, without the visitor needing to reload.
  useEffect(() => {
    const channel = supabase
      .channel('rankings-logged_shows')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'logged_shows' }, async () => {
        setRankings((await loadRankings(supabase)).artists)
      })
      .subscribe()

    return () => { void supabase.removeChannel(channel) }
  }, [])

  // Rankings is server-rendered and user-agnostic, so battle_mode_unlocked/
  // battle_card_dismissed (needed only for the entry-point card below) are
  // fetched client-side.
  useEffect(() => {
    if (!user) return
    timeQuery('rankings:profiles', supabase.from('profiles').select('battle_mode_unlocked, battle_card_dismissed').eq('id', user.id).single())
      .then(({ data }) => {
        setBattleModeUnlocked(!!data?.battle_mode_unlocked)
        // Ratchet, never downgrade: AuthProvider hands out a new `user`
        // object on every auth event (including background token refreshes),
        // re-running this fetch — it must never un-dismiss a card the user
        // already closed this session (same fix as the feed page's card).
        setBattleCardDismissed(prev => prev || !!data?.battle_card_dismissed)
      })
  }, [user])

  function dismissBattleCard() {
    setBattleCardDismissed(true)
    if (user) {
      void supabase.from('profiles').update({ battle_card_dismissed: true }).eq('id', user.id)
    }
  }

  // Each artist's all-time battle record across every user, summed over all
  // their shows - a public consensus view, never any one user's own record
  // (that's Profile's job). Battles are fought between shows, so records are
  // kept per show id. Only read, and only shown, once the viewer has Battle
  // Mode: to a new account a "3-1" trophy explains nothing, and tapping it
  // used to answer with a gate ("unlocks once you've logged 10 shows").
  useEffect(() => {
    if (!showBattle) return
    const artistOf = new Map<string, string>()
    rankings.forEach(a => a.showIds.forEach(id => artistOf.set(id, a.key)))
    const showIds = Array.from(artistOf.keys())
    if (showIds.length === 0) return
    timeQuery(`rankings:battle_records(${showIds.length} shows)`, supabase.from('battle_records').select('artist_id, wins, losses').in('artist_id', showIds))
      .then(({ data }) => {
        const map: Record<string, { wins: number; losses: number }> = {}
        data?.forEach(r => {
          const key = artistOf.get(r.artist_id)
          if (!key) return
          const cur = map[key] ?? { wins: 0, losses: 0 }
          map[key] = { wins: cur.wins + r.wins, losses: cur.losses + r.losses }
        })
        setBattleAggMap(map)
      })
  }, [rankings, showBattle])

  // Ranks are taken before the search narrows the list, so a search shows
  // where something actually stands ("#12"), not its place among matches.
  const typed = nameKey(query)
  const artists = sortRankings(rankings, metric)
    .map((row, i) => ({ row, rank: i + 1 }))
    .filter(({ row }) => !typed || nameKey(row.name).includes(typed))

  const artistImage = useArtistImages(artists.map(a => a.row.name))
  const total = rankings.length
  const ratingCount = rankings.reduce((sum, row) => sum + row.count, 0)

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      {/* The Feed's header, logo and photo, and straight into the search: no
          bars or title above the list, the dock already says it's Rankings. */}
      <AppHeader>
        <Logo href="/feed" />
      </AppHeader>
      <h1 className="sr-only">Artist rankings</h1>

      <div className="px-5 pt-3 space-y-2.5">
        <label className={`${inputBox} shadow-riso flex items-center gap-2 px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent/40`}>
          <Search className="w-4 h-4 text-ink-muted flex-shrink-0" strokeWidth={1.75} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setQuery('') }}
            placeholder="Search artists"
            aria-label="Search artists"
            enterKeyHint="search"
            autoComplete="off"
            className="flex-1 min-w-0 bg-transparent text-base text-ink placeholder:text-ink-faint focus:outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="-m-1 p-1 text-ink-muted">
              <X className="w-4 h-4" strokeWidth={2} />
            </button>
          )}
        </label>

        {/* What the stars rank on: Performance or Venue alone, or the two
            averaged. Performance leads. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Label className="mr-0.5">Rank by</Label>
          {rankMetricsFor('artists').map(option => (
            <button key={option.value} type="button" aria-pressed={metric === option.value} onClick={() => setMetric(option.value)}>
              <Chip active={metric === option.value}>{option.label}</Chip>
            </button>
          ))}
        </div>

        {total > 0 && (
          <p className="text-[12px] leading-snug text-ink-muted">{basisLine(ratingCount)}</p>
        )}
      </div>

      <main className="px-5 pt-4 space-y-3">
        {showBattle && !battleCardDismissed && (
          <BattleModeCard onDismiss={dismissBattleCard} onEnter={() => router.push('/battle')} />
        )}

        {total === 0 && <EmptyState>No ratings yet</EmptyState>}
        {total > 0 && artists.length === 0 && (
          <EmptyState>No artist with ratings matches &ldquo;{query.trim()}&rdquo;.</EmptyState>
        )}

        {artists.map(({ row, rank }) => (
          <RowLink key={row.key} href={artistHref(row.name)}>
            <Card className="p-3 flex items-center gap-3">
              <RankNumber rank={rank} />
              <ArtistPhoto name={row.name} src={artistImage(row.name)} className="w-14 h-14" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold leading-tight truncate">{row.name}</h3>
                  <Stars score={row.scores[metric]} size={12} />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <Counts shows={row.shows} ratings={row.count} onOpen={mode => setDetail({ name: row.name, showIds: row.showIds, mode })} />
                  {showBattle && battleAggMap[row.key] && (
                    <BattleRecordBadge
                      wins={battleAggMap[row.key].wins}
                      losses={battleAggMap[row.key].losses}
                      unlocked={battleModeUnlocked}
                      context="aggregate"
                      artistName={row.name}
                    />
                  )}
                </div>
              </div>
            </Card>
          </RowLink>
        ))}

      </main>

      <BottomNav />

      {detail && (
        <RankingDetailSheet
          list="artists"
          mode={detail.mode}
          name={detail.name}
          showIds={detail.showIds}
          metric={metric}
          userIds={null}
          onClose={closeDetail}
        />
      )}
    </div>
  )
}

// A whole card that opens a page. Not an <a>: the battle record inside an
// artist's card is a button of its own, and a button can't sit inside a link.
function RowLink({ href, children }: { href: string; children: React.ReactNode }) {
  const router = useRouter()
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => router.push(href)}
      onKeyDown={e => { if (e.key === 'Enter') router.push(href) }}
      className="block cursor-pointer"
    >
      {children}
    </div>
  )
}

function RankNumber({ rank }: { rank: number }) {
  return (
    <span className={`font-slab leading-none w-7 flex-shrink-0 text-center text-accent ${rank > 99 ? 'text-xl' : 'text-3xl'}`}>
      {rank}
    </span>
  )
}

// "N shows" and "N ratings", each opening what's behind it in a sheet. They
// sit inside a card that opens the artist's page, so a tap here
// stops before it reaches the card.
function Counts({ shows, ratings, onOpen }: {
  shows: number; ratings: number; onOpen: (mode: 'shows' | 'ratings') => void
}) {
  const chip = (mode: 'shows' | 'ratings', label: string) => (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); onOpen(mode) }}
      onKeyDown={e => e.stopPropagation()}
      aria-label={`See ${label.toLowerCase()}`}
    >
      <Chip>
        <span className="inline-flex items-center gap-0.5">
          {label}
          <ChevronRight className="w-2.5 h-2.5 -mr-0.5" strokeWidth={2.5} />
        </span>
      </Chip>
    </button>
  )
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {chip('shows', `${shows} ${shows === 1 ? 'show' : 'shows'}`)}
      {chip('ratings', `${ratings} ${ratings === 1 ? 'rating' : 'ratings'}`)}
    </span>
  )
}

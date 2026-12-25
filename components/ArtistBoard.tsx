'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search, Star, X } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { BattleModeCard } from '@/components/BattleModeCard'
import { BattleRecordBadge } from '@/components/BattleRecordBadge'
import { LeaderRow, PickerPill } from '@/components/LeadersParts'
import { Sheet } from '@/components/Sheet'
import { Stage } from '@/components/Stage'
import { ArtistPhoto, Chip, EmptyState, iconBtn, inputBox } from '@/components/ui'
import { useBattleMode } from '@/lib/battleMode'
import { nameKey } from '@/lib/nameKey'
import { timeQuery } from '@/lib/queryTiming'
import { MIN_ARTIST_RATINGS, rankMetricsFor, sortRankings, type ArtistRanking, type RankMetric } from '@/lib/rankings'
import { artistHref } from '@/lib/showLinks'
import { createClient } from '@/lib/supabase/client'
import { useArtistImages } from '@/lib/useArtistImages'

const ratingCount = (n: number) => `${n} ${n === 1 ? 'rating' : 'ratings'}`

// Leaders, Artists: ranked on everyone's stars, from MIN_ARTIST_RATINGS up.
export function ArtistBoard({ rankings, metric, onMetricChange, images }: {
  rankings: ArtistRanking[]
  metric: RankMetric
  onMetricChange: (metric: RankMetric) => void
  // Photos the server already found, so the screens don't open blank.
  images: Record<string, string>
}) {
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const closePicker = useCallback(() => setPicking(false), [])

  // Ranks are taken before a search narrows the list, so it shows where
  // someone stands, not their place among the matches.
  const artists = useMemo(
    () => sortRankings(rankings.filter(r => r.count >= MIN_ARTIST_RATINGS), metric).map((row, i) => ({ row, rank: i + 1 })),
    [rankings, metric],
  )
  const found = useArtistImages(artists.map(a => a.row.name))
  const image = (row: ArtistRanking) => found(row.name) ?? images[row.key] ?? null
  const battle = useArtistBattles(rankings)

  const options = rankMetricsFor('artists')
  const searching = query != null
  const typed = nameKey(query ?? '')
  const listed = searching ? artists.filter(({ row }) => nameKey(row.name).includes(typed)) : artists.slice(3)

  return (
    <>
      {searching ? (
        <div className="px-5 pt-2.5 pb-1.5">
          <label className={`${inputBox} flex items-center gap-2 px-3 py-2 focus-within:ring-2 focus-within:ring-accent/40`}>
            <Search className="w-4 h-4 text-ink-muted flex-shrink-0" strokeWidth={1.75} />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setQuery(null) }}
              placeholder="Search artists"
              aria-label="Search artists"
              enterKeyHint="search"
              autoComplete="off"
              className="flex-1 min-w-0 bg-transparent text-base text-ink placeholder:text-ink-faint focus:outline-none"
            />
            <button type="button" onClick={() => setQuery(null)} aria-label="Close search" className="-m-1 p-1 text-ink-muted">
              <X className="w-4 h-4" strokeWidth={2} />
            </button>
          </label>
        </div>
      ) : (
        <Stage
          acts={artists.slice(0, 3).map(({ row, rank }) => ({
            key: row.key, rank, name: row.name, initial: row.name.charAt(0).toUpperCase(), image: image(row), href: artistHref(row.name),
            detail: (
              <>
                <Star aria-hidden="true" className="inline w-[11px] h-[11px] -mt-0.5 mr-0.5 fill-current text-accent-light" />
                {row.scores[metric].toFixed(1)} · {ratingCount(row.count)}
              </>
            ),
          }))}
        >
          <PickerPill label="Choose what artists are ranked on" onClick={() => setPicking(true)}>
            {options.find(o => o.value === metric)!.label}
          </PickerPill>
          <button type="button" onClick={() => setQuery('')} aria-label="Search artists" className={`${iconBtn} w-[42px] h-[42px] flex-shrink-0 inline-flex items-center justify-center text-ink`}>
            <Search className="w-[18px] h-[18px]" strokeWidth={2} />
          </button>
        </Stage>
      )}

      <div className={`px-5 relative ${searching ? '' : '-mt-2.5'}`}>
        {battle.card}
        {artists.length === 0 ? (
          <EmptyState>No artist has {MIN_ARTIST_RATINGS} ratings yet.</EmptyState>
        ) : searching && listed.length === 0 ? (
          <EmptyState>No artist with {MIN_ARTIST_RATINGS} or more ratings matches &ldquo;{query.trim()}&rdquo;.</EmptyState>
        ) : (
          <ol>
            {listed.map(({ row, rank }) => (
              <LeaderRow
                key={row.key}
                rank={rank}
                href={artistHref(row.name)}
                photo={<ArtistPhoto name={row.name} src={image(row)} className="w-10 h-10" iconSize={16} />}
                name={row.name}
                note={ratingCount(row.count)}
                score={(
                  <>
                    <Star aria-hidden="true" className="w-[13px] h-[13px] fill-current text-star" />
                    <span>{row.scores[metric].toFixed(1)}</span><span className="sr-only"> out of 5 stars</span>
                  </>
                )}
                extra={battle.badge(row)}
              />
            ))}
          </ol>
        )}
      </div>

      {picking && (
        <Sheet
          title="Rank artists by"
          blurb={`Average stars from everyone on Gigl. Artists need ${MIN_ARTIST_RATINGS} or more ratings.`}
          onClose={closePicker}
        >
          <div className="flex flex-wrap gap-1.5">
            {options.map(option => (
              <button key={option.value} type="button" aria-pressed={metric === option.value} onClick={() => { onMetricChange(option.value); setPicking(false) }}>
                <Chip active={metric === option.value}>{option.label}</Chip>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  )
}

// Battle Mode on this list: the invitation card, and each artist's record
// across everyone. Behind the /admin switch (lib/battleMode.ts), and only for
// someone who has unlocked it: to a new account a "3-1" explains nothing.
function useArtistBattles(rankings: ArtistRanking[]) {
  const router = useRouter()
  const { user } = useAuth()
  const [unlocked, setUnlocked] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [records, setRecords] = useState<Record<string, { wins: number; losses: number }>>({})
  const mode = useBattleMode()
  const show = mode.on && unlocked

  useEffect(() => {
    if (!user) return
    timeQuery('leaders:profiles', createClient().from('profiles').select('battle_mode_unlocked, battle_card_dismissed').eq('id', user.id).single())
      .then(({ data }) => {
        setUnlocked(!!data?.battle_mode_unlocked)
        // AuthProvider hands out a new `user` on every token refresh, which
        // runs this again: it must never bring back a card just closed.
        setDismissed(prev => prev || !!data?.battle_card_dismissed)
      })
  }, [user])

  // Battles are fought between shows, so records are kept per show id.
  useEffect(() => {
    if (!show) return
    const artistOf = new Map<string, string>()
    rankings.filter(r => r.count >= MIN_ARTIST_RATINGS).forEach(a => a.showIds.forEach(id => artistOf.set(id, a.key)))
    const showIds = Array.from(artistOf.keys())
    if (showIds.length === 0) return
    timeQuery(`leaders:battle_records(${showIds.length} shows)`, createClient().from('battle_records').select('artist_id, wins, losses').in('artist_id', showIds))
      .then(({ data }) => {
        const sums: Record<string, { wins: number; losses: number }> = {}
        data?.forEach(r => {
          const key = artistOf.get(r.artist_id)
          if (!key) return
          const sum = sums[key] ?? { wins: 0, losses: 0 }
          sums[key] = { wins: sum.wins + r.wins, losses: sum.losses + r.losses }
        })
        setRecords(sums)
      })
  }, [rankings, show])

  function dismiss() {
    setDismissed(true)
    if (user) void createClient().from('profiles').update({ battle_card_dismissed: true }).eq('id', user.id)
  }

  return {
    card: show && !dismissed ? <div className="pb-3"><BattleModeCard onDismiss={dismiss} onEnter={() => router.push('/battle')} /></div> : null,
    badge: (row: ArtistRanking) => show && records[row.key]
      ? <BattleRecordBadge wins={records[row.key].wins} losses={records[row.key].losses} unlocked={unlocked} context="aggregate" artistName={row.name} />
      : undefined,
  }
}

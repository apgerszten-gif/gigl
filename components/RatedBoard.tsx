'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Search, Star, Trophy, X } from 'lucide-react'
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
import { MIN_RATINGS, sortRankings, type ArtistRanking, type RankMetric, type Rankings } from '@/lib/rankings'
import { artistHref, venueHref } from '@/lib/showLinks'
import { createClient } from '@/lib/supabase/client'
import { useArtistImages } from '@/lib/useArtistImages'
import { venuePhoto } from '@/lib/venuePhotos'

export type RatedList = 'artists' | 'venues'

const ratingCount = (n: number) => `${n} ${n === 1 ? 'rating' : 'ratings'}`

// The two lists and the stars each is ranked on.
const LISTS: Record<RatedList, { label: string; one: string; metric: RankMetric }> = {
  artists: { label: 'Artist', one: 'artist', metric: 'performance' },
  venues:  { label: 'Venue',  one: 'venue',  metric: 'venue' },
}

interface Row {
  key:   string
  name:  string
  // Beside the ratings count: a venue's city.
  city:  string
  count: number
  score: number
  image: string | null
  href:  string
  artist?: ArtistRanking
}

// Leaders, Top rated: artists or venues, ranked on everyone's stars, from
// MIN_RATINGS up.
export function RatedBoard({ rankings, list, onListChange, images }: {
  rankings: Rankings
  list: RatedList
  onListChange: (list: RatedList) => void
  // Artists' photos the server already found, so the screens don't open blank.
  images: Record<string, string>
}) {
  const [picking, setPicking] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const closePicker = useCallback(() => setPicking(false), [])

  const { one, label, metric } = LISTS[list]
  const artists = useMemo(() => sortRankings(rankings.artists.filter(r => r.count >= MIN_RATINGS), LISTS.artists.metric), [rankings])
  const venues = useMemo(() => sortRankings(rankings.venues.filter(r => r.count >= MIN_RATINGS), LISTS.venues.metric), [rankings])
  const found = useArtistImages(artists.map(a => a.name))
  const battle = useArtistBattles(rankings.artists)

  // Ranks are taken before a search narrows the list, so it shows where
  // something stands, not its place among the matches.
  const rows: { row: Row; rank: number }[] = (list === 'artists'
    ? artists.map((a): Row => ({
      key: a.key, name: a.name, city: '', count: a.count, score: a.scores[metric],
      image: found(a.name) ?? images[a.key] ?? null, href: artistHref(a.name), artist: a,
    }))
    : venues.map((v): Row => ({
      key: v.key, name: v.name, city: v.city, count: v.count, score: v.scores[metric],
      image: venuePhoto(v.name, v.town.city), href: venueHref({ name: v.name, ...v.town }),
    }))
  ).map((row, i) => ({ row, rank: i + 1 }))

  const searching = query != null
  const typed = nameKey(query ?? '')
  const listed = searching ? rows.filter(({ row }) => nameKey(`${row.name} ${row.city}`).includes(typed)) : rows.slice(3)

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
              placeholder={`Search ${list}`}
              aria-label={`Search ${list}`}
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
          acts={rows.slice(0, 3).map(({ row, rank }) => ({ row, rank, record: row.artist ? battle.record(row.artist) : null })).map(({ row, rank, record }) => ({
            key: row.key, rank, name: row.name, initial: row.name.charAt(0).toUpperCase(), image: row.image, href: row.href,
            detail: (
              <>
                <Star aria-hidden="true" className="inline w-[11px] h-[11px] -mt-0.5 mr-0.5 fill-current text-accent-light" />
                {row.score.toFixed(1)} · {ratingCount(row.count)}
                {record && (
                  <span className="block" aria-label={`Battle record: ${record.wins} won, ${record.losses} lost`}>
                    <Trophy aria-hidden="true" className="inline w-[11px] h-[11px] -mt-0.5 mr-0.5" /> {record.wins}-{record.losses}
                  </span>
                )}
              </>
            ),
          }))}
        >
          <PickerPill label="Choose artists or venues" onClick={() => setPicking(true)}>{label}</PickerPill>
          <button type="button" onClick={() => setQuery('')} aria-label={`Search ${list}`} className={`${iconBtn} w-[42px] h-[42px] flex-shrink-0 inline-flex items-center justify-center text-ink`}>
            <Search className="w-[18px] h-[18px]" strokeWidth={2} />
          </button>
        </Stage>
      )}

      <div className={`px-5 relative ${searching ? '' : '-mt-2.5'}`}>
        {list === 'artists' && battle.card}
        {rows.length === 0 ? (
          <EmptyState>No {one} has {MIN_RATINGS} ratings yet.</EmptyState>
        ) : searching && listed.length === 0 ? (
          <EmptyState>No {one} with {MIN_RATINGS} or more ratings matches &ldquo;{query.trim()}&rdquo;.</EmptyState>
        ) : (
          <ol>
            {listed.map(({ row, rank }) => (
              <LeaderRow
                key={row.key}
                rank={rank}
                href={row.href}
                photo={<ArtistPhoto name={row.name} src={row.image} icon={list === 'venues' ? Building2 : undefined} className="w-10 h-10" iconSize={16} />}
                name={row.name}
                note={[row.city, ratingCount(row.count)].filter(Boolean).join(' · ')}
                score={(
                  <>
                    <Star aria-hidden="true" className="w-[13px] h-[13px] fill-current text-star" />
                    <span>{row.score.toFixed(1)}</span><span className="sr-only"> out of 5 stars</span>
                  </>
                )}
                extra={row.artist && battle.badge(row.artist)}
              />
            ))}
          </ol>
        )}
      </div>

      {picking && (
        <Sheet
          title="Top rated"
          blurb={`Artists are ranked on performance, venues on the venue itself. It takes ${MIN_RATINGS} ratings to make the list.`}
          onClose={closePicker}
        >
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(LISTS) as RatedList[]).map(option => (
              <button key={option} type="button" aria-pressed={list === option} onClick={() => { onListChange(option); setPicking(false) }}>
                <Chip active={list === option}>{LISTS[option].label}</Chip>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  )
}

// Battle Mode on the artist list: the invitation card, and each artist's record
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
    rankings.filter(r => r.count >= MIN_RATINGS).forEach(a => a.showIds.forEach(id => artistOf.set(id, a.key)))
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
    // .then, or it's never sent.
    if (user) {
      createClient().from('profiles').update({ battle_card_dismissed: true }).eq('id', user.id)
        .then(({ error }) => { if (error) console.error('[leaders] closing the battle card failed:', error.message) })
    }
  }

  return {
    // Plain numbers for the screens, which are links: no button fits inside.
    record: (row: ArtistRanking) => (show && records[row.key]) || null,
    card: show && !dismissed ? <div className="pb-3"><BattleModeCard onDismiss={dismiss} onEnter={() => router.push('/battle')} /></div> : null,
    badge: (row: ArtistRanking) => show && records[row.key]
      ? <BattleRecordBadge wins={records[row.key].wins} losses={records[row.key].losses} unlocked={unlocked} context="aggregate" artistName={row.name} />
      : undefined,
  }
}

'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { AppHeader } from '@/components/AppHeader'
import { useAuth } from '@/components/AuthProvider'
import BottomNav from '@/components/BottomNav'
import { LoadFailed } from '@/components/LoadFailed'
import { Logo } from '@/components/Logo'
import { RatedBoard, type RatedList } from '@/components/RatedBoard'
import { ReviewerBoard } from '@/components/ReviewerBoard'
import { LoadingLabel, Segmented } from '@/components/ui'
import { boardFromParams, loadReviewers, type Board, type ReviewerData } from '@/lib/leaders'
import { loadRankings, type Rankings } from '@/lib/rankings'
import { createClient } from '@/lib/supabase/client'

export type LeadersView = 'reviewers' | 'rated'

const VIEWS: { value: LeadersView; label: string }[] = [
  { value: 'reviewers', label: 'Reviewers' },
  { value: 'rated',     label: 'Artists & venues' },
]

// Which list is open lives in the address and nowhere else, so it can be
// shared or reloaded, and Back from someone's page lands on it again. (Kept in
// state, Back reopened Reviewers: Next replays the page's first props.)
function leadersUrl(view: LeadersView, board: Board, list: RatedList): string {
  const params = new URLSearchParams()
  if (view === 'rated') {
    params.set('view', list)
  } else if (board.kind !== 'everywhere') {
    if (board.kind === 'venue') params.set('venue', board.venue)
    if (board.city) params.set('city', board.city)
  }
  const query = params.toString()
  return query ? `/leaders?${query}` : '/leaders'
}

// The Leaders tab: the people who review most, and the artists and venues
// they rate highest. Both arrive with the page, so the switch between them is instant.
export function LeadersClient({ initialReviewers, initialRankings, artistImages }: {
  // Null when the server couldn't read them.
  initialReviewers: ReviewerData | null
  initialRankings:  Rankings | null
  artistImages:     Record<string, string>
}) {
  const { user } = useAuth()
  const params = useSearchParams()
  const asked = params.get('view')
  const view: LeadersView = asked === 'artists' || asked === 'venues' ? 'rated' : 'reviewers'
  // The other side's choice isn't in the address, so it's remembered here for
  // switching back.
  const lastBoard = useRef<Board>({ kind: 'everywhere' })
  const lastList = useRef<RatedList>('artists')
  const board = useMemo(() => boardFromParams(key => params.get(key)), [params])
  const list: RatedList = asked === 'venues' ? 'venues' : 'artists'
  useEffect(() => {
    if (view === 'rated') lastList.current = list
    else lastBoard.current = board
  }, [view, list, board])
  const open = (next: LeadersView, nextBoard: Board, nextList: RatedList) =>
    window.history.replaceState(null, '', leadersUrl(next, nextBoard, nextList))

  const [reviewers, setReviewers] = useState(initialReviewers)
  const [rankings, setRankings]   = useState(initialRankings)
  const [failed, setFailed]       = useState(false)
  const [rankingsFailed, setRankingsFailed] = useState(false)

  const refreshReviewers = useCallback(async () => {
    const next = await loadReviewers(createClient())
    if (next) setReviewers(next)
    setFailed(!next)
  }, [])

  // One that fails leaves the last good lists up.
  const refreshRankings = useCallback(async () => {
    const next = await loadRankings(createClient())
    if (next) setRankings(next)
    setRankingsFailed(!next)
  }, [])

  const missingRankings = initialRankings == null
  useEffect(() => {
    if (missingRankings) void refreshRankings()
  }, [missingRankings, refreshRankings])

  // The server doesn't know who's looking. Reading again as the viewer leaves
  // out anyone they've blocked, or who has blocked them.
  const userId = user?.id
  const missing = initialReviewers == null
  useEffect(() => {
    if (userId || missing) void refreshReviewers()
  }, [userId, missing, refreshReviewers])

  // Any log saved, changed or deleted anywhere re-ranks both lists.
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('leaders-logged_shows')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'logged_shows' }, async () => {
        void refreshReviewers()
        void refreshRankings()
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [refreshReviewers, refreshRankings])

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      <AppHeader>
        <Logo href="/feed" />
      </AppHeader>
      <h1 className="sr-only">{view === 'reviewers' ? 'Top reviewers' : `Top rated ${list}`}</h1>

      <div className="px-5">
        <Segmented options={VIEWS} value={view} onChange={next => open(next, lastBoard.current, lastList.current)} />
      </div>

      <main>
        {view === 'rated' && !rankings ? (
          rankingsFailed
            ? <div className="px-5 pt-4"><LoadFailed what="the board" onRetry={refreshRankings} /></div>
            : <LoadingLabel />
        ) : view === 'rated' && rankings ? (
          <RatedBoard rankings={rankings} list={list} onListChange={next => open('rated', board, next)} images={artistImages} />
        ) : reviewers ? (
          <ReviewerBoard data={reviewers} board={board} onBoardChange={next => open('reviewers', next, list)} />
        ) : failed ? (
          <div className="px-5 pt-4"><LoadFailed what="the board" onRetry={refreshReviewers} /></div>
        ) : (
          <LoadingLabel />
        )}
      </main>

      <BottomNav />
    </div>
  )
}

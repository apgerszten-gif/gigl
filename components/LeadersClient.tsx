'use client'

import { useCallback, useEffect, useState } from 'react'
import { AppHeader } from '@/components/AppHeader'
import { ArtistBoard } from '@/components/ArtistBoard'
import { useAuth } from '@/components/AuthProvider'
import BottomNav from '@/components/BottomNav'
import { Logo } from '@/components/Logo'
import { ReviewerBoard } from '@/components/ReviewerBoard'
import { ErrorNote, LoadingLabel, Segmented } from '@/components/ui'
import { loadReviewers, type Board, type ReviewerData } from '@/lib/leaders'
import { defaultRankMetric, loadRankings, type ArtistRanking, type RankMetric } from '@/lib/rankings'
import { createClient } from '@/lib/supabase/client'

export type LeadersView = 'reviewers' | 'artists'

const VIEWS: { value: LeadersView; label: string }[] = [
  { value: 'reviewers', label: 'Reviewers' },
  { value: 'artists',   label: 'Artists' },
]

// Which list is open is kept in the address, so it can be shared or reloaded.
// app/leaders/page.tsx reads it back.
function leadersUrl(view: LeadersView, board: Board, metric: RankMetric): string {
  const params = new URLSearchParams()
  if (view === 'artists') {
    params.set('view', 'artists')
    if (metric !== defaultRankMetric('artists')) params.set('by', metric)
  } else if (board.kind !== 'everywhere') {
    if (board.kind === 'venue') params.set('venue', board.venue)
    if (board.city) params.set('city', board.city)
  }
  const query = params.toString()
  return query ? `/leaders?${query}` : '/leaders'
}

// The Leaders tab: the people who review most, and the artists they rate
// highest. Both arrive with the page, so the switch between them is instant.
export function LeadersClient({ initialView, initialBoard, initialMetric, initialReviewers, initialRankings, artistImages }: {
  initialView:      LeadersView
  initialBoard:     Board
  initialMetric:    RankMetric
  // Null when the server couldn't read them.
  initialReviewers: ReviewerData | null
  initialRankings:  ArtistRanking[]
  artistImages:     Record<string, string>
}) {
  const { user } = useAuth()
  const [view, setView]           = useState(initialView)
  const [board, setBoard]         = useState(initialBoard)
  const [metric, setMetric]       = useState(initialMetric)
  const [reviewers, setReviewers] = useState(initialReviewers)
  const [rankings, setRankings]   = useState(initialRankings)
  const [failed, setFailed]       = useState(false)

  useEffect(() => {
    window.history.replaceState(null, '', leadersUrl(view, board, metric))
  }, [view, board, metric])

  const refreshReviewers = useCallback(async () => {
    const next = await loadReviewers(createClient())
    if (next) setReviewers(next)
    setFailed(!next)
  }, [])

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
        setRankings((await loadRankings(supabase)).artists)
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [refreshReviewers])

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      <AppHeader>
        <Logo href="/feed" />
      </AppHeader>
      <h1 className="sr-only">{view === 'artists' ? 'Top artists' : 'Top reviewers'}</h1>

      <div className="px-5">
        <Segmented options={VIEWS} value={view} onChange={setView} />
      </div>

      <main>
        {view === 'artists' ? (
          <ArtistBoard rankings={rankings} metric={metric} onMetricChange={setMetric} images={artistImages} />
        ) : reviewers ? (
          <ReviewerBoard data={reviewers} board={board} onBoardChange={setBoard} />
        ) : failed ? (
          <div className="px-5 pt-4"><ErrorNote>Couldn&apos;t load the board. Pull down to try again.</ErrorNote></div>
        ) : (
          <LoadingLabel />
        )}
      </main>

      <BottomNav />
    </div>
  )
}

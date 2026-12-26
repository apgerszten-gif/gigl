'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Building2, ChevronRight, Globe, MapPin, type LucideIcon } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { Dropdown } from '@/components/Dropdown'
import { LeaderRow, RankNumber } from '@/components/LeadersParts'
import { Stage } from '@/components/Stage'
import { EmptyState, PersonPhoto, btnPrimary, btnSecondary } from '@/components/ui'
import { boardName, boardOptions, nextStep, rankReviewers, type Board, type BoardOption, type ReviewerData } from '@/lib/leaders'
import { nameKey } from '@/lib/nameKey'
import { useMyProfile } from '@/lib/useMyProfile'

const PAGE_ROWS = 50

const reviewCount = (n: number) => `${n} ${n === 1 ? 'review' : 'reviews'}`

// Leaders, Reviewers: who has reviewed the most shows in words, everywhere, in
// one city or at one venue. You get a bar of your own above the dock, saying
// what one more review would do, until your place on the list is in view.
export function ReviewerBoard({ data, board, onBoardChange }: {
  data: ReviewerData
  board: Board
  onBoardChange: (board: Board) => void
}) {
  const { user } = useAuth()
  const me = useMyProfile()
  const [shown, setShown] = useState(PAGE_ROWS)

  const ranked = useMemo(() => rankReviewers(data, board), [data, board])
  const rest = ranked.slice(3)
  const mine = ranked.find(r => r.userId === user?.id)

  // Where the viewer is on the page, screen or row. The bar shows while that's
  // out of view, and always when they aren't on the board.
  const [myPlace, setMyPlace] = useState<HTMLElement | null>(null)
  const [inView, setInView] = useState(false)
  useEffect(() => {
    if (!myPlace) { setInView(false); return }
    // A row under the header, or under the dock and the bar, isn't in view.
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.6, rootMargin: '-60px 0px -140px 0px' })
    observer.observe(myPlace)
    return () => observer.disconnect()
  }, [myPlace])

  // The bar's row may be past "Show more", so it's drawn first, then found.
  const [jump, setJump] = useState(false)
  useEffect(() => {
    if (!jump || !myPlace) return
    myPlace.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setJump(false)
  }, [jump, myPlace])

  const showBar = !!user && !!me && !inView

  return (
    <>
      <Stage
        paired
        youRef={setMyPlace}
        acts={ranked.slice(0, 3).map(r => ({
          key: r.userId, rank: r.rank, image: r.avatarUrl, initial: r.username.charAt(0).toUpperCase(),
          name: r.userId === user?.id ? 'You' : `@${r.username}`,
          detail: reviewCount(r.count), you: r.userId === user?.id,
          href: r.userId === user?.id ? '/profile' : `/u/${r.username}`,
        }))}
      >
        <BoardPicker data={data} board={board} onPick={next => { onBoardChange(next); setShown(PAGE_ROWS) }} />
      </Stage>

      <div className={`px-5 relative ${ranked.length === 0 ? '-mt-2.5' : 'stage-list'}`}>
        {ranked.length === 0 ? (
          <div className="pt-1 space-y-4 text-center">
            <EmptyState>No reviews here yet. 1st is open.</EmptyState>
            <Link href="/log" className={`${btnPrimary} px-6 py-3 text-[13px]`}>Log a show</Link>
          </div>
        ) : (
          <ol start={4}>
            {rest.slice(0, shown).map(r => {
              const you = r.userId === user?.id
              return (
                <LeaderRow
                  key={r.userId}
                  rowRef={you ? setMyPlace : undefined}
                  rank={r.rank}
                  you={you}
                  href={you ? '/profile' : `/u/${r.username}`}
                  photo={<PersonPhoto name={r.username} src={r.avatarUrl} className="w-10 h-10 text-base border border-ink/30" />}
                  name={you ? 'You' : `@${r.username}`}
                  score={<><span>{r.count}</span><span className="sr-only"> {r.count === 1 ? 'review' : 'reviews'}</span></>}
                />
              )
            })}
          </ol>
        )}
        {rest.length > shown && (
          <div className="flex justify-center pt-3">
            <button type="button" onClick={() => setShown(n => n + PAGE_ROWS)} className={`${btnSecondary} px-5 py-2 text-[12px]`}>Show more</button>
          </div>
        )}
      </div>

      {/* Lets the end of the list scroll clear of the bar. There whether or not
          the bar is: a page that got shorter as your row came into view would
          push it straight back under. */}
      {user && me && <div aria-hidden="true" className="h-20" />}
      {showBar && me && (
        <div className="fixed inset-x-0 bottom-[var(--dock-h,64px)] z-30 pointer-events-none">
          {/* Paper behind it, so half a row doesn't show under the bar. */}
          <div className="max-w-md mx-auto px-5 pt-4 pb-2 bg-gradient-to-t from-paper from-75% to-paper/0">
            <YouBar
              rank={mine?.rank ?? null}
              count={mine?.count ?? 0}
              note={nextStep(ranked, user.id)}
              photo={<PersonPhoto name={me.username || me.display_name || '?'} src={me.avatar_url} className="w-10 h-10 text-base border border-ink/30" />}
              onJump={() => { setShown(n => Math.max(n, ranked.length)); setJump(true) }}
            />
          </div>
        </div>
      )}
    </>
  )
}

function YouBar({ rank, count, note, photo, onJump }: {
  rank: number | null; count: number; note: string; photo: React.ReactNode; onJump: () => void
}) {
  const box = 'pointer-events-auto w-full rounded-card bg-paper text-ink text-left shadow-riso-lg'
  const inside = (
    <span className="flex items-center gap-3 px-3 py-1.5 rounded-card border-1.5 border-accent/30 bg-accent/10">
      <RankNumber>{rank ?? '–'}</RankNumber>
      {photo}
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] font-semibold">You</span>
        <span className="block truncate text-[12px] text-ink-muted">{note}</span>
      </span>
      <span className="font-slab text-[22px] leading-none">{count}</span>
      <ChevronRight className="w-4 h-4 flex-shrink-0 text-ink-muted" strokeWidth={2} />
    </span>
  )
  // On the board it goes to your place; off it, to a show to review.
  return rank == null
    ? <Link href="/log" className={`${box} block`}>{inside}</Link>
    : <button type="button" onClick={onJump} className={`${box} block`}>{inside}</button>
}

// ── Picking a board ──────────────────────────────────────────────────────────

// Of each, before anything's typed.
const SHOWN = 6
const MATCHES = 12

function sameBoard(a: Board, b: Board): boolean {
  if (a.kind === 'city' && b.kind === 'city') return a.city === b.city
  if (a.kind === 'venue' && b.kind === 'venue') return a.venue === b.venue && a.city === b.city
  return a.kind === b.kind && a.kind === 'everywhere'
}

function BoardPicker({ data, board, onPick }: {
  data: ReviewerData; board: Board; onPick: (board: Board) => void
}) {
  const [query, setQuery] = useState('')
  const { cities, venues } = useMemo(() => boardOptions(data.reviews), [data])
  const typed = nameKey(query)
  const option = (to: Board, icon: LucideIcon) => ({
    key: `${boardName(to)}|${to.kind === 'everywhere' ? '' : to.city}`,
    label: boardName(to), icon, on: sameBoard(to, board), onPick: () => onPick(to),
  })
  const matching = (options: BoardOption[]) => typed
    ? options.filter(o => nameKey(boardName(o.board)).includes(typed)).slice(0, MATCHES)
    : options.slice(0, SHOWN)

  return (
    <Dropdown
      value={boardName(board)}
      label="Pick a board"
      search={{ query, onChange: setQuery, placeholder: 'Search cities and venues', empty: 'No reviews there yet.' }}
      groups={[
        { options: typed ? [] : [option({ kind: 'everywhere' }, Globe)] },
        { label: 'City',  options: matching(cities).map(o => option(o.board, MapPin)) },
        { label: 'Venue', options: matching(venues).map(o => option(o.board, Building2)) },
      ].filter(g => g.options.length > 0)}
    />
  )
}

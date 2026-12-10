'use client'

import { useCallback, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { RankingDetailSheet } from '@/components/RankingDetailSheet'
import { Card, Stars, Stat } from '@/components/ui'

// The stats card on a show's page of reviews (/artist/<id>): how many
// ratings, the average and the top one. The Performance / Venue breakdown
// behind the average stays folded away until someone taps the average.
// "N Ratings" opens every rating of the show, in the same sheet an artist's
// or venue's page opens from its count (ShowsPage).

interface Props {
  showId:         string
  artistName:     string
  count:          number
  avgScore:       number
  topScore:       number
  avgPerformance: number
  avgVenue:       number
}

const NONE = <span className="text-accent">—</span>

export function ShowRatingsCard({ showId, artistName, count, avgScore, topScore, avgPerformance, avgVenue }: Props) {
  const [open, setOpen] = useState(false)
  const rated = count > 0

  // The sheet reads again whenever its ids or onClose change, so both are
  // held steady across renders.
  const [ratingsOpen, setRatingsOpen] = useState(false)
  const closeRatings = useCallback(() => setRatingsOpen(false), [])
  const showIds = useMemo(() => [showId], [showId])

  // Every rating in the sheet is of this show, and the sheet makes each card
  // a link to its show's page, which is this one. Next leaves a page as it is
  // when a link points where you already are, so the sheet would stay open
  // and the tap would seem to do nothing; it closes the sheet instead, onto
  // this page's reviews. The rater's @username still opens their profile.
  function closeOnLinkHere(e: React.MouseEvent) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const link = (e.target as Element).closest('a')
    if (link && link.pathname === window.location.pathname) {
      e.preventDefault()
      closeRatings()
    }
  }

  return (
    <div className="space-y-2">
      <Card className="flex py-3">
        {rated ? (
          <button
            type="button"
            onClick={() => setRatingsOpen(true)}
            aria-label={`See the ${count === 1 ? 'rating' : `${count} ratings`} for ${artistName}`}
            className="flex-1 flex hover:text-accent"
          >
            <Stat value={count} label="Ratings" after={<ChevronRight className="w-3 h-3 -mr-1" strokeWidth={2.5} />} />
          </button>
        ) : (
          <Stat value={count} label="Ratings" />
        )}
        <div className="flex-1 flex border-l border-ink/10">
          {rated ? (
            <button
              type="button"
              onClick={() => setOpen(o => !o)}
              aria-expanded={open}
              aria-controls="rating-breakdown"
              className="flex-1 flex"
            >
              <Stat
                value={<Stars score={avgScore} size={11} />}
                label="Avg rating"
                after={<ChevronDown className={`w-2.5 h-2.5 transition-transform ${open ? 'rotate-180' : ''}`} strokeWidth={2.5} aria-hidden />}
              />
            </button>
          ) : (
            <Stat value={NONE} label="Avg rating" />
          )}
        </div>
        <div className="flex-1 flex border-l border-ink/10">
          <Stat value={rated ? <Stars score={topScore} size={11} /> : NONE} label="Top rating" />
        </div>
      </Card>

      {open && (
        <Card flat className="px-4 py-3">
          <div id="rating-breakdown" className="space-y-2">
            {[
              { label: 'Performance', value: avgPerformance },
              { label: 'Venue',       value: avgVenue },
            ].map(row => (
              <div key={row.label} className="flex items-center justify-between">
                <span className="text-[13px] text-ink-muted">{row.label}</span>
                <Stars score={row.value} size={15} />
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* "contents" gives the wrapper no box, so the stack's spacing can't
          push the full-screen sheet down from the top. It catches a tap on
          the way down, before the sheet's link acts on it. */}
      {ratingsOpen && (
        <div className="contents" onClickCapture={closeOnLinkHere}>
          <RankingDetailSheet
            list="artists"
            mode="ratings"
            name={artistName}
            showIds={showIds}
            metric="both"
            onClose={closeRatings}
          />
        </div>
      )}
    </div>
  )
}

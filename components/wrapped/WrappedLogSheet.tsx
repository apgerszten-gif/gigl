'use client'

import { useState } from 'react'
import { Camera } from 'lucide-react'
import { Sheet } from '@/components/Sheet'
import { ArtistPhoto, Card, Label, Place, Stars, btnDanger, btnPrimary, btnQuiet } from '@/components/ui'
import { RATING_WORDS, computeShowScore } from '@/lib/rating'
import { StarRatingRow } from '@/components/StarRatingRow'
import { formatLongDate } from '@/lib/dates'
import type { GuestDraft } from '@/lib/pendingLogs'
import type { WrappedShow } from '@/lib/wrapped/types'

// Logging a past show from the Wrapped flow's "Were you there?" list, in a
// sheet over the list so they can log the next one straight after. The log
// screen's ratings (Performance and Venue, both required) and field notes.
// Photos and tagging who you went with need an account, so for someone
// without one they wait until after sign-up; the full log screen has them.

export function WrappedLogSheet({ show, photo, signedIn, existing, onSave, onDelete, onClose }: {
  show:     WrappedShow
  photo:    string | null
  signedIn: boolean
  // A log already written in this flow, to edit.
  existing: GuestDraft | null
  // `removedReview`: the sheet opened with notes and they were cleared.
  onSave:   (draft: GuestDraft, removedReview: boolean) => void
  // Delete the log being edited: resolves to an error to show, or null once
  // it's gone. Only offered when there's a log to delete.
  onDelete?: () => Promise<string | null>
  onClose:  () => void
}) {
  const [performance, setPerformance] = useState(existing?.performance_rating ?? 0)
  const [venue, setVenue]             = useState(existing?.venue_rating ?? 0)
  const [notes, setNotes]             = useState(existing?.review ?? '')
  // What the sheet opened with: a log that loads after it isn't on screen.
  const [shownReview]                 = useState(existing?.review)
  const canSave = performance > 0 && venue > 0
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  async function remove() {
    if (!onDelete || deleting) return
    setDeleting(true)
    setDeleteError(null)
    const failure = await onDelete()
    if (failure) { setDeleteError(failure); setDeleting(false) }
    // On success the parent closes the sheet.
  }

  function save() {
    if (!canSave) return
    onSave({
      artist_id:          show.id,
      artist_name:        show.artist,
      stage:              null,
      day:                null,
      venue:              show.venue || null,
      show_date:          show.isoDate,
      performance_rating: performance,
      venue_rating:       venue,
      review:             notes.trim() || null,
      tags:               null,
    }, !!shownReview && !notes.trim())
  }

  return (
    <Sheet title="Log a show" onClose={onClose}>
      <div className="space-y-4">
        <Card className="p-3 flex items-center gap-3">
          <ArtistPhoto name={show.artist} src={photo} className="w-14 h-14" />
          <div className="flex-1 min-w-0">
            <Label tone="accent">{formatLongDate(show.isoDate)}</Label>
            <h3 className="font-display text-base font-bold leading-tight truncate">{show.artist}</h3>
            <Place className="mt-0.5">{[show.venue, show.city, show.state].filter(Boolean).join(', ')}</Place>
          </div>
        </Card>

        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <Label tone="ink">Your rating</Label>
            {canSave
              ? <Stars score={computeShowScore(performance, venue)} size={15} />
              : <span className="text-[11px] italic text-ink-faint">Both required</span>}
          </div>
          <StarRatingRow label="Performance" value={performance} onChange={setPerformance} words={RATING_WORDS.performance} size={28} />
          <StarRatingRow label="Venue" value={venue} onChange={setVenue} words={RATING_WORDS.venue} size={28} />
        </Card>

        <section className="space-y-1.5">
          <Label tone="ink">Field notes</Label>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            rows={3}
            placeholder="What made this set stand out?"
            className="w-full rounded-card border-1.5 border-ink bg-cream px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
        </section>

        {!signedIn && (
          <p className="flex items-center gap-2 rounded-card border-1.5 border-dashed border-ink/25 px-3 py-2.5 text-[12px] leading-snug text-ink-faint">
            <Camera className="w-4 h-4 flex-shrink-0 text-ink-muted" strokeWidth={1.75} />
            Photos and who you went with can be added once you&apos;ve signed up.
          </p>
        )}

        <button type="button" onClick={save} disabled={!canSave || deleting} className={`${btnPrimary} w-full py-4 text-xs`}>
          Save log
        </button>
        {!signedIn && (
          <p className="-mt-2 text-center text-[11px] text-ink-faint">Saved on this phone until you sign up.</p>
        )}
        {existing && onDelete && (
          confirmingDelete ? (
            <div className="-mt-1 space-y-2.5 text-center">
              <p className="text-[13px] font-semibold">Delete this show? Its ratings and review go with it.</p>
              {deleteError && <p className="text-[12px] text-danger">{deleteError}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={() => { setConfirmingDelete(false); setDeleteError(null) }} disabled={deleting} className={`${btnQuiet} flex-1 py-3 text-xs`}>Keep it</button>
                <button type="button" onClick={remove} disabled={deleting} className={`${btnDanger} flex-1 py-3 text-xs`}>{deleting ? 'Deleting…' : 'Delete'}</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmingDelete(true)} className="-mt-1 block w-full py-2 text-center text-[13px] font-semibold text-danger">
              Delete this show
            </button>
          )
        )}
      </div>
    </Sheet>
  )
}

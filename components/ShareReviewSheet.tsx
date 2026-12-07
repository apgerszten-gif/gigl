'use client'

import { useCallback, useState } from 'react'
import { Sheet, Toggle } from '@/components/Sheet'
import { ArtistPhoto, DateTag, ErrorNote, Place, PullQuote, Stars, btnPrimary } from '@/components/ui'
import { TextBubble } from '@/components/icons/TextBubble'
import { openMessages, reviewPath } from '@/lib/share'

export interface SharedReview {
  username: string
  showId:   string
  artist:   string
  place:    string | null
  isoDate:  string | null
  imageUrl: string | null
  score:    number | null
  review:   string | null
}

// "Text your take": your review's link (/r/<handle>/<show>) out to friends
// by text, who can read it without an account and rate the show themselves.
// "Hide my stars" keeps your stars off the link's preview and page until
// they've rated, then shows both side by side. Sending a review is always a
// text (the speech bubble on Feed cards and on You, lib/share.ts); "Copy
// link" is the way out for a computer, which has no Messages to open.
export function ShareReviewSheet({ review, onClose }: { review: SharedReview; onClose: () => void }) {
  const [hideStars, setHideStars] = useState(false)
  const [status, setStatus]       = useState<'copied' | 'failed' | null>(null)
  const close = useCallback(() => onClose(), [onClose])

  const url = () => `${window.location.origin}${reviewPath(review.username, review.showId, hideStars)}`
  const at = review.place ? ` at ${review.place}` : ''

  function send() {
    setStatus(null)
    openMessages(hideStars
      ? `I rated ${review.artist}${at} on Gigl. What would you give it? ${url()}`
      : `My take on ${review.artist}${at}, on Gigl: ${url()}`)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url())
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <Sheet title="Text your take" blurb="Friends can read it without an account, and rate the show if they were there." onClose={close}>
      <div className="space-y-4">
        <div className="rounded-card border-1.5 border-ink bg-cream shadow-riso p-3 space-y-2.5">
          <div className="flex items-center gap-3">
            <ArtistPhoto name={review.artist} src={review.imageUrl} className="w-14 h-14" iconSize={18}>
              <DateTag isoDate={review.isoDate} />
            </ArtistPhoto>
            <div className="flex-1 min-w-0">
              <h3 className="font-display text-base font-bold leading-tight truncate">{review.artist}</h3>
              {review.place && <Place className="mt-0.5">{review.place}</Place>}
              <div className="mt-1">
                {hideStars || review.score == null
                  ? <span className="font-display text-[13px] font-bold tracking-[0.3em] text-accent">?????</span>
                  : <Stars score={review.score} size={13} />}
              </div>
            </div>
          </div>
          {review.review && <PullQuote compact className="line-clamp-2">{review.review}</PullQuote>}
        </div>

        <Toggle label="Hide my stars until they rate" checked={hideStars} onChange={setHideStars} />

        {status === 'failed' && <ErrorNote>Couldn&apos;t copy the link. Try again.</ErrorNote>}

        <div className="space-y-2">
          <button type="button" onClick={send} className={`${btnPrimary} w-full py-3.5 text-xs`}>
            <TextBubble className="w-4 h-4" strokeWidth={2.25} /> Text it
          </button>
          <button type="button" onClick={copy} className="block w-full p-1 text-center text-[12px] text-ink-muted underline underline-offset-[3px]">
            {status === 'copied' ? 'Link copied' : 'Copy link'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

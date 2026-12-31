'use client'

import Link from 'next/link'
import { Bookmark, Check } from 'lucide-react'
import { TicketPill } from '@/components/TicketPill'
import { TextBubble } from '@/components/icons/TextBubble'
import { STAR_POINTS } from '@/components/StarRatingRow'
import { formatDistance } from '@/lib/geo'
import { RATING_WORDS } from '@/lib/rating'
import type { ShowRating } from '@/lib/showRatings'
import { ArtistPhoto, DateTag, Place, Stars, btnPrimary, btnQuiet, btnSecondary } from '@/components/ui'

// The list-row pattern for shows, wherever they're listed to log or save: the
// Log screen, the Feed's search, and the artist and venue pages. One card of
// rows alternating cream / cream-alt, each with the artist photo and its date
// sticker, a title, the place line, any support acts, and one action on the
// right: "+ Log" for a show that's happened, Save for one that hasn't.

export interface ListedShow {
  id:       string
  artist:   string
  support?: string[]
  // An opener's own show (lib/openers.ts): who they opened for.
  headliner?: string
  venue:    string
  city:     string
  state:    string
  isoDate:  string | null
  imageUrl: string | null
  distanceMiles?: number
  // The venue's coordinates, where the catalogue has them: the artist page
  // uses them to put the shows near you first.
  lat?: number | null
  lng?: number | null
  // False for a show that can be read about but not logged from a list: a
  // festival set, which is logged from its lineup instead.
  canLog?:  boolean
  // Where to buy tickets: the event's Ticketmaster page, or the venue's own
  // page for a show read from its website. Only upcoming rows use it.
  ticketUrl?: string | null
}

export interface RowText {
  title: string
  place: string
  note?: string | null
}

// The usual reading of a row: the artist, then where.
export function describeByArtist(show: ListedShow): RowText {
  return {
    title: show.artist,
    place: [show.venue, show.city, show.state].filter(Boolean).join(', '),
    note:  show.headliner ? `with ${show.headliner}` : show.support && show.support.length > 0 ? `with ${show.support.join(', ')}` : null,
  }
}

// `titleHref` makes the whole row open that page through a link stretched over
// it from the title (the row must be `relative`), so `extra` can hold a link
// of its own; an <a> inside another <a> isn't allowed.
function RowBody({ show, text, rating, withYear = false, titleHref, extra }: {
  show: ListedShow; text: RowText; rating?: ShowRating; withYear?: boolean
  titleHref?: string; extra?: React.ReactNode
}) {
  return (
    <>
      <ArtistPhoto name={show.artist} src={show.imageUrl} className="w-14 h-14" iconSize={18}>
        <DateTag isoDate={show.isoDate} withYear={withYear} />
      </ArtistPhoto>
      <div className="flex-1 min-w-0">
        <h3 className="font-display text-[15px] font-bold leading-tight truncate">
          {titleHref
            ? <Link href={titleHref} className="after:absolute after:inset-0">{text.title}</Link>
            : text.title}
        </h3>
        {text.place && <Place className="mt-0.5">{text.place}</Place>}
        {text.note && <p className="mt-0.5 text-[11px] text-ink-faint truncate">{text.note}</p>}
        {rating && (
          <span className="mt-1 flex items-center gap-1.5">
            <Stars score={rating.score} size={11} />
            <span className="text-[10px] font-semibold uppercase tracking-label text-ink-faint">
              {rating.count} {rating.count === 1 ? 'rating' : 'ratings'}
            </span>
          </span>
        )}
        {extra}
      </div>
    </>
  )
}

function Distance({ miles }: { miles?: number }) {
  if (miles == null) return null
  return <span className="text-[10px] font-semibold uppercase tracking-label text-ink-faint">{formatDistance(miles)}</span>
}

const rowClass = (i: number) => `flex items-center gap-3 px-3 py-2.5 ${i % 2 ? 'bg-cream-alt' : ''} ${i > 0 ? 'border-t border-ink/10' : ''}`

function RowsCard({ children }: { children: React.ReactNode }) {
  return <div className="rounded-card border-1.5 border-ink bg-cream shadow-riso overflow-hidden">{children}</div>
}

// Shows that have happened. Tapping a row starts logging it, unless Gigl
// already has ratings for it: then the row opens its page of reviews
// (/artist/<id>), and "+ Log" is the way in.
//
// `loggedIds` marks the shows you've already logged: their button reads
// "Logged" with a check, and still opens the log to update it. `withYear`
// puts the year on every date sticker, for lists that span years.
export function PastShowRows({ shows, onLog, ratings, describe = describeByArtist, loggedIds, withYear = false }: {
  shows:    ListedShow[]
  onLog:    (show: ListedShow) => void
  ratings?: Record<string, ShowRating>
  describe?: (show: ListedShow) => RowText
  loggedIds?: Set<string>
  withYear?: boolean
}) {
  return (
    <RowsCard>
      {shows.map((s, i) => {
        const rating = ratings?.[s.id]
        const canLog = s.canLog !== false
        const logged = loggedIds?.has(s.id) ?? false
        const body = <RowBody show={s} text={describe(s)} rating={rating} withYear={withYear} />
        return (
          <div key={s.id} className={`${rowClass(i)} hover:bg-accent/5`}>
            {rating ? (
              <Link href={`/artist/${encodeURIComponent(s.id)}`} className="flex-1 min-w-0 flex items-center gap-3">{body}</Link>
            ) : canLog ? (
              <button type="button" onClick={() => onLog(s)} className="flex-1 min-w-0 flex items-center gap-3 text-left">{body}</button>
            ) : (
              <div className="flex-1 min-w-0 flex items-center gap-3">{body}</div>
            )}
            {(canLog || s.distanceMiles != null) && (
              <div className="flex-shrink-0 flex flex-col items-end gap-1">
                <Distance miles={s.distanceMiles} />
                {canLog && (logged ? (
                  <button type="button" onClick={() => onLog(s)} aria-label={`Logged. Update your log of ${s.artist}`} className={`${btnQuiet} gap-1 px-2.5 py-1 text-[10px] uppercase tracking-label`}>
                    <Check className="w-3 h-3" strokeWidth={2.5} />
                    Logged
                  </button>
                ) : (
                  <button type="button" onClick={() => onLog(s)} className={`${btnSecondary} px-2.5 py-1 text-[10px]`}>
                    + Log
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </RowsCard>
  )
}

// A night being rated from its venue's page (components/EventRating.tsx): the
// stars under each name are the action, and rate the performance. `mine` fills
// in the ones you've given. A star, the photo or the name opens the log.
export function RateShowRows({ shows, mine, onRate }: {
  shows:  ListedShow[]
  mine:   Record<string, number>
  onRate: (show: ListedShow, stars?: number) => void
}) {
  return (
    <RowsCard>
      {shows.map((s, i) => {
        const given = mine[s.id] ?? 0
        return (
          <div key={s.id} className={rowClass(i)}>
            <button type="button" onClick={() => onRate(s)} aria-label={`Log ${s.artist}`} className="flex-shrink-0">
              <ArtistPhoto name={s.artist} src={s.imageUrl} className="w-14 h-14" iconSize={18}>
                <DateTag isoDate={s.isoDate} />
              </ArtistPhoto>
            </button>
            <div className="flex-1 min-w-0">
              <button type="button" onClick={() => onRate(s)} className="block max-w-full text-left">
                <h3 className="font-display text-[15px] font-bold leading-tight truncate">{s.artist}</h3>
              </button>
              <div role="group" aria-label={`Rate ${s.artist}’s performance`} className="-ml-1 mt-0.5 flex text-star">
                {RATING_WORDS.performance.map((word, k) => (
                  <button
                    key={word}
                    type="button"
                    aria-label={`${s.artist}, ${k + 1} star${k ? 's' : ''}: ${word}`}
                    aria-pressed={given === k + 1}
                    onClick={() => onRate(s, k + 1)}
                    className="p-1"
                  >
                    <svg width={28} height={28} viewBox="0 0 24 24" fill={k < given ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                      <polygon points={STAR_POINTS} />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )
      })}
    </RowsCard>
  )
}

// Shows that haven't happened: nothing to log yet, so Save is the action,
// and "Get tickets" opens the seller's page when the catalogue has one.
// The Upcoming tab and the artist and venue pages also pass `onShare`, a
// small share button beside Save that sends a friend the show. The Upcoming
// tab, both searches and the artist and venue pages pass `hrefOf` so a row
// opens the page of what its title names, where it can be followed: the
// artist's, or on an artist's page the venue's.
export function UpcomingShowRows({ shows, savedIds, onToggleSave, onShare, hrefOf, describe = describeByArtist }: {
  shows:        ListedShow[]
  savedIds:     Set<string>
  onToggleSave: (show: ListedShow) => void
  onShare?:     (show: ListedShow) => void
  hrefOf?:      (show: ListedShow) => string
  describe?:    (show: ListedShow) => RowText
}) {
  return (
    <RowsCard>
      {shows.map((s, i) => {
        const saved = savedIds.has(s.id)
        // "Get tickets" sits under the venue, where the text column has room,
        // as a tinted pill so it reads as something to tap. Each tap is
        // counted for /admin. Venue links are read off venues' own sites, so
        // only an http(s) address is ever made a link.
        const tickets = <TicketPill showId={s.id} artist={s.artist} url={s.ticketUrl} />
        return (
          <div key={s.id} className={`${rowClass(i)} relative ${hrefOf ? 'hover:bg-accent/5' : ''}`}>
            <RowBody show={s} text={describe(s)} titleHref={hrefOf?.(s)} extra={tickets} />
            <div className="relative z-10 flex-shrink-0 flex flex-col items-end gap-1">
              <Distance miles={s.distanceMiles} />
              <div className="flex items-center gap-1.5">
                {onShare && s.isoDate && (
                  <button
                    type="button"
                    onClick={() => onShare(s)}
                    aria-label={`Share ${s.artist} with a friend`}
                    className={`${btnSecondary} p-1.5`}
                  >
                    <TextBubble className="w-3.5 h-3.5" strokeWidth={2.25} />
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={saved}
                  onClick={() => onToggleSave(s)}
                  className={`${saved ? btnPrimary : btnSecondary} gap-1 px-2.5 py-1 text-[10px]`}
                >
                  {saved ? <Check className="w-3 h-3" strokeWidth={2.5} /> : <Bookmark className="w-3 h-3" strokeWidth={2.5} />}
                  {saved ? 'Saved' : 'Save'}
                </button>
              </div>
            </div>
          </div>
        )
      })}
    </RowsCard>
  )
}

export function ShimmerRows({ count }: { count: number }) {
  return (
    <RowsCard>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`flex items-center gap-3 px-3 py-2.5 ${i > 0 ? 'border-t border-ink/10' : ''}`}>
          <div className="shimmer w-14 h-14 rounded-card flex-shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="shimmer h-3.5 w-3/5 rounded" />
            <div className="shimmer h-2.5 w-4/5 rounded" />
          </div>
        </div>
      ))}
    </RowsCard>
  )
}

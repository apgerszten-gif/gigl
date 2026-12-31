'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Bookmark, X } from 'lucide-react'
import { TextBubble } from '@/components/icons/TextBubble'
import { useAuth } from '@/components/AuthProvider'
import { InviteSheet } from '@/components/InviteSheet'
import { LoadFailed } from '@/components/LoadFailed'
import { TicketPill } from '@/components/TicketPill'
import { fetchTicketUrls } from '@/lib/ticketLinks'
import { createClient } from '@/lib/supabase/client'
import { CrewLine } from '@/components/CrewLine'
import { loadShowCrews, type CrewMember } from '@/lib/crews'
import { formatShowDate } from '@/lib/dates'
import { loadInviteRsvps } from '@/lib/invites'
import { loadSavedShows, unsaveShow, type SavableShow, type SavedShow } from '@/lib/savedShows'
import { ArtistPhoto, DateTag, ErrorNote, Label, Place, btnSecondary } from '@/components/ui'
import { artistHref, venueHref } from '@/lib/showLinks'

// Your own upcoming plans, on You. The upcoming ones also show on your public
// profile (PublicSavedShows) for anyone who opens it, so the heading says so.
// Once a show passes it moves to the Feed's review prompt.
const PREVIEW = 3

export function SavedShowsSection() {
  const { user } = useAuth()
  const [shows, setShows]   = useState<SavedShow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [removeFailed, setRemoveFailed] = useState(false)
  // Everyone going with you, by show id (lib/crews.ts, lib/invites.ts).
  const [crews, setCrews]         = useState<Record<string, CrewMember[]>>({})
  const [inviting, setInviting]   = useState<SavableShow | null>(null)
  // Where to buy tickets, by show id, read from the catalogue (lib/ticketLinks.ts).
  const [tickets, setTickets]     = useState<Record<string, string>>({})
  const closeInvite = useCallback(() => setInviting(null), [])
  // Three shows to start; "Show all" opens the rest, and "Hide" at the top
  // right tucks the whole list away (the heading stays, so it can come back).
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden]     = useState(false)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    loadSavedShows(user.id)
      .then(result => {
        if (cancelled) return
        setFailed(false)
        setShows(result.upcoming)
        fetchTicketUrls(result.upcoming.map(show => show.show_id))
          .then(found => { if (!cancelled) setTickets(found) })
          .catch(err => console.error('ticket links failed:', err))
      })
      .catch(err => {
        console.error('saved shows failed:', err)
        if (!cancelled) setFailed(true)
      })
    // Everyone going with you, drawn as photos whoever they follow: friends
    // who said "I'm in" through an invite link, and the crew (lib/crews.ts)
    // who joined from your profile. Someone in both is shown once.
    Promise.all([
      loadInviteRsvps(user.id).catch(err => { console.error('invite replies failed:', err); return {} as Record<string, CrewMember[]> }),
      loadShowCrews(createClient(), user.id),
    ]).then(([replies, crew]) => {
      if (cancelled) return
      const merged: Record<string, CrewMember[]> = {}
      for (const source of [crew ?? {}, replies]) {
        for (const [showId, members] of Object.entries(source)) {
          const list = (merged[showId] ??= [])
          for (const member of members) if (!list.some(m => m.user_id === member.user_id)) list.push(member)
        }
      }
      setCrews(merged)
    })
    return () => { cancelled = true }
  }, [user?.id, attempt])

  function remove(show: SavedShow) {
    if (!user) return
    setRemoveFailed(false)
    setShows(current => current?.filter(s => s.id !== show.id) ?? null)
    unsaveShow(user.id, show.show_id).catch(err => {
      console.error('removing a saved show failed:', err)
      setRemoveFailed(true)
      setShows(current => current ? [...current, show].sort((a, b) => a.show_date.localeCompare(b.show_date)) : current)
    })
  }

  if (shows === null) return !failed ? null : (
    <section>
      <Label className="mb-2.5">Saved shows</Label>
      <LoadFailed what="your saved shows" note="Nothing's been lost." onRetry={() => setAttempt(n => n + 1)} />
    </section>
  )

  return (
    <section>
      <div className="mb-0.5 flex items-center justify-between">
        <Label>Saved shows</Label>
        {shows.length > 0 && (
          <button
            type="button"
            onClick={() => setHidden(h => !h)}
            aria-expanded={!hidden}
            className="text-[10px] font-semibold uppercase tracking-label text-ink-faint hover:text-accent"
          >
            {hidden ? 'Show' : 'Hide'}
          </button>
        )}
      </div>
      <p className="mb-2.5 text-[11px] leading-snug text-ink-faint">Shown on your profile until the day of the show.</p>
      {removeFailed && <div className="mb-2.5"><ErrorNote>Couldn&apos;t remove that show. Try again.</ErrorNote></div>}

      {shows.length > 0 && !hidden && (
        <div className="mb-3">
        <div className="rounded-card border-1.5 border-ink bg-cream shadow-riso overflow-hidden">
          {(expanded ? shows : shows.slice(0, PREVIEW)).map((show, i) => (
            <div
              key={show.id}
              className={`flex items-center gap-3 px-3 py-2.5 ${i % 2 ? 'bg-cream-alt' : ''} ${i > 0 ? 'border-t border-ink/10' : ''}`}
            >
              {/* The photo and name open every show Gigl has for the artist, and the
                  venue line the venue's (/artists, /venues). Not /artist/<id>: that
                  page only exists once someone has logged the show. The photo's
                  label carries the date, since its tape is the only place it shows. */}
              <Link href={artistHref(show.artist)} aria-label={`${show.artist}, ${formatShowDate(show.show_date)}`} className="flex-shrink-0">
                <ArtistPhoto name={show.artist} src={show.image_url} className="w-12 h-12" iconSize={16}>
                  <DateTag isoDate={show.show_date} />
                </ArtistPhoto>
              </Link>
              <div className="flex-1 min-w-0">
                <h3 className="font-display text-[15px] font-bold leading-tight">
                  <Link href={artistHref(show.artist)} className="block truncate hover:text-accent">{show.artist}</Link>
                </h3>
                <Link href={venueHref({ name: show.venue, city: show.city, state: show.state })} className="block mt-0.5 hover:text-accent">
                  <Place>{[show.venue, show.city, show.state].filter(Boolean).join(', ')}</Place>
                </Link>
                <TicketPill showId={show.show_id} artist={show.artist} url={tickets[show.show_id]} />
                {(crews[show.show_id] ?? []).length > 0 && <CrewLine members={crews[show.show_id]} viewerId={user?.id ?? null} />}
              </div>
              <button
                type="button"
                onClick={() => setInviting({
                  id: show.show_id, artist: show.artist, venue: show.venue, city: show.city, state: show.state,
                  isoDate: show.show_date, imageUrl: show.image_url,
                })}
                aria-label={`Invite friends to ${show.artist}`}
                className="flex-shrink-0 p-1 text-ink-muted hover:text-accent"
              >
                <TextBubble className="w-4 h-4" strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => remove(show)}
                aria-label={`Remove ${show.artist} from saved shows`}
                className="flex-shrink-0 p-1 text-ink-muted"
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>
          ))}
        </div>
        {shows.length > PREVIEW && (
          <button
            type="button"
            onClick={() => setExpanded(open => !open)}
            aria-expanded={expanded}
            className={`${btnSecondary} mt-3 w-full py-2.5 text-[11px]`}
          >
            {expanded ? 'Show fewer' : `Show all ${shows.length}`}
          </button>
        )}
        </div>
      )}

      <Link
        href="/upcoming"
        className="flex items-center gap-3 rounded-card border-1.5 border-dashed border-ink/30 px-3.5 py-3 hover:border-accent/50"
      >
        <span className="w-9 h-9 flex-shrink-0 rounded-full bg-accent/10 border border-accent/40 text-accent flex items-center justify-center">
          <Bookmark className="w-4 h-4" strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <p className="font-display text-[15px] font-bold leading-tight">Going to a show soon?</p>
          <p className="text-[10px] font-semibold uppercase tracking-label text-ink-faint">We&apos;ll remind you to review it</p>
        </div>
      </Link>

      {inviting && <InviteSheet show={inviting} onClose={closeInvite} />}
    </section>
  )
}

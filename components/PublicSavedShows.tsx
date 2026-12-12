'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Check } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { CrewLine } from '@/components/CrewLine'
import { InviteSheet } from '@/components/InviteSheet'
import { TextReminderNote } from '@/components/TextReminderNote'
import { TicketPill } from '@/components/TicketPill'
import { ArtistPhoto, Card, Chip, DateTag, ErrorNote, Label, Place, btnPrimary, btnSecondary } from '@/components/ui'
import { loadMutualFollow, loadShowCrews, type CrewMember } from '@/lib/crews'
import { formatShowDate, localTodayIso } from '@/lib/dates'
import type { PublicSavedShow } from '@/lib/publicSavedShows'
import { fetchSavedShowIds, saveShow, type SavableShow } from '@/lib/savedShows'
import { artistHref, venueHref } from '@/lib/showLinks'
import { createClient } from '@/lib/supabase/client'
import { fetchTicketUrls } from '@/lib/ticketLinks'

// "Going to" on a public profile (/u/<name>): the upcoming shows its owner has
// saved (lib/publicSavedShows.ts). The soonest three show; the rest sit behind
// "Show all", and "Hide" at the top right tucks the list away. Nothing at all when there are none.
//
// Each show has a crew (lib/crews.ts): the people going who follow each other
// with the owner. Someone who follows the owner and is followed back can tap
// "I'm going too", which saves the show to their own list, and once they're in
// they can invite more people with the same link sheet as You.
//
// The server hands over everything from yesterday on, since its date is UTC
// and already tomorrow by a US evening; once on the page, a show drops off
// at the end of its day by the visitor's own clock.
const PREVIEW = 3

function savable(show: PublicSavedShow): SavableShow {
  return {
    id: show.show_id, artist: show.artist, venue: show.venue, city: show.city, state: show.state,
    isoDate: show.show_date, imageUrl: show.image_url,
  }
}

export function PublicSavedShows({ shows, crews: firstCrews, profileId }: {
  shows:     PublicSavedShow[]
  crews:     Record<string, CrewMember[]>
  profileId: string
}) {
  const { user } = useAuth()
  const viewerId = user?.id ?? null
  const isOwn    = viewerId === profileId

  const [today, setToday]       = useState<string | null>(null)
  const [tickets, setTickets]   = useState<Record<string, string>>({})
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden]     = useState(false)
  const [crews, setCrews]       = useState(firstCrews)
  // Whether the viewer and the owner follow each other, and which shows the
  // viewer already has saved.
  const [mutual, setMutual]     = useState(false)
  const [going, setGoing]       = useState<Set<string>>(new Set())
  const [joining, setJoining]   = useState<string | null>(null)
  const [failed, setFailed]     = useState(false)
  const [inviting, setInviting] = useState<SavableShow | null>(null)
  const closeInvite = useCallback(() => setInviting(null), [])

  useEffect(() => setToday(localTodayIso()), [])

  const coming  = today ? shows.filter(show => show.show_date >= today) : shows
  const visible = expanded ? coming : coming.slice(0, PREVIEW)

  useEffect(() => {
    if (shows.length === 0) return
    let cancelled = false
    fetchTicketUrls(shows.map(show => show.show_id))
      .then(found => { if (!cancelled) setTickets(found) })
      .catch(err => console.error('ticket links failed:', err))
    return () => { cancelled = true }
  }, [shows])

  useEffect(() => {
    setMutual(false)
    setGoing(new Set())
    if (!viewerId || viewerId === profileId || shows.length === 0) return
    let cancelled = false
    const client = createClient()
    Promise.all([loadMutualFollow(client, viewerId, profileId), fetchSavedShowIds(viewerId)])
      .then(([yes, ids]) => { if (!cancelled) { setMutual(yes); setGoing(ids) } })
      .catch(err => console.error('crew lookup failed:', err))
    return () => { cancelled = true }
  }, [viewerId, profileId, shows.length])

  async function join(show: PublicSavedShow) {
    if (!viewerId || joining) return
    setJoining(show.show_id)
    setFailed(false)
    try {
      // Saved with the morning-after text on, like an invite link: the note
      // under the list says so.
      await saveShow(viewerId, savable(show), true)
      setGoing(current => new Set(current).add(show.show_id))
      loadShowCrews(createClient(), profileId).then(found => { if (found) setCrews(found) })
    } catch (err) {
      console.error('joining a show failed:', err)
      setFailed(true)
    } finally {
      setJoining(null)
    }
  }

  if (coming.length === 0) return null

  const canJoin = !!viewerId && !isOwn && mutual
  const offersJoin = canJoin && visible.some(show => !going.has(show.show_id))

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>Going to</Label>
        <button
          type="button"
          onClick={() => setHidden(h => !h)}
          aria-expanded={!hidden}
          className="text-[10px] font-semibold uppercase tracking-label text-ink-faint hover:text-accent"
        >
          {hidden ? 'Show' : 'Hide'}
        </button>
      </div>
      {!hidden && <Card className="overflow-hidden">
        {visible.map((show, i) => {
          const crew = crews[show.show_id] ?? []
          return (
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
                <div className="flex flex-wrap items-center gap-x-2">
                  <TicketPill showId={show.show_id} artist={show.artist} url={tickets[show.show_id]} />
                  {canJoin && !going.has(show.show_id) && (
                    <button
                      type="button"
                      onClick={() => join(show)}
                      disabled={joining !== null}
                      aria-label={`Add yourself to ${show.artist}`}
                      className={`${btnPrimary} mt-1.5 px-3 py-1 text-[10px]`}
                    >
                      {joining === show.show_id ? 'One sec…' : "I'm going too"}
                    </button>
                  )}
                </div>
                {crew.length > 0 && <CrewLine members={crew} viewerId={viewerId} />}
                {canJoin && going.has(show.show_id) && (
                  <div className="mt-1.5 flex items-center gap-2">
                    <Chip active compact><Check className="w-3 h-3" strokeWidth={2.5} /> You&apos;re going</Chip>
                    <button
                      type="button"
                      onClick={() => setInviting(savable(show))}
                      aria-label={`Invite friends to ${show.artist}`}
                      className={`${btnSecondary} px-2.5 py-1 text-[10px]`}
                    >
                      Invite friends
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </Card>}

      {!hidden && coming.length > PREVIEW && (
        <button
          type="button"
          onClick={() => setExpanded(open => !open)}
          aria-expanded={expanded}
          className={`${btnSecondary} w-full py-2.5 text-[11px]`}
        >
          {expanded ? 'Show fewer' : `Show all ${coming.length}`}
        </button>
      )}

      {failed && <ErrorNote>Couldn&apos;t add you to that show. Try again.</ErrorNote>}
      {offersJoin && <TextReminderNote className="px-1" />}

      {inviting && <InviteSheet show={inviting} onClose={closeInvite} />}
    </section>
  )
}

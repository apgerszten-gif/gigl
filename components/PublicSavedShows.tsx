'use client'

import { useEffect, useState } from 'react'
import { TicketPill } from '@/components/TicketPill'
import { ArtistPhoto, Card, DateTag, Label, Place } from '@/components/ui'
import { localTodayIso } from '@/lib/dates'
import { fetchTicketUrls } from '@/lib/ticketLinks'
import type { PublicSavedShow } from '@/lib/publicSavedShows'

// "Going to" on a public profile (/u/<name>): the upcoming shows its owner
// saved and chose to show (lib/publicSavedShows.ts). Nothing at all when
// there are none, so a visitor can't tell "keeps them private" from "has
// nothing coming up". Read-only: no remove, no invite.
//
// The server hands over everything from yesterday on, since its date is UTC
// and already tomorrow by a US evening; once on the page, a show drops off
// at the end of its day by the visitor's own clock.
export function PublicSavedShows({ shows }: { shows: PublicSavedShow[] }) {
  const [today, setToday]   = useState<string | null>(null)
  const [tickets, setTickets] = useState<Record<string, string>>({})

  useEffect(() => setToday(localTodayIso()), [])

  const coming = today ? shows.filter(show => show.show_date >= today) : shows

  useEffect(() => {
    if (shows.length === 0) return
    let cancelled = false
    fetchTicketUrls(shows.map(show => show.show_id))
      .then(found => { if (!cancelled) setTickets(found) })
      .catch(err => console.error('ticket links failed:', err))
    return () => { cancelled = true }
  }, [shows])

  if (coming.length === 0) return null

  return (
    <section className="space-y-3">
      <Label>Going to</Label>
      <Card className="overflow-hidden">
        {coming.map((show, i) => (
          <div
            key={show.id}
            className={`flex items-center gap-3 px-3 py-2.5 ${i % 2 ? 'bg-cream-alt' : ''} ${i > 0 ? 'border-t border-ink/10' : ''}`}
          >
            <ArtistPhoto name={show.artist} src={show.image_url} className="w-12 h-12" iconSize={16}>
              <DateTag isoDate={show.show_date} />
            </ArtistPhoto>
            <div className="flex-1 min-w-0">
              <h3 className="font-display text-[15px] font-bold leading-tight truncate">{show.artist}</h3>
              <Place className="mt-0.5">{[show.venue, show.city, show.state].filter(Boolean).join(', ')}</Place>
              <TicketPill showId={show.show_id} artist={show.artist} url={tickets[show.show_id]} />
            </div>
          </div>
        ))}
      </Card>
    </section>
  )
}

'use client'

import { ArrowUpRight, Ticket } from 'lucide-react'
import { btnSecondary } from '@/components/ui'
import { recordTicketClick } from '@/lib/visitor'

// "Get tickets": a link to the seller's page for a show that hasn't happened.
// Shown wherever an upcoming show is, not only on the Upcoming tab. Links are
// read off Ticketmaster and venues' own sites, so only an http(s) address is
// ever made a link; anything else renders nothing. Each tap is counted for
// /admin (lib/visitor.ts).
//
// `block` is the full-width button for a page built around the show (an
// invite); the default is the small pill that sits under a row's venue line.
export function TicketPill({ showId, artist, url, block = false, className = '' }: {
  showId: string
  artist: string
  url:    string | null | undefined
  block?: boolean
  className?: string
}) {
  if (!url || !/^https?:\/\//i.test(url)) return null
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => recordTicketClick(showId)}
      aria-label={`Get tickets for ${artist} (opens the seller's site)`}
      className={block
        ? `${btnSecondary} w-full py-3.5 text-xs gap-1.5 ${className}`
        : `relative z-10 mt-1.5 inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-[10px] font-bold text-accent hover:bg-accent/20 ${className}`}
    >
      <Ticket className={block ? 'w-4 h-4' : 'w-3 h-3'} strokeWidth={2.5} />
      Get tickets
      <ArrowUpRight className={block ? 'w-4 h-4' : 'w-3 h-3'} strokeWidth={2.5} />
    </a>
  )
}

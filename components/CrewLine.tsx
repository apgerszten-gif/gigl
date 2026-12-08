'use client'

import { useState } from 'react'
import Link from 'next/link'
import { PersonPhoto } from '@/components/ui'
import type { CrewMember } from '@/lib/crews'
import { firstName } from '@/lib/invites'

// "Crew" under a show's tickets pill: a small photo for each person going
// (each opens that profile) with their first name under it in tiny type, the
// viewer first as "You". Used under "Going to" on a public profile and under
// Saved shows on You, so it looks the same in both (lib/crews.ts). It stays in
// the show's text column, with no rule above it, so a show and its crew read
// as one thing.
//
// Four fit beside "Crew" on a 375px phone, even next to You's two buttons.
// Past four people the fourth place is "+N", which opens the rest.
const FIT = 4

export function CrewLine({ members, viewerId }: { members: CrewMember[]; viewerId: string | null }) {
  const [open, setOpen] = useState(false)

  const people = members
    .slice()
    .sort((a, b) => Number(b.user_id === viewerId) - Number(a.user_id === viewerId))
  const shown  = open || people.length <= FIT ? people : people.slice(0, FIT - 1)
  const hidden = people.length - shown.length

  return (
    <div className="mt-1.5 flex items-start gap-2 min-w-0">
      <span className="flex-shrink-0 h-6 flex items-center text-[10px] font-semibold uppercase tracking-label text-ink-faint">Crew</span>
      <div className="flex flex-wrap gap-x-1.5 gap-y-1 min-w-0">
        {shown.map(member => {
          const name = member.display_name || member.username
          return (
            <Link
              key={member.user_id}
              href={`/u/${member.username}`}
              aria-label={`${name}'s profile`}
              className="flex flex-col items-center min-w-0"
            >
              <PersonPhoto name={name} src={member.avatar_url} className="w-6 h-6 text-[11px] border border-ink/15" />
              <span className="mt-0.5 max-w-[40px] truncate text-[10px] leading-[12px] text-ink-muted">
                {member.user_id === viewerId ? 'You' : firstName(member.display_name, member.username)}
              </span>
            </Link>
          )
        })}
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`Show ${hidden} more people going`}
            className="w-6 h-6 flex-shrink-0 rounded-full bg-paper border border-ink/15 flex items-center justify-center text-[10px] font-bold text-ink-muted"
          >
            +{hidden}
          </button>
        )}
      </div>
    </div>
  )
}

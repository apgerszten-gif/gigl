'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { PersonPhoto } from '@/components/ui'
import type { CrewMember } from '@/lib/crews'
import { firstName } from '@/lib/invites'

// "Crew" under a show: a strip across the bottom of the show's row, with a
// photo for each person going (each opens that profile) and their first name
// under it, the viewer first as "You". Used under "Going to" on a public
// profile and under Saved shows on You, so it looks the same in both
// (lib/crews.ts). It sits under the whole row rather than in the text column
// beside the show's photo, because names under the photos need the width.
//
// Six places fit across a phone. Past six people the sixth is "+N more",
// which opens the rest. `onInvite` adds a dashed Invite place at the end.
const FIT = 6

const PLACE = 'w-12 flex flex-col items-center gap-1'
const CIRCLE = 'w-[34px] h-[34px] flex-shrink-0 rounded-full flex items-center justify-center'
const NAME = 'max-w-full truncate text-[11px] leading-tight'

export function CrewLine({ members, viewerId, onInvite }: {
  members:   CrewMember[]
  viewerId:  string | null
  onInvite?: () => void
}) {
  const [open, setOpen] = useState(false)

  const people = members
    .slice()
    .sort((a, b) => Number(b.user_id === viewerId) - Number(a.user_id === viewerId))
  const shown  = open || people.length <= FIT ? people : people.slice(0, FIT - 1)
  const hidden = people.length - shown.length

  return (
    <div className="border-t border-ink/10 px-3 pt-2 pb-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-label text-ink-faint">
        Crew · {people.length} going
      </p>
      <div className="mt-1.5 flex flex-wrap gap-x-1 gap-y-2">
        {shown.map(member => {
          const name = member.display_name || member.username
          return (
            <Link key={member.user_id} href={`/u/${member.username}`} aria-label={`${name}'s profile`} className={PLACE}>
              <PersonPhoto name={name} src={member.avatar_url} className="w-[34px] h-[34px] text-[14px] border border-ink/15" />
              <span className={`${NAME} text-ink-muted`}>
                {member.user_id === viewerId ? 'You' : firstName(member.display_name, member.username)}
              </span>
            </Link>
          )
        })}
        {hidden > 0 && (
          <button type="button" onClick={() => setOpen(true)} aria-label={`Show ${hidden} more people going`} className={PLACE}>
            <span className={`${CIRCLE} bg-paper border border-ink/15 text-[12px] font-bold text-ink`}>+{hidden}</span>
            <span className={`${NAME} text-ink-faint`}>more</span>
          </button>
        )}
        {onInvite && (
          <button type="button" onClick={onInvite} className={PLACE}>
            <span className={`${CIRCLE} border-1.5 border-dashed border-ink/30 text-ink-muted`}>
              <Plus className="w-4 h-4" strokeWidth={2} />
            </span>
            <span className={`${NAME} text-ink-faint`}>Invite</span>
          </button>
        )}
      </div>
    </div>
  )
}

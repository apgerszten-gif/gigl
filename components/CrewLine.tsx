'use client'

import Link from 'next/link'
import { PersonPhoto } from '@/components/ui'
import type { CrewMember } from '@/lib/crews'
import { firstName } from '@/lib/invites'

// "Crew" under a show: overlapping photos of the people going (each opens that
// profile) and their first names. Used under "Going to" on a public profile and
// under Saved shows on You, so it looks the same in both (lib/crews.ts).
//
// "You, Sam, Jo": the viewer first, then first names, three at most.
function crewNames(members: CrewMember[], viewerId: string | null): string {
  const names = members
    .slice()
    .sort((a, b) => Number(b.user_id === viewerId) - Number(a.user_id === viewerId))
    .map(member => member.user_id === viewerId ? 'You' : firstName(member.display_name, member.username))
  return names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

export function CrewLine({ members, viewerId }: { members: CrewMember[]; viewerId: string | null }) {
  return (
    <div className="mt-1.5 flex items-center gap-2 min-w-0">
      <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-label text-ink-faint">Crew</span>
      <div className="flex flex-shrink-0 -space-x-1.5">
        {members.slice(0, 4).map(member => (
          <Link key={member.user_id} href={`/u/${member.username}`} aria-label={`${member.display_name || member.username}'s profile`}>
            <PersonPhoto name={member.display_name || member.username} src={member.avatar_url} className="w-5 h-5 text-[10px] border border-cream" />
          </Link>
        ))}
      </div>
      <span className="text-[12px] text-ink-muted truncate">{crewNames(members, viewerId)}</span>
    </div>
  )
}

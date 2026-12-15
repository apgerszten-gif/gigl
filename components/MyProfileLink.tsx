'use client'

import Link from 'next/link'
import { useAuth } from '@/components/AuthProvider'
import { HeaderPhoto } from '@/components/ui'
import { useMyProfile } from '@/lib/useMyProfile'

// Your own photo, linking to You. For the right end of a BackHeader, so a
// page you arrived at (someone's profile) still has a way back to your own,
// as the main tabs' header has. Nothing when signed out, or on your own page.
export function MyProfileLink({ hideForUsername }: { hideForUsername?: string }) {
  const { user } = useAuth()
  const me = useMyProfile()
  if (!user) return null
  if (hideForUsername && me?.username === hideForUsername) return null
  const name = me?.display_name || me?.username || user.email || ''

  return (
    <Link href="/profile" aria-label="Your profile" className="flex-shrink-0">
      <HeaderPhoto name={name} src={me?.avatar_url} />
    </Link>
  )
}

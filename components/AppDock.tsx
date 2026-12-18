'use client'

import { usePathname } from 'next/navigation'
import BottomNav from '@/components/BottomNav'
import EventFeedBar from '@/components/EventFeedBar'
import { useEventDock } from '@/lib/eventDock'

// The dock belongs on every screen, so the root layout draws it and a new page
// gets it without asking.

// These pages render <BottomNav> themselves (the feed hangs its Log tip on it).
const OWN_DOCK = ['/feed', '/log', '/profile', '/rank', '/rankings', '/upcoming']

// Left without: the QR landing page and the sign-up steps, where five ways out
// would cost the sign-up, the log screen (and the hop to it), where the form and
// its Save button are the whole page, and the style guide, which draws its own.
const NO_DOCK = ['/nimino', '/auth', '/choose-username', '/log-show', '/log-start', '/design']

export default function AppDock() {
  const pathname = usePathname()
  // A venue's page on an event night (components/EventRating.tsx): no bar until
  // an act has been rated, then the way on to the feed stands in for the tabs.
  const eventDock = useEventDock()
  if (OWN_DOCK.includes(pathname)) return null
  if (NO_DOCK.some(path => pathname === path || pathname.startsWith(`${path}/`))) return null
  // Only on the venue page itself: the flag is cleared after the page that set it
  // has gone, so the next screen mustn't pick it up in between.
  if (pathname === '/venues' && eventDock === 'open') return null
  if (pathname === '/venues' && eventDock === 'rated') return <EventFeedBar />
  return <BottomNav />
}

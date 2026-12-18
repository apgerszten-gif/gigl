'use client'

import { usePathname } from 'next/navigation'
import BottomNav from '@/components/BottomNav'

// The dock belongs on every screen, so the root layout draws it and a new page
// gets it without asking.

// These pages render <BottomNav> themselves (the feed hangs its Log tip on it).
const OWN_DOCK = ['/feed', '/log', '/profile', '/rank', '/rankings', '/upcoming']

// Left without: the QR landing page and the sign-up steps, where five ways out
// would cost the sign-up, and the style guide, which draws its own.
const NO_DOCK = ['/nimino', '/auth', '/choose-username', '/design']

export default function AppDock() {
  const pathname = usePathname()
  if (OWN_DOCK.includes(pathname)) return null
  if (NO_DOCK.some(path => pathname === path || pathname.startsWith(`${path}/`))) return null
  return <BottomNav />
}

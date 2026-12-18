'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { btnPrimary } from '@/components/ui'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

// Stands where the dock does once someone has rated a night's acts on its
// venue's page (components/EventRating.tsx): one way on, to their feed, in
// place of the five tabs. It keeps the dock's place and size bookkeeping (see
// html.has-dock in globals.css) so the page ends where the bar starts.
export default function EventFeedBar() {
  const navRef = useRef<HTMLElement>(null)

  useIsoLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const root = document.documentElement
    const update = () => root.style.setProperty('--dock-h', `${nav.offsetHeight}px`)
    update()
    root.classList.add('has-dock')
    const ro = new ResizeObserver(update)
    ro.observe(nav)
    return () => {
      ro.disconnect()
      root.classList.remove('has-dock')
      root.style.removeProperty('--dock-h')
    }
  }, [])

  return (
    <nav ref={navRef} aria-label="Your Gigl feed" className="fixed bottom-0 inset-x-0 z-40 bg-paper">
      <div className="max-w-md mx-auto bg-paper border-t border-ink safe-bottom">
        <div className="px-5 pt-3 pb-3">
          <Link href="/feed" className={`${btnPrimary} w-full py-4 text-xs`}>
            See your Gigl feed
            <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
          </Link>
        </div>
      </div>
    </nav>
  )
}

'use client'

import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'

// Pull down from the top of any screen to refresh it, like Instagram.
//
// The body is the scroll container (see globals.css), so this watches touches
// on the document and only starts when the body is scrolled to the very top.
// It never moves the page (a transform on an ancestor would break the fixed
// dock); a small circle drops in from the top instead.
//
// What "refresh" means is up to the screen: it hears a `gigl:refresh` window
// event and pushes a promise onto `detail.waits` (the Feed reloads its list).
// A screen that doesn't listen gets a full page reload, so anything holding
// what someone has typed or picked carries `data-no-pull-refresh`.
export const REFRESH_EVENT = 'gigl:refresh'
export type RefreshDetail = { waits: Promise<unknown>[] }

const TRIGGER = 70   // px of (resisted) pull needed to refresh
const MAX_PULL = 110

// A touch that starts inside a sheet, a fixed bar or something with its own
// scrolling belongs to that, not to us.
function ownsTouch(el: Element | null): boolean {
  for (let n: Element | null = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    const s = getComputedStyle(n)
    if (s.position === 'fixed') return true
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && n.scrollHeight > n.clientHeight) return true
    if (s.overflowX === 'auto' || s.overflowX === 'scroll') {
      if (n.scrollWidth > n.clientWidth) return true
    }
  }
  return false
}

export default function PullToRefresh() {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const pullRef = useRef(0)
  const busy = useRef(false)

  useEffect(() => {
    let startY = 0
    let startX = 0
    let tracking = false
    let pulling = false

    const set = (v: number) => { pullRef.current = v; setPull(v) }

    async function refresh() {
      busy.current = true
      setRefreshing(true)
      set(TRIGGER * 0.7)
      const detail: RefreshDetail = { waits: [] }
      window.dispatchEvent(new CustomEvent<RefreshDetail>(REFRESH_EVENT, { detail }))
      if (detail.waits.length === 0) { window.location.reload(); return }
      try { await Promise.allSettled(detail.waits) } finally {
        busy.current = false
        setRefreshing(false)
        set(0)
      }
    }

    function onStart(e: TouchEvent) {
      tracking = false; pulling = false
      if (busy.current || e.touches.length !== 1) return
      if (document.body.scrollTop > 0) return
      if (document.querySelector('[data-no-pull-refresh]')) return
      if (ownsTouch(e.target as Element)) return
      startY = e.touches[0].clientY
      startX = e.touches[0].clientX
      tracking = true
    }

    function onMove(e: TouchEvent) {
      if (!tracking) return
      const dy = e.touches[0].clientY - startY
      const dx = e.touches[0].clientX - startX
      if (!pulling) {
        if (Math.abs(dx) > Math.abs(dy) || dy < 0) { if (dy < -6) tracking = false; return }
        if (dy < 8) return
        pulling = true
      }
      if (document.body.scrollTop > 0) { tracking = false; pulling = false; set(0); return }
      if (e.cancelable) e.preventDefault()
      set(Math.min(MAX_PULL, dy * 0.5))
    }

    function onEnd() {
      if (!pulling) { tracking = false; return }
      tracking = false; pulling = false
      if (pullRef.current >= TRIGGER) void refresh()
      else set(0)
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: false })
    document.addEventListener('touchend', onEnd, { passive: true })
    document.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onEnd)
    }
  }, [])

  if (pull <= 0 && !refreshing) return null
  const ready = pull >= TRIGGER
  return (
    <div
      aria-hidden
      className="fixed left-1/2 z-50 pointer-events-none"
      style={{
        top: 'max(env(safe-area-inset-top, 0px), 8px)',
        transform: `translate(-50%, ${pull - 36}px)`,
        transition: pullRef.current === 0 || refreshing ? 'transform 200ms ease-out' : 'none',
      }}
    >
      <div className="w-9 h-9 rounded-full bg-cream border border-ink/15 shadow-riso flex items-center justify-center">
        <RefreshCw
          className={`w-4 h-4 text-accent ${refreshing ? 'animate-spin' : ''}`}
          style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)`, opacity: ready ? 1 : 0.6 }}
        />
      </div>
    </div>
  )
}

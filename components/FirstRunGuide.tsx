'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { NAMES, tourCount, tourLine, type TourStep } from '@/lib/firstRunCopy'
import type { Guide } from '@/lib/firstRun'

// The friend on the couch. Dims the screen, cuts a hole round the one thing to
// tap, and says what to do in a card with a tail pointing at it. Taps inside
// the hole go through to the real control; taps anywhere else do nothing.
// Anchors are elements marked `data-tour="name"`.

type Rect = { x: number; y: number; w: number; h: number }

const PAD = 6
const RADIUS = 14

function holePath(vw: number, vh: number, r: Rect) {
  const { x, y, w, h } = r
  const c = Math.min(RADIUS, w / 2, h / 2)
  return `M0 0H${vw}V${vh}H0Z M${x + c} ${y}H${x + w - c}A${c} ${c} 0 0 1 ${x + w} ${y + c}V${y + h - c}A${c} ${c} 0 0 1 ${x + w - c} ${y + h}H${x + c}A${c} ${c} 0 0 1 ${x} ${y + h - c}V${y + c}A${c} ${c} 0 0 1 ${x + c} ${y}Z`
}

function Avatar({ guide }: { guide: Guide }) {
  return (
    <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-accent font-display text-[12px] font-bold text-cream">
      {NAMES[guide].name[0]}
    </span>
  )
}

export function FirstRunGuide({
  step, guide, performance = 0, anchors = [], dim = true, hidden = false,
  tap, action, onSkipTour,
}: {
  step: TourStep
  guide: Guide
  // The Performance rating, so the Venue card can react to it.
  performance?: number
  // data-tour names to cut a hole round. None: the card sits at the top with
  // no dimming (used over the app's own sheets).
  anchors?: string[]
  dim?: boolean
  // Out of the way while the keyboard is up.
  hidden?: boolean
  // What to tap, shown as a hint where there's no Next button.
  tap?: string
  action?: { label: string; onClick: () => void; quiet?: boolean }
  onSkipTour: () => void
}) {
  const [rect, setRect] = useState<Rect | null>(null)
  const [vp, setVp] = useState({ w: 0, h: 0 })
  const [cardH, setCardH] = useState(150)
  const cardRef = useRef<HTMLDivElement>(null)
  const key = anchors.join('|')
  const line = tourLine(step, guide, performance)

  // Follow the anchors every frame: the page scrolls under them, the keyboard
  // resizes things, and some of them only mount a moment after the step does.
  useEffect(() => {
    if (!key) { setRect(null); return }
    const names = key.split('|')
    let raf = 0
    let scrolled = false
    const tick = () => {
      const w = document.documentElement.clientWidth
      const h = window.innerHeight
      const els = names.map(n => document.querySelector<HTMLElement>(`[data-tour="${n}"]`)).filter((e): e is HTMLElement => !!e)
      if (els.length) {
        const rs = els.map(e => e.getBoundingClientRect())
        const x1 = Math.min(...rs.map(r => r.left)), y1 = Math.min(...rs.map(r => r.top))
        const x2 = Math.max(...rs.map(r => r.right)), y2 = Math.max(...rs.map(r => r.bottom))
        // Bring it into view once, with room for the card.
        if (!scrolled && (y1 < 90 || y2 > h - 150) && !isFixed(els[0])) {
          scrolled = true
          els[0].scrollIntoView({ block: 'center', behavior: 'smooth' })
        } else if (!scrolled) {
          scrolled = true
        }
        const x = Math.max(4, x1 - PAD), y = Math.max(4, y1 - PAD)
        const next = { x, y, w: Math.min(w - 4, x2 + PAD) - x, h: Math.min(h - 4, y2 + PAD) - y }
        setRect(prev => (prev && Math.abs(prev.x - next.x) < 0.5 && Math.abs(prev.y - next.y) < 0.5 && Math.abs(prev.w - next.w) < 0.5 && Math.abs(prev.h - next.h) < 0.5 ? prev : next))
      } else {
        setRect(null)
      }
      setVp(prev => (prev.w === w && prev.h === h ? prev : { w, h }))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [key])

  useEffect(() => {
    if (!anchors.length) setVp({ w: document.documentElement.clientWidth, h: window.innerHeight })
  }, [anchors.length])

  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setCardH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [hidden, step])

  if (typeof document === 'undefined' || hidden) return null
  // Wait for the first measurement rather than flashing a card in the wrong place.
  if (anchors.length && (!rect || !vp.w)) return null

  const cw = Math.min(340, Math.max(240, vp.w - 24))
  let left = Math.max(12, (vp.w - cw) / 2)
  let top = 12
  let tail: { x: number; up: boolean } | null = null
  if (rect) {
    const below = rect.y + rect.h + 14
    const above = rect.y - 14 - cardH
    const room = vp.h - 8
    const useBelow = below + cardH <= room || (above < 8 && room - below >= rect.y)
    top = useBelow ? Math.min(below, room - cardH) : Math.max(8, above)
    left = Math.min(Math.max(12, rect.x + rect.w / 2 - cw / 2), vp.w - cw - 12)
    tail = { x: Math.min(Math.max(22, rect.x + rect.w / 2 - left), cw - 22), up: useBelow }
  }

  const overlay = (
    <>
      {dim && rect && (
        <>
          {/* The hole is a clip-path, so taps inside it fall through to the page. */}
          <div
            aria-hidden
            className="fixed inset-0 z-[90]"
            style={{ background: 'rgba(12, 8, 5, 0.74)', clipPath: `path(evenodd, "${holePath(vp.w, vp.h, rect)}")`, touchAction: 'none', overscrollBehavior: 'contain' }}
          />
          <div
            aria-hidden
            className="pointer-events-none fixed z-[91] rounded-[14px] border-2 border-accent"
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, boxShadow: '0 0 0 2px rgba(191,115,74,.25), 0 0 22px rgba(211,145,106,.45)' }}
          />
        </>
      )}
      <div
        ref={cardRef}
        role="note"
        aria-live="polite"
        className="fixed z-[120] rounded-card border border-ink/30 bg-cream px-4 pb-3 pt-3.5 text-ink shadow-riso-lg"
        style={{ left, top, width: cw, paddingTop: 14 }}
      >
        <div className="flex items-center justify-between gap-3">
          {line.label
            ? <span className="tape-edge -rotate-2 bg-tape px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-tape-ink">{line.label}</span>
            : <span />}
          <span className="font-mono text-[11px] font-bold tracking-label text-ink-faint">{tourCount(step)}</span>
        </div>
        <p className="mt-2.5 text-[15px] leading-snug text-ink">{line.text}</p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <Avatar guide={guide} />
            <span className="truncate text-[12px] font-semibold text-ink-muted">{NAMES[guide].name}</span>
          </span>
          <span className="flex flex-shrink-0 items-center gap-3">
            <button type="button" onClick={onSkipTour} className="text-[12px] font-semibold text-ink-muted underline underline-offset-[3px]">
              Skip tour
            </button>
            {action ? (
              <button
                type="button"
                onClick={action.onClick}
                className={action.quiet
                  ? 'rounded-full border border-ink/30 px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-label text-ink'
                  : 'rounded-full bg-accent px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-label text-cream'}
              >
                {action.label}
              </button>
            ) : tap ? (
              <span className="rounded-full border border-accent/60 px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-label text-accent">{tap}</span>
            ) : null}
          </span>
        </div>
        {tail && (
          <span
            aria-hidden
            className={`absolute h-3 w-3 rotate-45 bg-cream ${tail.up ? '-top-[7px] border-l border-t border-ink/30' : '-bottom-[7px] border-b border-r border-ink/30'}`}
            style={{ left: tail.x - 6 }}
          />
        )}
      </div>
    </>
  )

  return createPortal(overlay, document.body)
}

// A pill at the top of the Feed. Nothing is dimmed: they can scroll straight away.
export function FirstRunPill({ guide, onClose }: { guide: Guide; onClose: () => void }) {
  return (
    <div className="flex items-center gap-2.5 rounded-full bg-ink py-2 pl-2 pr-2 text-paper" role="note">
      <Avatar guide={guide} />
      <p className="flex-1 min-w-0 text-[13px] font-semibold leading-snug">{tourLine('feed', guide).text}</p>
      <button type="button" onClick={onClose} aria-label="Hide this" className="flex-shrink-0 rounded-full p-1.5 text-paper/70">
        <X className="h-3.5 w-3.5" strokeWidth={2.5} />
      </button>
    </div>
  )
}

function isFixed(el: HTMLElement | null) {
  for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) {
    if (getComputedStyle(n).position === 'fixed') return true
  }
  return false
}

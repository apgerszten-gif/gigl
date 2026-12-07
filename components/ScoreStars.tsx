'use client'

import { useEffect, useRef, useState } from 'react'
import { Stars } from '@/components/ui'
import { computeShowScore } from '@/lib/rating'

// A log's stars that open what they're made of. The score on a card is the
// average of two ratings (lib/rating.ts), so tapping it shows each one:
// Performance and Venue, in stars like everything else, never as numbers.
// Closes on a second tap, a tap anywhere else, or Escape.
export function ScoreStars({ performance, venue, size = 13 }: {
  performance: number
  venue:       number
  size?:       number
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const row = (label: string, score: number) => (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[10px] font-semibold uppercase tracking-label text-ink-muted">{label}</span>
      <Stars score={score} size={12} />
    </div>
  )

  return (
    <span ref={box} className="relative inline-flex">
      <button
        type="button"
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(o => !o) }}
        aria-expanded={open}
        aria-label="See the performance and venue ratings"
        className="-m-1 p-1"
      >
        <Stars score={computeShowScore(performance, venue)} size={size} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Rating breakdown"
          className="absolute top-full right-0 z-30 mt-1.5 w-[200px] space-y-2 rounded-card border border-ink/20 bg-cream px-3.5 py-3 shadow-riso-lg"
        >
          {row('Performance', performance)}
          {row('Venue', venue)}
          <p className="border-t border-ink/10 pt-2 text-[11px] leading-snug text-ink-faint">
            The stars on the card are the average of the two.
          </p>
        </div>
      )}
    </span>
  )
}

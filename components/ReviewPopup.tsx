'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

// One review lifted off the Feed and shown on its own over a scrim: what a
// card's time opens, and where a texted review (/feed/<log id>) lands.
// Closes on the scrim, the close button and Escape.
//
// Not a Sheet (components/Sheet.tsx): that one slides in on a transform, and
// a transformed parent would pin the card's own position: fixed pop-ups (the
// ••• menu's sheet) to the popup instead of the screen. It sits under the
// comments (z-[100]) and the sheets (z-[110]) so those open on top of it.
export function ReviewPopup({ label, onClose, children }: {
  label: string
  onClose: () => void
  children: React.ReactNode
}) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 10)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey) }
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className={`fixed inset-0 z-[90] overflow-y-auto overscroll-contain transition-opacity duration-200 ${shown ? 'opacity-100' : 'opacity-0'}`}
    >
      <button type="button" aria-label="Close" onClick={onClose} className="fixed inset-0 bg-scrim" />
      <div className="pointer-events-none relative mx-auto flex min-h-full max-w-md flex-col justify-center px-5 pt-[calc(16px+env(safe-area-inset-top))] pb-[calc(24px+env(safe-area-inset-bottom))]">
        <div className="mb-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pointer-events-auto rounded-full border-1.5 border-ink bg-cream p-1.5 text-ink shadow-riso"
          >
            <X className="w-4 h-4" strokeWidth={2.25} />
          </button>
        </div>
        <div className="pointer-events-auto">{children}</div>
      </div>
    </div>
  )
}

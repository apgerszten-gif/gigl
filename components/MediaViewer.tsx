'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { X } from 'lucide-react'
import { isVideoUrl } from '@/lib/media'

// A log's photos and videos full screen, uncropped: opened by tapping a photo
// in a MediaGrid (Feed, You, profiles, review pages), a timeline thumbnail
// (ShowHistory) or an artist page's PhotoRow, which crop them to fit
// the card. Swipe sideways between them; ✕, Escape or a tap on the dark
// space around a photo closes it. Plain black and white rather than the
// theme's tokens, which are dark-on-dark here (cream is a dark brown).
export function MediaViewer({ urls, start, onClose }: {
  urls:    string[]
  start:   number
  onClose: () => void
}) {
  const strip = useRef<HTMLDivElement | null>(null)
  const [index, setIndex] = useState(start)

  // Open on the one that was tapped.
  useEffect(() => {
    const el = strip.current
    if (el) el.scrollLeft = start * el.clientWidth
  }, [start])

  // Nothing behind it scrolls, and Escape and the arrow keys work.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      const el = strip.current
      if (e.key === 'Escape') onClose()
      else if (el && e.key === 'ArrowRight') el.scrollBy({ left: el.clientWidth, behavior: 'smooth' })
      else if (el && e.key === 'ArrowLeft') el.scrollBy({ left: -el.clientWidth, behavior: 'smooth' })
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photos and videos"
      className="fixed inset-0 z-[120] bg-black text-white"
      onClick={e => e.stopPropagation()}
    >
      <div
        ref={strip}
        onScroll={e => {
          const el = e.currentTarget
          setIndex(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)))
        }}
        className="no-scrollbar absolute inset-0 flex overflow-x-auto snap-x snap-mandatory"
      >
        {urls.map((url, i) => (
          <div
            key={i}
            onClick={onClose}
            className="relative flex-shrink-0 w-full h-full snap-center flex items-center justify-center px-2 pt-14 pb-[calc(40px+env(safe-area-inset-bottom))]"
          >
            {isVideoUrl(url) ? (
              <video
                src={url}
                controls
                // The one that was tapped starts at once, with sound: the tap
                // that opened this is the person asking to watch it.
                autoPlay={i === start}
                playsInline
                onClick={e => e.stopPropagation()}
                className="max-w-full max-h-full"
              />
            ) : (
              <div className="relative w-full h-full" onClick={e => e.stopPropagation()}>
                <Image src={url} alt="" fill sizes="100vw" style={{ objectFit: 'contain' }} priority={i === start} />
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[calc(12px+env(safe-area-inset-top))] pointer-events-none">
        <span className="font-mono text-[12px] font-bold tracking-label text-white/80">
          {urls.length > 1 ? `${index + 1} / ${urls.length}` : ''}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="pointer-events-auto w-9 h-9 rounded-full bg-black/50 border border-white/20 flex items-center justify-center"
        >
          <X className="w-5 h-5" strokeWidth={2} />
        </button>
      </div>

      {urls.length > 1 && (
        <div className="absolute inset-x-0 bottom-[calc(16px+env(safe-area-inset-bottom))] flex justify-center gap-1.5 pointer-events-none">
          {urls.map((_, i) => (
            <span key={i} className={`w-1.5 h-1.5 rounded-full ${i === index ? 'bg-white' : 'bg-white/30'}`} />
          ))}
        </div>
      )}
    </div>
  )
}

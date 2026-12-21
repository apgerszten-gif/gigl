'use client'

import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { Play } from 'lucide-react'
import { MediaViewer } from '@/components/MediaViewer'
import { framingStyle, isVideoUrl, readFraming } from '@/lib/media'

// A row of a show's photos and videos side by side (the show page's), each
// opening them all full screen in MediaViewer, the same as a MediaGrid on the
// Feed. A video shows its first frame under a play mark. With more than fit
// across the row scrolls sideways.
export function PhotoRow({ urls }: { urls: string[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const close = useCallback(() => setOpen(null), [])
  return (
    <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
      {urls.map((url, i) => {
        const video = isVideoUrl(url)
        return (
          <button
            type="button"
            key={url}
            onClick={() => setOpen(i)}
            aria-label={video ? `Play video ${i + 1} of ${urls.length}` : urls.length > 1 ? `Open photo ${i + 1} of ${urls.length}` : 'Open photo'}
            className="relative flex-1 min-w-[112px] h-28 rounded-card border-1.5 border-ink overflow-hidden bg-paper cursor-zoom-in"
          >
            {video ? (
              <>
                <video src={url} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                <span className="absolute inset-0 flex items-center justify-center text-white">
                  <Play className="w-7 h-7 drop-shadow" strokeWidth={2.25} fill="currentColor" />
                </span>
              </>
            ) : (
              <Image src={url} alt="" fill sizes={`${Math.round(140 * readFraming(url).zoom)}px`} style={framingStyle(readFraming(url))} />
            )}
          </button>
        )
      })}
      {open !== null && createPortal(<MediaViewer urls={urls} start={open} onClose={close} />, document.body)}
    </div>
  )
}

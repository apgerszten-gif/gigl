'use client'

import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { MediaViewer } from '@/components/MediaViewer'

// A row of photos side by side (the artist page's), each opening them all
// full screen in MediaViewer, the same as a MediaGrid on the Feed.
export function PhotoRow({ urls }: { urls: string[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const close = useCallback(() => setOpen(null), [])
  return (
    <div className="flex gap-1.5">
      {urls.map((url, i) => (
        <button
          type="button"
          key={url}
          onClick={() => setOpen(i)}
          aria-label={urls.length > 1 ? `Open photo ${i + 1} of ${urls.length}` : 'Open photo'}
          className="relative flex-1 h-28 rounded-card border-1.5 border-ink overflow-hidden cursor-zoom-in"
        >
          <Image src={url} alt="" fill sizes="140px" className="object-cover" />
        </button>
      ))}
      {open !== null && createPortal(<MediaViewer urls={urls} start={open} onClose={close} />, document.body)}
    </div>
  )
}

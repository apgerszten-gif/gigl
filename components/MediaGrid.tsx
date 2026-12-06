'use client'

import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { isVideoUrl } from '@/lib/media'
import { VideoPlayer } from './VideoPlayer'
import { MediaViewer } from './MediaViewer'

// A log's photos and videos on a card, cropped to fit. Tapping a photo or a
// video opens them all full screen and uncropped (MediaViewer), a video with
// its own controls and sound; on the card a video still plays on loop, muted.
export function MediaGrid({ urls, maxHeight = 220, wide = false }: { urls: string[]; maxHeight?: number | string; wide?: boolean }) {
  const [open, setOpen] = useState<number | null>(null)
  const close = useCallback(() => setOpen(null), [])
  if (urls.length === 0) return null

  const photo = (url: string, i: number, sizes: string) => (
    <button
      type="button"
      aria-label={urls.length > 1 ? `Open photo ${i + 1} of ${urls.length}` : 'Open photo'}
      onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(i) }}
      className="relative block w-full cursor-zoom-in"
      style={{ height: maxHeight }}
    >
      <Image src={url} alt="" fill sizes={sizes} style={{ objectFit: 'cover' }} />
    </button>
  )

  return (
    <>
      {urls.length === 1 ? (
        isVideoUrl(urls[0])
          ? <VideoPlayer src={urls[0]} style={{ maxHeight, objectFit: 'cover' }} onExpand={() => setOpen(0)} />
          : photo(urls[0], 0, '430px')
      ) : (
        <div style={{ display: 'flex', gap: 2, overflowX: 'auto' }}>
          {urls.map((url, i) => (
            <div key={i} style={{ flexShrink: 0, width: wide ? '88%' : '78%', maxWidth: wide ? 420 : 280 }}>
              {isVideoUrl(url)
                ? <VideoPlayer src={url} style={{ height: maxHeight, objectFit: 'cover' }} onExpand={() => setOpen(i)} />
                : photo(url, i, wide ? '420px' : '280px')}
            </div>
          ))}
        </div>
      )}
      {/* At the top of the page, so a card's overflow or animation can't
          trap the full-screen view inside it. */}
      {open !== null && createPortal(<MediaViewer urls={urls} start={open} onClose={close} />, document.body)}
    </>
  )
}

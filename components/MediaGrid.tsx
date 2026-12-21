'use client'

import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { framingStyle, isVideoUrl, readFraming } from '@/lib/media'
import { VideoPlayer } from './VideoPlayer'
import { MediaViewer } from './MediaViewer'

// A log's photos and videos on a card, cropped to fit. Tapping a photo or a
// video opens them all full screen and uncropped (MediaViewer), a video with
// its own controls and sound; on the card a video still plays on loop, muted.
// `framed` gives photos the Feed card's fixed shape (2:1 alone, 8:5 in a
// row), the one PhotoFramer shows, in place of a fixed height.
export function MediaGrid({ urls, maxHeight = 220, wide = false, framed = false }: { urls: string[]; maxHeight?: number | string; wide?: boolean; framed?: boolean }) {
  const [open, setOpen] = useState<number | null>(null)
  const close = useCallback(() => setOpen(null), [])
  if (urls.length === 0) return null
  const shape = framed ? { aspectRatio: urls.length > 1 ? '8 / 5' : '2 / 1' } : { height: maxHeight }

  // `width` is how wide the box is at most; a zoomed photo asks for a bigger
  // source, so it stays sharp.
  const photo = (url: string, i: number, width: number) => {
    const framing = readFraming(url)
    return (
      <button
        type="button"
        aria-label={urls.length > 1 ? `Open photo ${i + 1} of ${urls.length}` : 'Open photo'}
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(i) }}
        className="relative block w-full overflow-hidden cursor-zoom-in"
        style={shape}
      >
        <Image src={url} alt="" fill sizes={`${Math.round(width * framing.zoom)}px`} style={framingStyle(framing)} />
      </button>
    )
  }

  return (
    <>
      {urls.length === 1 ? (
        isVideoUrl(urls[0])
          ? <VideoPlayer src={urls[0]} style={{ maxHeight, objectFit: 'cover' }} onExpand={() => setOpen(0)} />
          : photo(urls[0], 0, 430)
      ) : (
        <div style={{ display: 'flex', gap: 2, overflowX: 'auto' }}>
          {urls.map((url, i) => (
            <div key={i} style={{ flexShrink: 0, width: wide ? '88%' : '78%', maxWidth: wide ? 420 : 280 }}>
              {isVideoUrl(url)
                ? <VideoPlayer src={url} style={{ ...shape, width: '100%', objectFit: 'cover' }} onExpand={() => setOpen(i)} />
                : photo(url, i, wide ? 420 : 280)}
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

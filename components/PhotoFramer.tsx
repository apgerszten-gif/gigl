'use client'

import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sheet } from '@/components/Sheet'
import { btnPrimary } from '@/components/ui'
import { MAX_ZOOM, framingStyle, type Framing } from '@/lib/media'

// Choosing which part of a photo shows on its card: drag to move it, pinch or
// slide to zoom. The box is the card's own shape (`aspect`), so what's in it
// is what the Feed shows. Nothing is cut out of the file.
export function PhotoFramer({ src, initial, aspect, onDone, onClose }: {
  src: string
  initial: Framing
  aspect: number
  onDone: (framing: Framing) => void
  onClose: () => void
}) {
  const [framing, setFraming] = useState(initial)
  const box = useRef<HTMLDivElement>(null)
  const natural = useRef<{ w: number; h: number } | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())

  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
  const setZoom = (zoom: number) => setFraming(f => ({ ...f, zoom: clamp(zoom, 1, MAX_ZOOM) }))

  function move(e: React.PointerEvent) {
    const last = pointers.current.get(e.pointerId)
    const el = box.current
    const size = natural.current
    if (!last || !el || !size) return
    const next = { x: e.clientX, y: e.clientY }
    const others = Array.from(pointers.current.entries()).filter(([id]) => id !== e.pointerId).map(([, p]) => p)
    pointers.current.set(e.pointerId, next)

    if (others.length > 0) {
      const before = Math.hypot(last.x - others[0].x, last.y - others[0].y)
      const after = Math.hypot(next.x - others[0].x, next.y - others[0].y)
      if (before > 0) setFraming(f => ({ ...f, zoom: clamp(f.zoom * (after / before), 1, MAX_ZOOM) }))
      return
    }

    const W = el.clientWidth
    const H = el.clientHeight
    setFraming(f => {
      const scale = Math.max(W / size.w, H / size.h) * f.zoom
      const overX = size.w * scale - W
      const overY = size.h * scale - H
      return {
        ...f,
        x: overX > 0.5 ? clamp(f.x - ((next.x - last.x) / overX) * 100, 0, 100) : f.x,
        y: overY > 0.5 ? clamp(f.y - ((next.y - last.y) / overY) * 100, 0, 100) : f.y,
      }
    })
  }

  const lift = (e: React.PointerEvent) => { pointers.current.delete(e.pointerId) }

  return createPortal(
    <Sheet title="Frame your photo" blurb="Drag to move it. Pinch or slide to zoom." onClose={onClose}>
      <div
        ref={box}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }) }}
        onPointerMove={move}
        onPointerUp={lift}
        onPointerCancel={lift}
        className="relative w-full overflow-hidden rounded-card border-1.5 border-ink select-none cursor-grab active:cursor-grabbing"
        style={{ aspectRatio: String(aspect), touchAction: 'none' }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt="Your photo"
          draggable={false}
          ref={el => { if (el?.complete && el.naturalWidth) natural.current = { w: el.naturalWidth, h: el.naturalHeight } }}
          onLoad={e => { natural.current = { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight } }}
          onError={onClose}
          className="pointer-events-none block h-full w-full"
          style={framingStyle(framing)}
        />
      </div>
      <input
        type="range" min={1} max={MAX_ZOOM} step={0.01} value={framing.zoom}
        onChange={e => setZoom(Number(e.target.value))}
        aria-label="Zoom"
        className="mt-4 w-full accent-[rgb(var(--c-accent))]"
      />
      <button type="button" onClick={() => onDone(framing)} className={`${btnPrimary} mt-4 w-full py-3.5 text-[14px]`}>
        Done
      </button>
    </Sheet>,
    document.body,
  )
}

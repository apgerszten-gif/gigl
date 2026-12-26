'use client'

import { useState } from 'react'

// A photo that gives way to its placeholder when it can't load. Artist and
// venue photos are linked from other sites, so one can go missing any day.
export function Photo({ src, alt = '', lazy = false, fallback }: {
  src: string | null | undefined; alt?: string; lazy?: boolean; fallback: React.ReactNode
}) {
  const [broken, setBroken] = useState<string | null>(null)
  if (!src || broken === src) return <>{fallback}</>
  return (
    <img
      src={src}
      alt={alt}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      // One that failed before the page woke up never fires onError. Asked
      // through decode, since a lazy one still waiting can look the same.
      ref={img => { if (img?.complete && img.naturalWidth === 0) img.decode().catch(() => setBroken(src)) }}
      onError={() => setBroken(src)}
      className="w-full h-full object-cover"
    />
  )
}

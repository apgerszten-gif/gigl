export function isVideoUrl(url: string): boolean {
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
  return ['mp4', 'mov', 'webm', 'm4v', 'avi'].includes(ext ?? '')
}

export function resolveMediaUrls(row: { media_urls?: string[] | null; photo_url: string | null }): string[] {
  if (row.media_urls && row.media_urls.length > 0) return row.media_urls
  return row.photo_url ? [row.photo_url] : []
}

// How a photo is framed on a card: the CSS object-position (x and y, 0-100)
// and a zoom about that same point. It's kept on the stored URL as
// ?pos=x-y-zoom, so the file is never cut and no column is needed.
export type Framing = { x: number; y: number; zoom: number }
export const CENTRED: Framing = { x: 50, y: 50, zoom: 1 }
export const MAX_ZOOM = 3
const POS = /\?pos=(\d{1,3})-(\d{1,3})-(\d{3})$/

export function readFraming(url: string): Framing {
  const m = url.match(POS)
  if (!m) return CENTRED
  return { x: Math.min(100, Number(m[1])), y: Math.min(100, Number(m[2])), zoom: Math.min(MAX_ZOOM, Math.max(1, Number(m[3]) / 100)) }
}

export function withFraming(url: string, f: Framing): string {
  const bare = url.replace(POS, '')
  const [x, y, z] = [Math.round(f.x), Math.round(f.y), Math.round(f.zoom * 100)]
  return x === 50 && y === 50 && z === 100 ? bare : `${bare}?pos=${x}-${y}-${z}`
}

export function framingStyle(f: Framing) {
  const at = `${f.x}% ${f.y}%`
  return {
    objectFit: 'cover' as const,
    objectPosition: at,
    ...(f.zoom > 1 ? { transform: `scale(${f.zoom})`, transformOrigin: at } : {}),
  }
}

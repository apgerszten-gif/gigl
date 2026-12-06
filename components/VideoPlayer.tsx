'use client'
import { useState } from 'react'
import { Maximize2 } from 'lucide-react'

interface Props {
  src: string
  style?: React.CSSProperties
  // When given, a tap opens the video full screen (MediaViewer) instead of
  // toggling the sound, and the corner badge shows that instead of the speaker.
  onExpand?: () => void
}

export function VideoPlayer({ src, style, onExpand }: Props) {
  const [muted, setMuted] = useState(true)
  return (
    <div style={{ position: 'relative', width: '100%', lineHeight: 0 }}>
      <video
        src={src}
        autoPlay
        muted={muted}
        loop
        playsInline
        onClick={() => { if (onExpand) onExpand(); else setMuted(m => !m) }}
        style={{ display: 'block', width: '100%', cursor: onExpand ? 'zoom-in' : 'pointer', ...style }}
      />
      <div style={{
        position: 'absolute', bottom: 8, right: 8,
        background: 'rgba(0,0,0,0.55)', borderRadius: 20,
        padding: '3px 10px', fontSize: 12, color: '#fff',
        pointerEvents: 'none', lineHeight: 1.4,
        display: 'flex', alignItems: 'center',
      }}>
        {onExpand ? <Maximize2 size={13} strokeWidth={2.25} aria-label="Open full screen" /> : muted ? '🔇' : '🔊'}
      </div>
    </div>
  )
}

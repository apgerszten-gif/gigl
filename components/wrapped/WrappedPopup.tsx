'use client'

import { useEffect } from 'react'
import { X } from 'lucide-react'
import { Label, btnPrimary } from '@/components/ui'
import { Logo } from '@/components/Logo'

// The Wrapped popup over the Feed (components/wrapped/WrappedFlow.tsx): shown
// once to each person while it's switched on in /admin.
export function WrappedPopup({ signedIn, onStart, onDismiss }: {
  signedIn:  boolean
  onStart:   () => void
  onDismiss: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDismiss() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDismiss])

  return (
    <div className="fixed inset-0 z-[105] flex items-center justify-center px-5">
      <button type="button" aria-label="Close" onClick={onDismiss} className="absolute inset-0 bg-black/60" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your top artists, live"
        className="relative w-full max-w-sm rounded-card border-1.5 border-ink bg-cream shadow-riso-lg px-5 pt-5 pb-4 fade-up"
      >
        <button type="button" onClick={onDismiss} aria-label="Close" className="absolute top-3 right-3 p-1 text-ink-muted">
          <X className="w-5 h-5" strokeWidth={2} />
        </button>

        <Lockup />
        <WrappedToShows />

        <Label tone="accent" className="mt-5">Spotify Wrapped is out</Label>
        <h2 className="mt-1 font-display text-[26px] font-bold tracking-tight leading-[1.05]">
          Your top artists, <span className="text-accent">live.</span>
        </h2>
        <p className="mt-2 text-[13px] leading-snug text-ink-muted">
          Add a screenshot of your Spotify Wrapped or Apple Music Replay. We&apos;ll find who&apos;s playing near you, and the shows you might have been to.
        </p>

        <button type="button" onClick={onStart} className={`${btnPrimary} w-full mt-4 py-3.5 text-xs`}>
          Add my Wrapped
        </button>
        <button type="button" onClick={onDismiss} className="w-full mt-2 py-2 text-[13px] font-semibold text-ink-muted">
          No thanks
        </button>
        {!signedIn && (
          <p className="text-center text-[11px] text-ink-faint">No account needed to start</p>
        )}
      </div>
    </div>
  )
}

// "Gigl/ × Spotify" across the top. The Spotify mark is drawn in Gigl's clay
// rather than Spotify green, so it sits in the palette.
function Lockup() {
  return (
    <div className="flex items-center justify-center gap-2.5 pr-6" aria-label="Gigl and Spotify">
      <Logo size="text-[22px]" />
      <span className="font-mono text-[13px] font-bold text-ink-faint" aria-hidden="true">×</span>
      <span className="flex items-center gap-1.5 text-accent-light" aria-hidden="true">
        <SpotifyMark className="w-[22px] h-[22px]" />
        <span className="font-sans text-[17px] font-bold tracking-tight">Spotify</span>
      </span>
    </div>
  )
}

function SpotifyMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor">
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </svg>
  )
}

// What the flow does, in one picture: a Wrapped summary card (Top artists and
// Top songs, the screenshot it asks for) turning into a show near you. Drawn
// in Gigl's colours with stand-in bars, not Spotify's own artwork.
function WrappedToShows() {
  return (
    <div className="relative mt-4 h-[150px]" aria-hidden="true">
      {/* The Wrapped card */}
      <div className="absolute left-1 top-0 w-[172px] rounded-card border-1.5 border-accent/60 bg-accent/15 shadow-riso -rotate-3 overflow-hidden">
        <div className="halftone absolute inset-0 opacity-50" />
        <div className="relative px-3 pt-2.5 pb-3">
          <div className="flex items-center gap-1.5 text-accent-light">
            <SpotifyMark className="w-3 h-3" />
            <span className="font-mono text-[9px] font-bold uppercase tracking-label">Wrapped 2026</span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-3">
            {[
              { label: 'Top artists', widths: [88, 70, 80, 62, 74] },
              { label: 'Top songs',   widths: [76, 90, 64, 82, 58] },
            ].map(col => (
              <div key={col.label}>
                <p className="font-mono text-[7.5px] font-bold uppercase leading-none tracking-label text-ink">{col.label}</p>
                <div className="mt-1.5 space-y-[5px]">
                  {col.widths.map((w, i) => (
                    <div key={i} className="flex items-center gap-1">
                      <span className="w-2 font-mono text-[7px] font-bold leading-none text-accent-light">{i + 1}</span>
                      <span className="h-[3px] rounded-full bg-ink/60" style={{ width: `${w}%` }} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* The show it finds */}
      <div className="absolute right-1 top-[46px] w-[148px] rounded-card border-1.5 border-ink bg-cream shadow-riso-lg rotate-2 px-2.5 py-2.5">
        <p className="font-mono text-[8px] font-bold uppercase tracking-label text-accent-light">Live near you</p>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="relative w-9 h-9 flex-shrink-0 rounded-md border border-ink bg-paper">
            <div className="halftone absolute inset-0 rounded-md" />
            <span className="tape-edge absolute -bottom-1.5 -left-1.5 -rotate-6 bg-tape px-1 font-mono text-[7px] font-bold leading-tight text-paper">DEC 14</span>
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <span className="block h-[5px] w-[85%] rounded-full bg-ink/80" />
            <span className="block h-[3px] w-[65%] rounded-full bg-terra/70" />
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between">
          <span className="font-mono text-[7.5px] font-bold uppercase tracking-label text-ink-faint">#1 on your Wrapped</span>
          <span className="rounded-full border border-ink px-1.5 py-[1px] text-[7.5px] font-bold text-ink">Save</span>
        </div>
      </div>
    </div>
  )
}

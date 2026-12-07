'use client'

import { useRef, useState } from 'react'
import { Check, ImagePlus } from 'lucide-react'
import { Sheet } from '@/components/Sheet'
import { ErrorNote, btnPrimary, btnSecondary, fieldInput } from '@/components/ui'
import type { PreparedImage } from '@/lib/wrapped/image'
import { WrappedLoading } from './WrappedLoading'

// Adding your Wrapped. First choice is the link to Spotify's "Your Top Songs"
// playlist (lib/wrapped/playlist.ts): all 100 songs and every artist on
// them, where a screenshot shows five. A screenshot is the fallback, and the
// way in for Apple Music Replay: Spotify's Wrapped summary card (Top Artists
// and Top Songs side by side) is the best one, but a Spotify Top Artists or
// Top Songs card, or an Apple Music Replay Top Artists, Top Songs or Top
// Albums screen, reads too, even cropped or partial.

export function WrappedUpload({ image, another = false, reading, error, onPick, onRead, onLink, onClose }: {
  image:   PreparedImage | null
  // Adding to a list that's already made, rather than starting one.
  another?: boolean
  reading: boolean
  error:   string | null
  onPick:  (file: File) => void
  onRead:  () => void
  onLink:  (url: string) => void
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement | null>(null)
  const [link, setLink] = useState('')
  const hasLink = link.trim().length > 0

  // Reading the clipboard needs a tap (iOS shows its own Paste bubble), and
  // some browsers refuse it outright: then the field is there to paste into.
  async function paste() {
    try {
      const text = await navigator.clipboard.readText()
      if (text.trim()) setLink(text.trim())
    } catch { /* paste into the field by hand */ }
  }

  // Reading and matching take a while: dancing icons and changing lines.
  if (reading) {
    return (
      <Sheet title="Hang tight" onClose={onClose}>
        <WrappedLoading />
      </Sheet>
    )
  }

  return (
    <Sheet
      title={another ? 'Add more artists' : 'Add your Wrapped'}
      blurb={another
        ? 'Another playlist or screenshot. Its artists get added to your list.'
        : "Paste the link to your Top Songs playlist and we'll read every artist on it."}
      onClose={onClose}
    >
      <div className="space-y-4">
        <form
          className="space-y-2.5"
          onSubmit={e => { e.preventDefault(); if (hasLink) onLink(link.trim()) }}
        >
          <label htmlFor="wrapped-link" className="block font-mono text-[12px] font-bold uppercase text-ink-muted">Spotify playlist link</label>
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 rounded-card border-1.5 border-ink bg-cream px-3 py-2.5">
              <input
                id="wrapped-link"
                type="url"
                inputMode="url"
                autoComplete="off"
                value={link}
                onChange={e => setLink(e.target.value)}
                placeholder="open.spotify.com/playlist/…"
                className={fieldInput}
              />
            </div>
            <button type="button" onClick={paste} className={`${btnSecondary} flex-shrink-0 px-4 py-3 text-[11px]`}>Paste</button>
          </div>
          <ol className="list-decimal space-y-1 rounded-card bg-paper px-3 py-2.5 pl-7 text-[12px] leading-snug text-ink-muted">
            <li>In Spotify, open <span className="font-semibold text-ink">Your Top Songs 2026</span> (in Your Library, or at the end of Wrapped).</li>
            <li>Tap <span className="font-semibold text-ink">•••</span>, then <span className="font-semibold text-ink">Share</span>, then <span className="font-semibold text-ink">Copy link</span>.</li>
            <li>Come back here and tap <span className="font-semibold text-ink">Paste</span>.</li>
          </ol>
          <button type="submit" disabled={!hasLink} className={`${btnPrimary} w-full py-4 text-xs`}>
            Find my artists
          </button>
        </form>

        {error && <ErrorNote>{error}</ErrorNote>}

        <div className="flex items-center gap-2.5 text-[11px] text-ink-muted">
          <span className="h-px flex-1 bg-ink/15" />
          or add a screenshot
          <span className="h-px flex-1 bg-ink/15" />
        </div>

        <input
          ref={input}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0]
            if (file) onPick(file)
            e.target.value = ''
          }}
        />

        {image ? (
          <div>
            <div className="relative h-72 rounded-card border-1.5 border-ink shadow-riso overflow-hidden bg-paper">
              <img src={image.preview} alt="Your Wrapped screenshot" className="w-full h-full object-cover object-top" />
              <span className="absolute top-2 right-2 w-7 h-7 rounded-full bg-accent text-cream border-1.5 border-ink flex items-center justify-center">
                <Check className="w-4 h-4" strokeWidth={3} />
              </span>
            </div>
            <button type="button" onClick={() => input.current?.click()} className="w-full mt-2 text-[12px] text-ink-muted underline underline-offset-[3px]">
              Use a different screenshot
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="w-full h-28 rounded-card border-1.5 border-dashed border-ink/30 flex flex-col items-center justify-center gap-1.5 px-6 text-center text-[13px] font-semibold"
          >
            <ImagePlus className="w-6 h-6 text-accent" strokeWidth={1.75} />
            Add a screenshot
            <span className="text-[11px] font-normal text-ink-muted">Apple Music Replay, or your Wrapped summary card</span>
          </button>
        )}

        {image && (
          <button type="button" onClick={onRead} className={`${btnPrimary} w-full py-4 text-xs`}>
            Find my shows
          </button>
        )}
      </div>
    </Sheet>
  )
}

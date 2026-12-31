'use client'

import { useRef, useState } from 'react'
import { ImagePlus, Plus, X } from 'lucide-react'
import { Sheet } from '@/components/Sheet'
import { Chip, ErrorNote, Label, btnPrimary, btnSecondary, fieldInput, inputBox } from '@/components/ui'
import type { PreparedImage } from '@/lib/wrapped/image'
import { AiPermission, aiReadingAllowed, rememberAiReading } from './AiPermission'
import { WrappedLoading } from './WrappedLoading'

// The first step of the Wrapped flow (components/wrapped/WrappedFlow.tsx),
// and what "Screenshot" on the results opens: up to MAX_SCREENSHOTS
// screenshots at once, read in one go by /api/wrapped/read. Spotify's summary
// card (Top Artists and Top Songs side by side) reads best, but its Top
// Artists and Top Songs cards, the Top Songs playlist in the app, and Apple
// Music Replay's Top Artists, Top Songs and Top Albums screens all read, even
// cropped or partial. Someone with no screenshot to hand can type names.

export const MAX_SCREENSHOTS = 4

// Shown faded behind the add buttons until a screenshot is picked: what to
// add. Small copies of real Wrapped 2026 screens, in public/wrapped-examples/:
// 360px wide with a 0.6px Gaussian blur baked in, just enough to make out
// the names.
const EXAMPLES = [
  { src: '/wrapped-examples/summary.jpg',     label: 'Summary' },
  { src: '/wrapped-examples/top-artists.jpg', label: 'Top artists' },
  { src: '/wrapped-examples/top-songs.jpg',   label: 'Top songs' },
  { src: '/wrapped-examples/playlist.jpg',    label: 'Playlist' },
]

export function WrappedUpload({
  images, another = false, signedIn, reading, readingLabel, found, error,
  typed, onPick, onRemove, onType, onUntype, onRead, onClose,
}: {
  images:   PreparedImage[]
  // Adding to a list that's already made, rather than starting one.
  another?: boolean
  signedIn: boolean
  reading:  boolean
  // What the loading screen says is happening, and how many artists the
  // reading found once it has.
  readingLabel: string
  found:    number | null
  error:    string | null
  // Names typed in instead of (or as well as) screenshots.
  typed:    string[]
  onPick:   (files: File[]) => void
  onRemove: (index: number) => void
  onType:   (name: string) => void
  onUntype: (name: string) => void
  onRead:   () => void
  onClose:  () => void
}) {
  const input = useRef<HTMLInputElement | null>(null)
  const [draft, setDraft] = useState('')
  // Asking whether the screenshots may go to be read (AiPermission).
  const [asking, setAsking] = useState(false)
  const choose = () => input.current?.click()
  const room = MAX_SCREENSHOTS - images.length
  const ready = images.length > 0 || typed.length > 0

  // Reading and matching take a while: dancing icons and changing lines.
  if (reading) {
    return (
      <Sheet title="Hang tight" onClose={onClose}>
        <WrappedLoading label={readingLabel} found={found} />
      </Sheet>
    )
  }

  if (asking) {
    return (
      <AiPermission
        onAllow={() => { rememberAiReading(); setAsking(false); onRead() }}
        onDecline={() => setAsking(false)}
      />
    )
  }

  function start() {
    if (images.length > 0 && !aiReadingAllowed()) setAsking(true)
    else onRead()
  }

  return (
    <Sheet
      title={another ? 'Add another screenshot' : 'Your top artists, live'}
      blurb={another
        ? 'Got another one? Its artists get added to your list.'
        : "Add your Spotify Wrapped or Apple Music Replay screenshots, up to four. We'll find who's playing near you, and the shows you might have been to."}
      onClose={onClose}
    >
      <div className="space-y-4">
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={e => {
            const files = Array.from(e.target.files ?? [])
            if (files.length > 0) onPick(files)
            e.target.value = ''
          }}
        />

        <div className="space-y-2">
          {images.length === 0 ? (
            <>
              <Label>Add screenshots like these</Label>
              <div className="grid grid-cols-4 gap-2">
                {EXAMPLES.map(example => (
                  <button key={example.label} type="button" onClick={choose} aria-label={`Add a ${example.label.toLowerCase()} screenshot`}>
                    <span className="relative block h-[140px] rounded-[10px] border-1.5 border-dashed border-accent bg-cream overflow-hidden">
                      {/* The slight blur is in the files themselves, not a CSS
                          filter: iPhone browsers draw a filtered element at low
                          resolution, which turned the names to mush there. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={example.src} alt="" className="w-full h-full object-cover object-top opacity-[0.85]" />
                      <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[34px] h-[34px] rounded-full border-1.5 border-ink bg-accent text-cream flex items-center justify-center">
                        <Plus className="w-4 h-4" strokeWidth={3} />
                      </span>
                    </span>
                    <span className="mt-1.5 block text-center text-[11px] font-semibold leading-tight">{example.label}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {images.map((image, i) => (
                <div key={image.preview} className="relative h-[140px] rounded-[10px] border-1.5 border-ink shadow-riso overflow-hidden bg-paper">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.preview} alt={`Screenshot ${i + 1}`} className="w-full h-full object-cover object-top" />
                  <button
                    type="button"
                    onClick={() => onRemove(i)}
                    aria-label={`Remove screenshot ${i + 1}`}
                    className="absolute top-1 right-1 w-[26px] h-[26px] rounded-full bg-black/70 text-white flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                  </button>
                </div>
              ))}
              {room > 0 && (
                <button
                  type="button"
                  onClick={choose}
                  className="h-[140px] rounded-[10px] border-1.5 border-dashed border-accent bg-accent/5 flex flex-col items-center justify-center gap-1.5 px-1 text-[12px] font-semibold"
                >
                  <ImagePlus className="w-6 h-6 text-accent" strokeWidth={1.75} />
                  Add more
                </button>
              )}
            </div>
          )}
          <p className="text-[12px] leading-snug text-ink-muted">
            {images.length === 0 && 'Tap any one to pick from your photos. '}
            The summary card with top artists and top songs reads best.
          </p>
        </div>

        {!another && (
          <div className="space-y-2">
            <Label>No screenshot? Type them</Label>
            <form
              onSubmit={e => {
                e.preventDefault()
                const name = draft.trim()
                if (!name) return
                onType(name)
                setDraft('')
              }}
              className="flex gap-2"
            >
              <label className={`${inputBox} flex-1 min-w-0 flex items-center px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent/40`}>
                <input
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  placeholder="Type an artist"
                  aria-label="Type an artist"
                  enterKeyHint="done"
                  className={fieldInput}
                />
              </label>
              <button type="submit" disabled={!draft.trim()} className={`${btnSecondary} flex-shrink-0 gap-1 px-4 text-[11px]`}>
                <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                Add
              </button>
            </form>
            {typed.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {typed.map(name => (
                  <button key={name} type="button" onClick={() => onUntype(name)} aria-label={`Remove ${name}`}>
                    <Chip active>{name}<X className="w-3 h-3" strokeWidth={3} /></Chip>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {error && <ErrorNote>{error}</ErrorNote>}

        <div>
          <button type="button" onClick={ready ? start : choose} className={`${btnPrimary} w-full py-4 text-xs`}>
            {!ready ? 'Choose screenshots' : another ? 'Add to my list' : 'Find my shows'}
          </button>
          {!another && (
            <>
              <button type="button" onClick={onClose} className="w-full mt-1 py-2.5 text-[13px] font-semibold text-ink-muted">
                No thanks
              </button>
              {!signedIn && <p className="text-center text-[11px] text-ink-faint">No account needed to start</p>}
            </>
          )}
        </div>
      </div>
    </Sheet>
  )
}

'use client'

import { useState } from 'react'
import { Check, Download, Link2, Share2, Loader2 } from 'lucide-react'
import { btnPrimary, btnQuiet, btnSecondary } from '@/components/ui'
import { Logo } from '@/components/Logo'
import { SHARE_LINK, shareCardUrl, type ShareCardData } from '@/lib/wrapped/shareCard'
import { FlowScreen } from './WrappedScreens'

// The last screen of the Wrapped flow, after Done: the card to post to an
// Instagram story, drawn by /api/wrapped/card from what they kept. One card
// (the shows they were at, rated, and their other top artists), so every
// story looks the same and carries the logo, and three ways to use it: the phone's share sheet with the picture (which lists Instagram
// where it's installed), save the picture, or copy the link.
//
// Instagram only lets someone tap a link sticker they add themselves, so the
// card prints the address and the link is copied alongside to paste onto it.

const CAPTION = 'My Wrapped, live. Find yours at gigl.space'

export function WrappedShare({ data, signedIn, onFinish }: {
  data:      ShareCardData
  signedIn:  boolean
  // Closes the flow; a guest goes on to make an account.
  onFinish:  () => void
}) {
  const [loaded, setLoaded]   = useState(false)
  const [failed, setFailed]   = useState(false)
  const [busy, setBusy]       = useState(false)
  const [note, setNote]       = useState<string | null>(null)
  const [copied, setCopied]   = useState(false)

  const url = shareCardUrl(data)

  async function copyLink(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(SHARE_LINK)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
      return true
    } catch {
      return false
    }
  }

  async function picture(): Promise<File | null> {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return new File([blob], 'gigl-wrapped.png', { type: blob.type || 'image/png' })
  }

  function download(file: File) {
    const href = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = href
    link.download = file.name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(href), 10_000)
  }

  async function share() {
    if (busy) return
    setBusy(true)
    setNote(null)
    try {
      const file = await picture()
      if (!file) { setNote("Couldn't make the picture. Try again."); return }
      if (navigator.canShare?.({ files: [file] })) {
        // The link rides along on the clipboard for the story's link sticker.
        void copyLink()
        await navigator.share({ files: [file], text: CAPTION })
        return
      }
      // No share sheet with files (a desktop browser): save it instead.
      download(file)
      await copyLink()
      setNote('Saved. Add it to your story, and paste the link we copied onto a link sticker.')
    } catch (err) {
      // Closing the share sheet is an AbortError, not a failure.
      if (!(err instanceof DOMException && err.name === 'AbortError')) setNote("Couldn't open sharing. Try Save image.")
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (busy) return
    setBusy(true)
    setNote(null)
    try {
      const file = await picture()
      if (!file) { setNote("Couldn't make the picture. Try again."); return }
      // A web page can't write to the camera roll itself. On a phone the share
      // sheet is the way in: its "Save Image" action puts the picture in Photos
      // (a plain download lands in Files). No text, so the sheet offers the image.
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] })
        return
      }
      download(file)
      setNote('Saved to your downloads.')
    } catch (err) {
      // Closing the share sheet is an AbortError, not a failure.
      if (!(err instanceof DOMException && err.name === 'AbortError')) setNote("Couldn't save the picture. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <FlowScreen
      title={<Logo />}
      onClose={onFinish}
      footer={
        <div className="space-y-2">
          <button type="button" onClick={share} disabled={busy || failed} className={`${btnPrimary} w-full py-4 text-xs ${busy ? 'opacity-70' : ''}`}>
            {busy
              ? <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.25} />
              : <Share2 className="w-4 h-4" strokeWidth={2.25} />}
            Share to Instagram Stories
          </button>
          <button type="button" onClick={onFinish} className={`${btnQuiet} w-full py-3 text-xs`}>
            {signedIn ? 'Skip for now' : 'Skip, and keep my shows'}
          </button>
        </div>
      }
    >
      <div className="space-y-1">
        <h2 className="font-display text-[26px] font-bold leading-tight tracking-tight">
          Share your Wrapped, live<span className="text-accent">.</span>
        </h2>
        <p className="text-[13px] leading-snug text-ink-muted">
          Post it to your story. Everyone who taps the link gets to find theirs.
        </p>
      </div>

      <div className="mx-auto w-[210px] aspect-[9/16] rounded-card border-1.5 border-ink/20 bg-cream shadow-riso overflow-hidden relative">
        {!loaded && !failed && (
          <div className="absolute inset-0 flex items-center justify-center text-ink-faint">
            <Loader2 className="w-5 h-5 animate-spin" strokeWidth={2} />
          </div>
        )}
        {failed ? (
          <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-[12px] text-ink-muted">
            Couldn&apos;t draw the card. Try again in a moment.
          </p>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={url}
            src={url}
            alt="Your Wrapped card, ready to post"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`block w-full h-full object-cover transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`}
          />
        )}
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy || failed} className={`${btnSecondary} flex-1 py-3 text-xs`}>
          <Download className="w-4 h-4" strokeWidth={2.25} /> Save image
        </button>
        <button type="button" onClick={() => void copyLink()} className={`${btnSecondary} flex-1 py-3 text-xs`}>
          {copied ? <Check className="w-4 h-4" strokeWidth={2.5} /> : <Link2 className="w-4 h-4" strokeWidth={2.25} />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>

      {note && <p role="status" className="text-center text-[12px] leading-snug text-ink-muted">{note}</p>}
      <p className="text-center text-[11px] leading-snug text-ink-faint">
        The card shows artists, shows, dates and your ratings. Never your location or phone number.
      </p>
    </FlowScreen>
  )
}

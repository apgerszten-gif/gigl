'use client'

import { useState } from 'react'
import { Logo } from '@/components/Logo'
import { BackHeader, EmptyState } from '@/components/ui'

// What a screen, sheet or section shows when its read failed. An empty state
// says "there's nothing here", which after a failed read reads as lost data,
// so every read that can fail ends in one of three things: the list, its
// empty state, or this. `what` finishes "Couldn't load ... right now.";
// `note` is a second line, for "Nothing's been lost." on You.
//
// Leave `onRetry` out on a page the server drew: Try again reloads it. One
// that returns a promise keeps the button busy until it settles.
export function LoadFailed({ what, note, onRetry }: { what: string; note?: string; onRetry?: () => unknown }) {
  const { busy, retry } = useRetry(onRetry)
  return (
    <EmptyState>
      <div role="alert">
        <p>Couldn&apos;t load {what} right now.</p>
        {note && <p>{note}</p>}
      </div>
      <button
        type="button"
        onClick={retry}
        disabled={busy}
        className="block mx-auto mt-2.5 text-xs font-bold uppercase tracking-label text-accent disabled:opacity-60"
      >
        {busy ? 'Trying…' : 'Try again'}
      </button>
    </EmptyState>
  )
}

// The same in one line, for a small spot: comments, a picker, a button's place.
export function LoadFailedLine({ what, onRetry, className = '' }: { what: string; onRetry?: () => unknown; className?: string }) {
  const { busy, retry } = useRetry(onRetry)
  return (
    <p role="alert" className={`text-[13px] leading-snug text-ink-muted ${className}`}>
      Couldn&apos;t load {what}.{' '}
      <button type="button" onClick={retry} disabled={busy} className="font-semibold text-accent underline underline-offset-[3px] disabled:opacity-60">
        {busy ? 'Trying…' : 'Try again'}
      </button>
    </p>
  )
}

function useRetry(onRetry?: () => unknown) {
  const [busy, setBusy] = useState(false)
  async function retry() {
    setBusy(true)
    if (!onRetry) { window.location.reload(); return }
    try { await onRetry() } finally { setBusy(false) }
  }
  return { busy, retry }
}

// The same for a whole page the server couldn't read, which used to be a 404:
// only a read that worked can say there's nothing at an address.
export function LoadFailedPage({ what }: { what: string }) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <BackHeader title={<Logo href="/feed" />} href="/feed" />
      <div className="px-5 pt-5"><LoadFailed what={what} /></div>
    </div>
  )
}

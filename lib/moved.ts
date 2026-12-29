'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/components/AuthProvider'

// Gigl is moving from gigl.space to gigl.show. Sign-ins are kept per address,
// so everyone arrives on the new one signed out. The forward from the old
// address adds `?moved=1`, and the Feed then says so, in place of its usual
// welcome card and ahead of the first-run tour, which would otherwise greet a
// returning member as if they were new.
//
//   open   arrived from the old address, not signed in yet
//   seen   closed it, or signed in. Never shown again on this phone.
//
// Nothing sends anyone here with the marker until that forward is switched on.
// To look at the note before then, open any page with `?moved=1`.

const KEY = 'gigl.moved.v1'
const EVENT = 'gigl:moved'

type MovedState = 'open' | 'seen'

// Kept for this page as well, for private mode, where storage can throw.
let current: MovedState | null = null

function read(): MovedState | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw === 'open' || raw === 'seen') return raw
  } catch { /* fall through */ }
  return current
}

function write(next: MovedState) {
  current = next
  try { localStorage.setItem(KEY, next) } catch { /* this page only */ }
  window.dispatchEvent(new Event(EVENT))
}

// Takes the marker off the address, so a copied link doesn't carry it, and
// remembers it. Safe to call from more than one place: whichever runs first
// does the work.
function takeMarker() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('moved')) return
  url.searchParams.delete('moved')
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  if (read() === null) write('open')
}

// Whether this phone was ever sent on from the old address, signed in since or
// not. Most of those people are members, so sign-in takes them to the Feed
// rather than to the picker a new account gets (lib/afterSignIn.ts).
export function cameFromOldAddress(): boolean {
  return read() !== null
}

// `pending` until storage has been read and it's known whether they're signed in.
export function useMoved() {
  const { user, loading } = useAuth()
  const [state, setState] = useState<MovedState | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    takeMarker()
    const sync = () => setState(read())
    sync()
    setReady(true)
    window.addEventListener(EVENT, sync)
    return () => window.removeEventListener(EVENT, sync)
  }, [])

  // Signing in is what the note asks for, so it's done with.
  useEffect(() => {
    if (user && state === 'open') write('seen')
  }, [user, state])

  return {
    pending: !ready || loading,
    open: ready && !loading && !user && state === 'open',
    close: () => write('seen'),
  }
}

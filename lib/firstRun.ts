'use client'

import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/components/AuthProvider'
import { useMoved } from '@/lib/moved'

// The first-run tour: a friend (Alex or Cole) walks a new visitor through
// logging a first show. Feed, then the Log button, then the search box, then
// (after a deliberate silence while they search) the log screen, then posting.
//
// It lives in localStorage, not the profile, because it starts before there
// is an account: the whole point is that someone from a text link can scroll
// the Feed and write a log first, and only sign up when they post.
//
//   on      running. Each screen decides for itself which step it's on.
//   posted  their first log is in; the Feed says "that's you" and it ends.
//   done    finished, skipped, or never offered. Never started again.
//
// Only the Feed starts it by itself, and only for someone who is signed out
// and has never seen it. A signed-in account that arrives with nothing stored
// is marked done, so a returning person who signs out isn't shown it later.
//
// To try it as a new visitor without clearing storage, open any page with
// `?tour=1` (and `&guide=cole` for the other friend). That restarts it, even
// when signed in. `?tour=0` turns it off. The params are removed from the
// address once they've been read, so a refresh doesn't restart it.

const KEY = 'gigl.firstRun.v1'
const EVENT = 'gigl:first-run'

export type TourState = 'on' | 'posted' | 'done'
export type Guide = 'alex' | 'cole'

type Stored = { state: TourState; guide: Guide; forced?: boolean }

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Stored
    if (parsed?.state !== 'on' && parsed?.state !== 'posted' && parsed?.state !== 'done') return null
    return { state: parsed.state, guide: parsed.guide === 'cole' ? 'cole' : 'alex', forced: !!parsed.forced }
  } catch {
    return null
  }
}

function write(next: Stored) {
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode: runs for this page only */ }
  window.dispatchEvent(new Event(EVENT))
}

export function useFirstRun({ start = false }: { start?: boolean } = {}) {
  const { user, loading } = useAuth()
  const moved = useMoved()
  const [stored, setStored] = useState<Stored | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const url = new URL(window.location.href)
    const t = url.searchParams.get('tour')
    const g = url.searchParams.get('guide')
    const current = read()
    const guide: Guide = g === 'cole' ? 'cole' : g === 'alex' ? 'alex' : current?.guide ?? 'alex'
    if (t === '1') write({ state: 'on', guide, forced: true })
    else if (t === '0') write({ state: 'done', guide })
    else if (g && current) write({ ...current, guide })
    if (t !== null || g !== null) {
      url.searchParams.delete('tour')
      url.searchParams.delete('guide')
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    }

    const sync = () => setStored(read())
    sync()
    setReady(true)
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  // The Feed offers it once, to someone signed out who has never seen it. Someone
  // sent on from the old address may be a member, so the note about the move
  // (lib/moved.ts) goes first, and the tour waits until it has been closed.
  const held = start && (moved.pending || moved.open)
  const [offered, setOffered] = useState(false)
  useEffect(() => {
    if (!start || !ready || loading || stored || held) return
    write({ state: user ? 'done' : 'on', guide: 'alex' })
    setOffered(true)
  }, [start, ready, loading, stored, held, user])

  const state = stored?.state ?? null
  const guide: Guide = stored?.guide ?? 'alex'
  // Signed in part way through some other way than by posting that first log
  // (/auth, or a sheet over another page), so there's nothing left to walk
  // them through. Only the Feed ends it: on the log screen the sign-up sheet
  // signs them in just before the log goes up, and the last step is still to
  // come.
  const cutShort = start && !loading && !!user && state === 'on' && !stored?.forced
  useEffect(() => {
    if (cutShort) write({ state: 'done', guide })
  }, [cutShort, guide])
  // Signed-in people only see it when it was asked for with ?tour=1.
  const active = ready && !loading && state === 'on' && (!user || !!stored?.forced)
  const posted = ready && !loading && state === 'posted'
  // Running or about to end. With `pending` (not known yet) this is what holds
  // back the location prompt and the Wrapped popup, so the guide is the only
  // welcome. The Feed holds both back for the whole visit once this has been
  // true, so it waits for `loading`: `pending` covers that moment.
  const engaged = ready && !loading && !cutShort && (state === 'on' || state === 'posted')
  // It also covers the moment before the effect above starts the tour, or the
  // location prompt could slip in ahead of it. `offered` ends that where storage
  // is blocked and `stored` never fills in.
  const starting = start && !user && !stored && !offered
  const pending = !ready || loading || held || starting

  const finish = useCallback(() => write({ state: 'done', guide: read()?.guide ?? 'alex' }), [])
  const markPosted = useCallback(() => {
    const cur = read()
    if (cur?.state === 'on') write({ ...cur, state: 'posted' })
  }, [])

  return { ready, active, posted, engaged, pending, guide, finish, markPosted }
}

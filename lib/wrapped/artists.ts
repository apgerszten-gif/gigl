'use client'

import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import type { WrappedCard } from './types'

// The artists someone matched from their Wrapped, kept so the "Your Wrapped"
// card on You (components/wrapped/WrappedCard.tsx) can count how many they've
// seen live and reopen their lists without a new screenshot.
//
// Kept on the phone and, for a member, in auth user metadata
// (`wrapped_artists`), like the Wrapped "finished" marker
// (lib/wrapped/settings.ts), so it needs no SQL and follows them across
// phones. A list made without an account is copied onto the account the
// first time it's read while signed in.

export interface WrappedArtistEntry {
  name: string
  from: WrappedCard
}

export interface SavedWrapped {
  // The Wrapped year, as "2026".
  season:  string
  artists: WrappedArtistEntry[]
}

const LOCAL_KEY = 'gigl_wrapped_artists'
const META_KEY  = 'wrapped_artists'

function parse(value: unknown): SavedWrapped | null {
  const v = value as Partial<SavedWrapped> | null
  if (!v || typeof v.season !== 'string' || !Array.isArray(v.artists)) return null
  const artists = v.artists
    .filter((a): a is WrappedArtistEntry => !!a && typeof a.name === 'string' && a.name.trim() !== '')
    .map(a => ({ name: a.name, from: (a.from === 'songs' || a.from === 'typed') ? a.from : 'artists' as WrappedCard }))
  return artists.length > 0 ? { season: v.season, artists } : null
}

function readLocal(): SavedWrapped | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY)
    return raw ? parse(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function writeAccount(saved: SavedWrapped): void {
  void createClient().auth.updateUser({ data: { [META_KEY]: saved } }).catch(() => {})
}

// Saved whenever the lists are shown: the artists they kept ticked, in the
// order of their Wrapped.
export function saveWrappedArtists(saved: SavedWrapped, user: User | null): void {
  if (saved.artists.length === 0) return
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(saved))
  } catch {
    // not kept on the phone; the account still is, for a member
  }
  if (user) writeAccount(saved)
}

// For someone who went through the flow before it remembered artists, signing
// up afterwards: the artists behind what they kept on the phone (follows,
// saves, logs; lib/wrapped/stash.ts) become their list, unless there's one
// already. Called by the stash's flush, which runs with the new session.
export function rememberFromStash(names: string[], season: string): void {
  const unique = Array.from(new Map(names.map(n => [n.trim().toLowerCase(), n.trim()])).values()).filter(Boolean)
  if (unique.length === 0 || readLocal()) return
  const saved: SavedWrapped = { season, artists: unique.map(name => ({ name, from: 'artists' })) }
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(saved))
  } catch {
    // the account still gets it
  }
  writeAccount(saved)
}

// The account's list first, then this phone's (copied up to the account if
// the account has none). The newer season wins when both exist.
export function readWrappedArtists(user: User | null): SavedWrapped | null {
  const onAccount = user ? parse(user.user_metadata?.[META_KEY]) : null
  const onPhone   = readLocal()
  if (onAccount && (!onPhone || onAccount.season >= onPhone.season)) return onAccount
  if (onPhone && user) writeAccount(onPhone)
  return onPhone
}

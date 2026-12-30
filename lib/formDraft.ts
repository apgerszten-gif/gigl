'use client'

// What someone has typed on the log screen and not saved yet, so a reload, the
// close button or a swipe back doesn't throw it away. One per account (or
// signed out) and show, kept for a week. Photos aren't kept: a File doesn't fit
// in localStorage.

const KEY = 'gigl_log_form_drafts'
const KEEP_MS = 7 * 24 * 60 * 60 * 1000

export interface FormValues { performance: number; venue: number; review: string }

export interface FormDraft {
  changed: Partial<FormValues>
  // What the form showed before those changes, and whether that included the
  // stored log (false if it couldn't be loaded).
  from: FormValues
  seen: boolean
  savedAt: number
}

const FIELDS = ['performance', 'venue', 'review'] as const

const draftKey = (userId: string | undefined, artistId: string) => `${userId ?? 'guest'}:${artistId}`

function readAll(): Record<string, FormDraft> {
  try {
    const all: Record<string, FormDraft> = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return Object.fromEntries(Object.entries(all).filter(([, d]) => Date.now() - d.savedAt < KEEP_MS))
  } catch {
    return {}
  }
}

function writeAll(all: Record<string, FormDraft>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Storage full or blocked: it's still on screen.
  }
}

// Keeps the fields that differ from `from`; drops the draft once none do.
export function keepFormDraft(userId: string | undefined, artistId: string, from: FormValues, now: FormValues, seen: boolean): void {
  const changed: Partial<FormValues> = Object.fromEntries(FIELDS.filter(f => now[f] !== from[f]).map(f => [f, now[f]]))
  const all = readAll()
  const key = draftKey(userId, artistId)
  // Signed in, anything typed while signed out is this account's from here on,
  // so it can't come back after being taken out.
  if (userId) delete all[draftKey(undefined, artistId)]
  if (Object.keys(changed).length === 0) delete all[key]
  else all[key] = { changed, from, seen, savedAt: Date.now() }
  writeAll(all)
}

// The fields to put back on a form that now shows `loaded`. A field that has
// been saved somewhere else since it was typed is left as saved.
export function draftToRestore(userId: string | undefined, artistId: string, loaded: FormValues, seen: boolean): Partial<FormValues> {
  const all = readAll()
  const draft = all[draftKey(userId, artistId)] ?? all[draftKey(undefined, artistId)]
  if (!draft) return {}
  return Object.fromEntries(
    FIELDS.filter(f => {
      const value = draft.changed[f]
      if (value === undefined || value === loaded[f]) return false
      return !(seen && draft.seen && draft.from[f] !== loaded[f])
    }).map(f => [f, draft.changed[f]]),
  )
}

export function clearFormDraft(userId: string | undefined, artistId: string): void {
  const all = readAll()
  delete all[draftKey(userId, artistId)]
  delete all[draftKey(undefined, artistId)]
  writeAll(all)
}

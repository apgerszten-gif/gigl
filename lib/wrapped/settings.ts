'use client'

import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { POPUP_OFF, parseWrappedPopup, type WrappedPopupSetting } from './popup'

export { popupIsLive } from './popup'

// Whether the Feed should open the Wrapped popup: the switch in /admin
// (lib/wrapped/popup.ts), and whether this person has finished it this season
// or already seen it this visit. New visitors and members alike.

// Anything unreadable reads as off.
export async function fetchWrappedPopup(): Promise<WrappedPopupSetting> {
  try {
    const { data, error } = await createClient()
      .from('app_settings')
      .select('value')
      .eq('key', 'wrapped_popup')
      .maybeSingle()
    return error ? POPUP_OFF : parseWrappedPopup(data?.value)
  } catch {
    return POPUP_OFF
  }
}

// It keeps coming back until the person finishes the flow (Done on "Were you
// there?"): once per visit (a browser session) and again after each sign-in,
// whether they dismissed it or left partway. Finishing is remembered for the
// season on this phone and, for a member, on their account (auth user
// metadata, `wrapped_done`), so a member who finished on one phone isn't
// asked again on another. A finish without an account is copied onto the
// account the next time the Feed checks while signed in.
const DONE_KEY  = 'gigl_wrapped_done'
const SHOWN_KEY = 'gigl_wrapped_shown'
const META_KEY  = 'wrapped_done'

// The Wrapped year a setting belongs to, as "2026".
export function seasonOf(setting: WrappedPopupSetting): string {
  return String((setting.since ? new Date(setting.since) : new Date()).getFullYear())
}

function doneOnPhone(season: string): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === season
  } catch {
    return false
  }
}

// Finished this season, on this phone or on the account.
export function popupDone(setting: WrappedPopupSetting, user: User | null): boolean {
  const season = seasonOf(setting)
  if (user?.user_metadata?.[META_KEY] === season) return true
  if (!doneOnPhone(season)) return false
  // Finished before signing in: put it on the account too.
  if (user) void createClient().auth.updateUser({ data: { [META_KEY]: season } }).catch(() => {})
  return true
}

export function markPopupDone(setting: WrappedPopupSetting, user: User | null): void {
  const season = seasonOf(setting)
  try {
    localStorage.setItem(DONE_KEY, season)
  } catch {
    // not remembered on the phone; the account still is, for a member
  }
  if (user) void createClient().auth.updateUser({ data: { [META_KEY]: season } }).catch(() => {})
}

// Shown already in this visit, for this person (or this guest): a fresh
// sign-in is a new key, so it shows again after logging in.
function shownKey(setting: WrappedPopupSetting, user: User | null): string {
  return `${SHOWN_KEY}:${seasonOf(setting)}:${user?.id ?? 'guest'}`
}

export function shownThisVisit(setting: WrappedPopupSetting, user: User | null): boolean {
  try {
    return sessionStorage.getItem(shownKey(setting, user)) === '1'
  } catch {
    // Storage blocked: better to skip it than open it on every Feed load.
    return true
  }
}

export function markShownThisVisit(setting: WrappedPopupSetting, user: User | null): void {
  try {
    sessionStorage.setItem(shownKey(setting, user), '1')
  } catch {
    // not remembered; shownThisVisit already reads blocked storage as shown
  }
}

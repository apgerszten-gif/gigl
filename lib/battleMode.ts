'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

// Battle Mode's switch on the admin page (app/admin): the `battle_mode` row
// in app_settings, true or false. It's off for now, so nothing about Battle
// Mode shows anywhere: no invitation card on Feed or Rankings, no win-loss
// badges on Rankings or You, and /battle sends people back to the Feed.
// Switching it back on brings all of it back with no deploy. Nothing is
// deleted while it's off: battle_records and profiles.battle_mode_unlocked
// keep their values.

// Remembered for the page load, so a screen mounting later knows straight
// away. Off until read, and anything unreadable reads as off.
let lastKnown = false

async function fetchBattleMode(): Promise<boolean> {
  try {
    const { data, error } = await createClient()
      .from('app_settings')
      .select('value')
      .eq('key', 'battle_mode')
      .maybeSingle()
    lastKnown = !error && data?.value === true
  } catch {
    // keep lastKnown
  }
  return lastKnown
}

if (typeof window !== 'undefined') void fetchBattleMode()

// Whether Battle Mode is on, and whether that's been read yet (for /battle,
// which shouldn't redirect before it knows).
export function useBattleMode(): { on: boolean; known: boolean } {
  const [state, setState] = useState({ on: lastKnown, known: false })
  useEffect(() => {
    let live = true
    fetchBattleMode().then(on => { if (live) setState({ on, known: true }) })
    return () => { live = false }
  }, [])
  return state
}

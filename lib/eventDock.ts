import { useSyncExternalStore } from 'react'

// Whether the page in front wants the "See your Gigl feed" bar where the
// five-tab dock normally sits (components/EventFeedBar.tsx). The root layout
// draws the dock (components/AppDock.tsx), so a page can't swap it from the
// inside; it says so here, and takes it back when it goes.
let on = false
const listeners = new Set<() => void>()

export function setEventDock(next: boolean) {
  if (next === on) return
  on = next
  listeners.forEach(listener => listener())
}

export function useEventDock(): boolean {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    () => on,
    () => false,
  )
}

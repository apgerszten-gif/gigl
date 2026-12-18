import { useSyncExternalStore } from 'react'

// What the bottom of the page in front wants on an event night. The root layout
// draws the dock (components/AppDock.tsx), so a page can't swap it from the
// inside; it says so here, and takes it back when it goes.
//   'off'   - not an event page: the five-tab dock, as everywhere.
//   'open'  - an event page nobody has rated on yet: nothing, so the stars are
//             the page.
//   'rated' - an act has been rated: the "See your Gigl feed" bar instead
//             (components/EventFeedBar.tsx).
export type EventDock = 'off' | 'open' | 'rated'

let mode: EventDock = 'off'
const listeners = new Set<() => void>()

export function setEventDock(next: EventDock) {
  if (next === mode) return
  mode = next
  listeners.forEach(listener => listener())
}

export function useEventDock(): EventDock {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    () => mode,
    () => 'off',
  )
}

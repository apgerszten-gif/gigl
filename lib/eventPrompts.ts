import { nameKey } from './nameKey'

// A night with its own question at the top of the venue's page, for the people
// who scanned a code there. Written by hand, one per venue; it shows that day
// and the next (Pacific, as app/venues/page.tsx counts it).
// `logo` is the presenter's, drawn in the same neon as Gigl's, for the header.
// `last` names the acts that close the list, in that order, wherever the catalogue
// has them; the rest keep the order the page was given.
export interface EventPrompt { date: string; event: string; logo: { src: string; alt: string }; last?: string[] }

const PROMPTS: Record<string, EventPrompt> = {
  'lodge room|highland park': { date: '2026-12-17', event: 'goodnoise holiday party', logo: { src: '/goodnoise-neon.png', alt: 'goodnoise.' }, last: ['Mat Ferraro'] },
}

// The page that sent someone to rate an act (app/log-show) leaves the act's
// name here when it saves, for the page they come back to to say it went up.
// Read once: it's gone after the first look.
const POSTED_KEY = 'gigl_event_posted'

export function markEventPosted(act: string): void {
  try { sessionStorage.setItem(POSTED_KEY, act) } catch { /* storage blocked: no note */ }
}

export function takeEventPosted(): string | null {
  try {
    const act = sessionStorage.getItem(POSTED_KEY)
    if (act) sessionStorage.removeItem(POSTED_KEY)
    return act
  } catch {
    return null
  }
}

export function eventPrompt(name: string, city: string, today: string | undefined): EventPrompt | null {
  const prompt = PROMPTS[`${nameKey(name)}|${nameKey(city)}`]
  if (!prompt || !today) return null
  const nextDay = new Date(Date.parse(`${prompt.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
  return today === prompt.date || today === nextDay ? prompt : null
}

// The night's acts as the page lists them: the prompt's `last` acts moved to the end.
export function inLineupOrder<T extends { artist: string }>(shows: T[], prompt: EventPrompt): T[] {
  const lastKeys = (prompt.last ?? []).map(nameKey)
  const place = (show: T) => {
    const i = lastKeys.indexOf(nameKey(show.artist))
    return i < 0 ? -1 : i
  }
  return [...shows.filter(s => place(s) < 0), ...shows.filter(s => place(s) >= 0).sort((a, b) => place(a) - place(b))]
}

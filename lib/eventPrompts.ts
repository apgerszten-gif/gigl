import { nameKey } from './nameKey'

// A night with its own question at the top of the venue's page, for the people
// who scanned a code there. Written by hand, one per venue; it shows that day
// and the next (Pacific, as app/venues/page.tsx counts it).
// `logo` is the presenter's, drawn in the same neon as Gigl's, for the header.
export interface EventPrompt { date: string; dateLabel: string; event: string; logo: { src: string; alt: string } }

const PROMPTS: Record<string, EventPrompt> = {
  'lodge room|highland park': { date: '2026-12-17', dateLabel: 'Dec 17th', event: 'goodnoise holiday party', logo: { src: '/goodnoise-neon.png', alt: 'goodnoise.' } },
}

export function eventPrompt(name: string, city: string, today: string | undefined): EventPrompt | null {
  const prompt = PROMPTS[`${nameKey(name)}|${nameKey(city)}`]
  if (!prompt || !today) return null
  const nextDay = new Date(Date.parse(`${prompt.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
  return today === prompt.date || today === nextDay ? prompt : null
}

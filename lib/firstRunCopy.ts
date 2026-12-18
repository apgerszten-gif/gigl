import type { Guide } from '@/lib/firstRun'

// What the friend says at each step, as one person talking ("cheeky", the
// default) or plainly ("straight"). Change TONE below to switch the app over.
//
// There is no step for typing in the search box or choosing a result: the
// guide goes quiet from the tap on the search box until the log screen opens.

export type TourStep =
  | 'feed' | 'nudge' | 'search'
  | 'perf' | 'venue' | 'notes' | 'extras' | 'save'
  | 'signup' | 'done' | 'after'

// Order, for the "3 / 11" counter. The silent stretch isn't counted.
export const TOUR_ORDER: TourStep[] = ['feed', 'nudge', 'search', 'perf', 'venue', 'notes', 'extras', 'save', 'signup', 'done', 'after']

export const NAMES: Record<Guide, { name: string; other: string }> = {
  alex: { name: 'Alex', other: 'Cole' },
  cole: { name: 'Cole', other: 'Alex' },
}

type Line = { label: string; text: string }

const TONE: 'cheeky' | 'straight' = 'cheeky'

const COPY: Record<'cheeky' | 'straight', { steps: Record<TourStep, Line>; react: string[] }> = {
  cheeky: {
    steps: {
      feed:   { label: '', text: 'Scroll around. Judge their taste freely, I’ll be here.' },
      nudge:  { label: 'Your turn', text: 'Tap Log. Any show you’ve been to counts, even one from 2019.' },
      search: { label: 'Together', text: 'Let’s log your first show together. Tap the search box and type a band you’ve seen.' },
      perf:   { label: 'Performance', text: 'Nice pick. First the band: how good were they? The band, not your night.' },
      venue:  { label: 'Venue', text: '{react} Now the room: sound, sightlines, the bathroom line.' },
      notes:  { label: 'Field notes', text: 'One line is plenty. “Loud. Sweaty. Perfect.” counts. Type @ to tag a friend.' },
      extras: { label: 'Bring receipts', text: 'Got a photo or a 30-second video? Add it here. Went with a friend? Find them and tag them.' },
      save:   { label: 'Done?', text: 'Looks good to me. Hit Save and we’ll get it posted.' },
      signup: { label: 'Almost', text: 'Only now do we need your number. It’s for the code, that’s it.' },
      done:   { label: 'First one', text: 'It’s up. Text it to whoever you went with.' },
      after:  { label: 'That’s you', text: 'Top of the feed. Click the message icon on the top right to share with friends. Or click “done” for a great scroll.' },
    },
    react: ['Never again. Oof.', 'Meh. Honest.', 'Solid.', 'Loved it. Nice.', 'Best ever? Bold.'],
  },
  straight: {
    steps: {
      feed:   { label: '', text: 'Have a scroll. When you’re ready, log a show of your own.' },
      nudge:  { label: 'Your turn', text: 'Tap Log to add a show you’ve been to.' },
      search: { label: 'First show', text: 'Let’s log your first show together. Tap the search box and type an artist you’ve seen live.' },
      perf:   { label: 'Performance', text: 'Good choice. First rate the artist: how good were they? Tap a star.' },
      venue:  { label: 'Venue', text: '{react} Now rate the venue: the sound, the view, the room.' },
      notes:  { label: 'Field notes', text: 'Optional: a line about the night. Type @ to tag a friend.' },
      extras: { label: 'Photos and friends', text: 'Optional: add up to 2 photos and a video, and tag anyone you went with.' },
      save:   { label: 'Save', text: 'All set. Tap Save log.' },
      signup: { label: 'Last step', text: 'Posting needs an account: your phone number and a code.' },
      done:   { label: 'Done', text: 'Your first log is up. Text it to the people you went with.' },
      after:  { label: 'That’s yours', text: 'At the top of the feed. Questions? The chat bubble goes to {other} and me.' },
    },
    react: ['Got it: never again.', 'Got it: meh.', 'Got it: solid.', 'Got it: loved it.', 'Got it: best ever.'],
  },
}

export function tourLine(step: TourStep, guide: Guide, performance = 0): Line {
  const base = COPY[TONE].steps[step]
  const react = performance > 0 ? COPY[TONE].react[performance - 1] : ''
  const fill = (s: string) => s.replace('{react} ', react ? `${react} ` : '').replace('{react}', react).replace('{other}', NAMES[guide].other)
  return { label: base.label, text: fill(base.text) }
}

export function tourCount(step: TourStep): string {
  return `${TOUR_ORDER.indexOf(step) + 1} / ${TOUR_ORDER.length}`
}

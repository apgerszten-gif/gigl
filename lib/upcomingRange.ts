import { UPCOMING_WINDOW_DAYS, localIso } from './dates'

// The Upcoming tab's "when": one of four stretches, or one day picked from the
// calendar, kept as its ISO date. All of it is worked out on this device, so
// "tonight" is the phone's tonight.

export type RangeId = 'tonight' | 'weekend' | 'week' | 'month'
export type IsoDay = `${number}-${number}-${number}`
export type UpcomingRange = RangeId | IsoDay

export const DEFAULT_RANGE: RangeId = 'week'

export const RANGES: { id: RangeId; label: string }[] = [
  { id: 'tonight', label: 'Tonight' },
  { id: 'weekend', label: 'This weekend' },
  { id: 'week',    label: 'Next 7 days' },
  { id: 'month',   label: 'Next 30 days' },
]

export function isDay(range: string): range is IsoDay {
  return /^\d{4}-\d{2}-\d{2}$/.test(range)
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

// The days the catalogue can answer for: today to a year ahead.
export function pickableDays(): { min: IsoDay; max: IsoDay } {
  const now = new Date()
  return { min: localIso(now) as IsoDay, max: localIso(addDays(now, UPCOMING_WINDOW_DAYS)) as IsoDay }
}

// A tapped day as a range. Today is what "Tonight" already means.
export function dayRangeOf(iso: IsoDay): UpcomingRange {
  return iso === localIso(new Date()) ? 'tonight' : iso
}

// What the address carries (?when=weekend, ?when=2026-12-31), or the default
// when it's missing, made up, or a day that has passed.
export function readRange(value: string | null): UpcomingRange {
  if (!value) return DEFAULT_RANGE
  const preset = RANGES.find(r => r.id === value)
  if (preset) return preset.id
  const { min, max } = pickableDays()
  const real = isDay(value) && localIso(new Date(`${value}T00:00:00`)) === value
  return isDay(value) && real && value >= min && value <= max ? dayRangeOf(value) : DEFAULT_RANGE
}

// 'Thu, Dec 31'
export function shortDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

export function rangeLabel(range: UpcomingRange): string {
  return isDay(range) ? shortDay(range) : RANGES.find(r => r.id === range)?.label ?? ''
}

// The same, as it reads in a sentence: "Nothing listed near you this weekend."
export function rangeWords(range: UpcomingRange): string {
  if (isDay(range)) return `on ${shortDay(range)}`
  if (range === 'tonight') return 'tonight'
  if (range === 'weekend') return 'this weekend'
  return `in the ${rangeLabel(range).toLowerCase()}`
}

// The dates a range covers, both ends included. The weekend is Friday to
// Sunday; from Friday on it has started, so it runs from today.
export function rangeDates(range: UpcomingRange): { from: string; until: string } {
  if (isDay(range)) return { from: range, until: range }
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  switch (range) {
    case 'tonight':
      return { from: localIso(today), until: localIso(today) }
    case 'weekend': {
      const day = today.getDay() // 0 Sunday … 6 Saturday
      const start = day === 0 || day >= 5 ? today : addDays(today, 5 - day)
      const end = day === 0 ? today : addDays(today, 7 - day)
      return { from: localIso(start), until: localIso(end) }
    }
    case 'week':
      return { from: localIso(today), until: localIso(addDays(today, 6)) }
    case 'month':
      return { from: localIso(today), until: localIso(addDays(today, 29)) }
  }
}

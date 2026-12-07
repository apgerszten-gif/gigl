// What a typed search means, word by word. Each word of a search can be a
// name (artist, venue, city, state) or a date ("2025", "oct", "oct 11",
// "10/11/2025", "2025-10-11"). Pure, so the server's catalogue search and the
// Log screen's setlist.fm lookup read a query the same way.

export interface DateRange { from: string; to: string }

export interface SearchTerm {
  // What to match against names; '' for a term that is only a date.
  text:   string
  // Inclusive date ranges the show may fall in; empty for a plain word.
  ranges: DateRange[]
  // The one year this term pins down, when it does.
  year?:  string
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
}

// Whole-word state and province names that map to the code the catalogue stores.
export const STATE_NAMES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID',
  illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA',
  maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', wisconsin: 'WI', wyoming: 'WY',
  alberta: 'AB', manitoba: 'MB', ontario: 'ON', quebec: 'QC', saskatchewan: 'SK',
}

const pad = (n: number) => String(n).padStart(2, '0')
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const yearRange = (y: number): DateRange => ({ from: `${y}-01-01`, to: `${y}-12-31` })
const monthRange = (y: number, m: number): DateRange => ({ from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(daysIn(y, m))}` })
const dayRange = (y: number, m: number, d: number): DateRange => ({ from: `${y}-${pad(m)}-${pad(d)}`, to: `${y}-${pad(m)}-${pad(d)}` })
const validDay = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m)
const fullYear = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s))

export function parseTerms(keyword: string, now: Date = new Date()): SearchTerm[] {
  const cy = now.getUTCFullYear()
  // Without a year, last year, this year and next: the catalogue holds about a year back.
  const guessYears = [cy - 1, cy, cy + 1]
  const words = keyword.split(/\s+/).filter(Boolean).slice(0, 6)
  const terms: SearchTerm[] = []

  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const lower = word.toLowerCase().replace(/[.,]$/, '')
    let m: RegExpExecArray | null

    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(word))) {
      const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
      if (validDay(y, mo, d)) { terms.push({ text: '', ranges: [dayRange(y, mo, d)], year: String(y) }); continue }
    }

    if ((m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(word))) {
      const [mo, d] = [Number(m[1]), Number(m[2])]
      if (m[3]) {
        const y = fullYear(m[3])
        if (validDay(y, mo, d)) { terms.push({ text: '', ranges: [dayRange(y, mo, d)], year: String(y) }); continue }
      } else {
        const ranges = guessYears.filter(y => validDay(y, mo, d)).map(y => dayRange(y, mo, d))
        if (ranges.length) { terms.push({ text: '', ranges }); continue }
      }
    }

    if (/^(19|20)\d\d$/.test(word)) {
      terms.push({ text: word, ranges: [yearRange(Number(word))], year: word })
      continue
    }

    const month = MONTHS[lower]
    if (month) {
      // "oct 11" and "oct 11 2025": the month with a day, and maybe a year.
      const day = /^(\d{1,2})(?:st|nd|rd|th)?,?$/.exec(words[i + 1] ?? '')
      const yearWord = day ? words[i + 2] : words[i + 1]
      const y = yearWord && /^(19|20)\d\d$/.test(yearWord) ? Number(yearWord) : null
      const years = y ? [y] : guessYears
      if (day) {
        const d = Number(day[1])
        const ranges = years.filter(yr => validDay(yr, month, d)).map(yr => dayRange(yr, month, d))
        if (ranges.length) {
          terms.push({ text: '', ranges, year: y ? String(y) : undefined })
          i += y ? 2 : 1
          continue
        }
      }
      // "oct 2025": the month in that year; a bare month: any recent year.
      terms.push({ text: word, ranges: years.map(yr => monthRange(yr, month)), year: y ? String(y) : undefined })
      if (y && !day) i += 1
      continue
    }

    terms.push({ text: word, ranges: [] })
  }
  return terms
}

// Whether a show's date satisfies every date in the search. Used on results
// that didn't come through the catalogue's own date filter (setlist.fm's).
export function matchesDates(isoDate: string | null, terms: SearchTerm[]): boolean {
  const dated = terms.filter(t => t.ranges.length > 0)
  if (dated.length === 0) return true
  if (!isoDate) return false
  return dated.every(t => t.ranges.some(r => isoDate >= r.from && isoDate <= r.to))
}

// The names left once the dates are taken out ("geese fonda oct 2025" ->
// "geese fonda"), and the year the search pins down, if one.
export function splitDates(keyword: string): { text: string; year: string | null; terms: SearchTerm[] } {
  const terms = parseTerms(keyword)
  return {
    text: terms.filter(t => t.ranges.length === 0).map(t => t.text).join(' ').trim(),
    year: terms.find(t => t.year)?.year ?? null,
    terms,
  }
}

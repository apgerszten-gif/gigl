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

// Lower case, apostrophes dropped ("O'Flynn" -> "oflynn", as people type it)
// and any other punctuation read as a space ("J. Cole" -> "j cole").
const squash = (text: string) =>
  text.toLowerCase().replace(/['\u2019`]/g, '').replace(/[^a-z0-9\u0080-\uffff]+/g, ' ').trim()

// A bill's artist field is a whole listing, not a name: "Honky Tonk Christmas
// with A, B and C", "Fooz Fighters (Tribute to Foo Fighters), Little Sister".
// For matching, keep only the acts actually playing. Anything in brackets goes
// ("(Chris Stapleton Tribute)", "(as Olivia Rodrigo)", "(Las Vegas)"), as does
// any act that is a tribute, an "experience", a "music of" night or a
// celebration, because those name the artist they imitate without being them;
// a bill ending "... Tributes" is all tribute. Acts are separated by commas,
// "&", "+", "/", "w/", "with", "feat.", ":" and spaced dashes. The acts come
// back squashed and apart, each starting after a space, so a typed phrase can
// start at a word but never run across two acts.
const NOT_THE_ARTIST = /\b(tributes?|experience|music of|songs? of|celebration of|anniversary of|plays|performed by|hommage|salute to|covers?)\b/i
const SEPARATORS = /,|&|\+|\s\/\s|\||:|\s[-\u2013\u2014]\s|\sw\/|\swith\s|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s|\spresents\s/i
export function billActs(artist: string): string {
  if (/\btributes\b/i.test(artist) || /[:,-]\s*an?\s+tribute(\s+(band|night|show))?\s*$/i.test(artist)) return ''
  const bare = artist.replace(/\([^)]*(\)|$)/g, ', ')
  const acts = bare.split(SEPARATORS).filter(act => act && !NOT_THE_ARTIST.test(act)).map(squash).filter(Boolean)
  return acts.map(act => ` ${act} `).join('\u0001')
}

export interface NameColumns {
  artist?: string | null
  venue?:  string | null
  city?:   string | null
  state?:  string | null
}

// Whether a show's names answer the plain words of a search. The database has
// already matched each word on its own, loosely: any word anywhere in the
// artist, venue or city. That lets "calvin h" find a bill that merely lists
// "Calvin Pineda" among its acts and has an "h" somewhere ("White Hot
// Velvet"), and it lets a word typed halfway ("h") match almost anything. So
// this is the stricter second look, and it reads a search the way it is
// meant: words typed next to each other belong together. Each run of plain
// words is split into groups; a group matches as one phrase inside a single
// column (artist, venue or city; a state by its name or code); and two
// neighbouring groups must land in different columns, which is what keeps
// "geese fonda" finding Geese at the Fonda while "calvin h" no longer finds
// Calvin in one act and an h in another. Date words are the database's job
// and are skipped; they also end a run.
export function nameTermsMatch(row: NameColumns, terms: SearchTerm[]): boolean {
  const columns = [billActs(row.artist ?? ''), ` ${squash(row.venue ?? '')}`, ` ${squash(row.city ?? '')}`]
  const state = (row.state ?? '').toUpperCase()
  const STATE = 3

  const runs: string[][] = []
  let run: string[] = []
  for (const term of terms) {
    const word = term.ranges.length === 0 ? squash(term.text) : ''
    if (word) { run.push(word); continue }
    if (term.ranges.length > 0 && run.length) { runs.push(run); run = [] }
    // A word that is only punctuation ("&") is neither a word nor a break.
  }
  if (run.length) runs.push(run)

  function runMatches(words: string[]): boolean {
    const matchFrom = (i: number, previous: number): boolean => {
      if (i === words.length) return true
      for (let j = i; j < words.length; j++) {
        const phrase = words.slice(i, j + 1).join(' ')
        for (let column = 0; column < 3; column++) {
          if (column !== previous && columns[column].includes(` ${phrase}`) && matchFrom(j + 1, column)) return true
        }
        if (j === i && previous !== STATE && state) {
          const code = words[i].length === 2 ? words[i].toUpperCase() : STATE_NAMES[words[i]]
          if (code === state && matchFrom(j + 1, STATE)) return true
        }
      }
      return false
    }
    return matchFrom(0, -1)
  }

  return runs.every(runMatches)
}

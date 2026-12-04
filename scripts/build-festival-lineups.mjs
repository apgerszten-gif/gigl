// Writes lineup files for scripts/import-festival.mjs from the sources that
// already give a festival's lineup by day, so they needn't be retyped:
//
//   - Coachella: Wikipedia's per-stage tables, one column per day. Every act
//     plays both weekends on the same weekday, so it is two files.
//   - Lollapalooza and Outside Lands: lib/festivals.ts, which the lineup
//     picker (/select-festival) already holds with each act's day.
//
//   node scripts/build-festival-lineups.mjs
//
// Then check the files and import them. Lineups with no day split anywhere
// readable (Austin City Limits on Wikipedia lists each weekend, not each day)
// can't be dated, so they aren't built: a set on the wrong day is worse than
// none. Hand-typed lineups (M3F) live beside these files and aren't touched.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'scripts', 'festivals')
const UA = { 'User-Agent': 'Gigl/0.1 (non-commercial; festival lineups)' }

async function wikitext(page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await new Promise(r => setTimeout(r, attempt === 0 ? 1500 : 15_000 * attempt))
    const res = await fetch('https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json&redirects=1&page=' + encodeURIComponent(page), { headers: UA })
    const text = await res.text()
    try {
      const json = JSON.parse(text)
      if (!json.parse) throw new Error(`No Wikipedia page "${page}"`)
      return json.parse.wikitext['*']
    } catch (err) {
      if (!/too many requests/i.test(text) && res.status !== 429) throw err
    }
  }
  throw new Error(`Wikipedia kept refusing "${page}"`)
}

// Same as scripts/build-festival-artists.mjs.
function clean(raw) {
  let s = raw
    .replace(/<ref[\s\S]*?(<\/ref>|\/>)/g, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/'{2,}/g, '')
    .trim()
  const link = s.match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/)
  if (link) s = link[2] ?? link[1].replace(/\s+\([^)]*\)$/, '')
  s = s.replace(/\[\[|\]\]/g, '').replace(/&amp;/g, '&').replace(/\s+\((DJ set|live)\)$/i, '').replace(/\s+/g, ' ').trim()
  return s
}

function write(lineup) {
  const file = path.join(OUT, `${lineup.id}.json`)
  writeFileSync(file, JSON.stringify(lineup, null, 2) + '\n')
  console.log(`${lineup.id.padEnd(28)} ${lineup.days.map(d => `${d.isoDate}: ${d.artists.length}`).join(', ')}`)
}

// ── Coachella 2026 ───────────────────────────────────────────────────────────
// Each stage is a wikitable whose header row is Friday / Saturday / Sunday and
// whose one data row has a cell per day, each a bulleted list of acts.
{
  const w = await wikitext('Coachella 2026')
  const body = w.slice(w.indexOf('== Lineup =='), w.indexOf('== Notable events =='))
  const byDay = [[], [], []]
  for (const table of body.split('{| class="wikitable"').slice(1)) {
    const rows = table.slice(0, table.indexOf('|}')).split('\n')
    if (!/^!\s*Friday/.test(rows.find(r => r.startsWith('!')) ?? '')) continue
    let cell = -1
    for (const row of rows) {
      if (/^\|\s*$/.test(row)) cell++
      else if (cell >= 0 && cell < 3 && /^\s*\*/.test(row)) {
        const name = clean(row.replace(/^\s*\*+/, ''))
        if (name && name.length < 80) byDay[cell].push(name)
      }
    }
  }
  const unique = list => [...new Map(list.map(n => [n.toLowerCase(), n])).values()]
  const base = {
    name: 'Coachella 2026', venue: 'Coachella', city: 'Indio', state: 'CA',
    lat: 33.6823, lng: -116.2376, emoji: '🎪',
    sources: ['https://en.wikipedia.org/wiki/Coachella_2026'],
    notes: 'Empire Polo Club. Built by scripts/build-festival-lineups.mjs. Wikipedia footnotes a few acts that played one weekend only (Jack White weekend 1, Kacey Musgraves weekend 2); both files list every act.',
  }
  write({ ...base, id: 'coachella-2026-w1', name: 'Coachella 2026, weekend 1', days: ['2026-04-10', '2026-04-11', '2026-04-12'].map((isoDate, i) => ({ isoDate, artists: unique(byDay[i]) })) })
  write({ ...base, id: 'coachella-2026-w2', name: 'Coachella 2026, weekend 2', days: ['2026-04-17', '2026-04-18', '2026-04-19'].map((isoDate, i) => ({ isoDate, artists: unique(byDay[i]) })) })
}

// ── Lollapalooza and Outside Lands 2026, from lib/festivals.ts ───────────────
{
  const source = readFileSync(path.join(ROOT, 'lib', 'festivals.ts'), 'utf8')
  const MONTHS = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' }
  const PLACES = {
    'lollapalooza-2026': { venue: 'Lollapalooza', lat: 41.8758, lng: -87.6189, notes: 'Grant Park.' },
    'outside-lands-2026': { venue: 'Outside Lands', lat: 37.7686, lng: -122.4920, notes: 'Golden Gate Park.' },
  }
  for (const block of source.split(/^const [A-Z_]+: Festival = \{/m).slice(1)) {
    const field = name => block.match(new RegExp(`^  ${name}: '((?:[^'\\\\]|\\\\.)*)'`, 'm'))?.[1]
    const id = field('id')
    const place = PLACES[id]
    if (!place) continue
    const year = id.slice(-4)
    const dayDates = Object.fromEntries([...block.match(/dayDates: \{([^}]*)\}/)[1].matchAll(/(\w+): '(\w{3}) (\d+)'/g)]
      .map(([, day, mon, d]) => [day, `${year}-${MONTHS[mon]}-${d.padStart(2, '0')}`]))
    // An act on two stages in a day is one entry; an activity that recurs
    // all weekend (bingo, an open mic, a "surprise guest") isn't a set
    // anyone would look up.
    const NOT_AN_ACT = /^(surprise guest|bingo loco|open mic\b)/i
    const byDay = {}
    for (const m of block.matchAll(/\{ id: '[^']*', name: '((?:[^'\\]|\\.)*)', stage: '(?:[^'\\]|\\.)*', day: '(\w+)'/g)) {
      const name = m[1].replace(/\\'/g, "'")
      const day = (byDay[m[2]] ??= [])
      if (!NOT_AN_ACT.test(name) && !day.some(n => n.toLowerCase() === name.toLowerCase())) day.push(name)
    }
    write({
      id, name: field('name'), venue: place.venue, city: field('city'), state: field('state'),
      lat: place.lat, lng: place.lng, emoji: '🎪',
      sources: ['lib/festivals.ts'],
      notes: `${place.notes} Built by scripts/build-festival-lineups.mjs from the lineup picker's own data.`,
      days: Object.entries(byDay).map(([day, artists]) => ({ isoDate: dayDates[day], artists })).sort((a, b) => a.isoDate.localeCompare(b.isoDate)),
    })
  }
}

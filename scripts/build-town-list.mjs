// Builds lib/shows/townList.json, the US and Canadian towns the city picker
// knows beyond the ones with shows (lib/shows/towns.ts).
//
//   1. Download https://download.geonames.org/export/dump/cities5000.zip and
//      unzip it. It holds every place GeoNames has with over 5,000 people.
//   2. node scripts/build-town-list.mjs path/to/cities5000.txt
//
// The data is GeoNames' (geonames.org), under CC BY 4.0, which asks for a
// credit: it's in section 6 of app/terms/page.tsx.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = process.argv[2]
if (!source) throw new Error('Pass the path to cities5000.txt')

// GeoNames numbers the provinces; the catalogue stores their postal codes.
const PROVINCES = {
  '01': 'AB', '02': 'BC', '03': 'MB', '04': 'NB', '05': 'NL', '07': 'NS', '08': 'ON',
  '09': 'PE', '10': 'QC', '11': 'SK', '12': 'YT', '13': 'NT', '14': 'NU',
}
// Neighbourhoods, vanished towns and the like. A neighbourhood's city is
// listed already, and shares its shows.
const SKIP = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH'])
// Spelled the way the catalogue spells them.
const RENAME = { 'New York City|NY': 'New York' }

const best = new Map()
for (const line of readFileSync(source, 'utf8').split('\n')) {
  const f = line.split('\t')
  const [name, lat, lng, code, country, admin, people] = [f[1], f[4], f[5], f[7], f[8], f[10], Number(f[14])]
  if ((country !== 'US' && country !== 'CA') || SKIP.has(code)) continue
  const state = country === 'US' ? admin : PROVINCES[admin]
  if (!name || !/^[A-Z]{2}$/.test(state ?? '')) continue
  const city = RENAME[`${name}|${state}`] ?? name
  // Two towns of one name in one state can't be told apart in a list: the
  // bigger one is kept.
  const key = `${city.toLowerCase()}|${state}`
  if ((best.get(key)?.people ?? -1) >= people) continue
  best.set(key, { people, row: `${city}|${state}|${Number(lat).toFixed(3)}|${Number(lng).toFixed(3)}` })
}

// Biggest first, which is the order the picker offers them in.
const rows = Array.from(best.values()).sort((a, b) => b.people - a.people).map(t => t.row)
const out = fileURLToPath(new URL('../lib/shows/townList.json', import.meta.url))
writeFileSync(out, `[\n${rows.map(r => JSON.stringify(r)).join(',\n')}\n]\n`)
console.log(`${rows.length} towns written`)

// Read-only: how many shows by "big" artists (lib/shows/knownArtists.ts) the
// catalogue is missing, and where they could come from. Sends only GETs, to
// PostgREST, Ticketmaster and setlist.fm, so it is safe against production.
//
//   node scripts/measure-artist-coverage.mjs                 (120 TM artists, 40 setlist.fm)
//   node scripts/measure-artist-coverage.mjs --tm 300 --sfm 60
//
// The sample is every k-th name of the known-artist list, so it spans the
// streaming ranks and the festival lineups evenly, and the totals are scaled
// up to the whole list. Cost: two Ticketmaster requests per TM artist (of
// 5,000 a day) and two to four setlist.fm requests per setlist.fm artist (of
// 1,440 a day, shared with production - keep --sfm modest).
//
// Ticketmaster: the artist's attraction id, then every event it is attached
// to (upcoming only - Discovery has no past), compared with the catalogue by
// id. A missing event is put down to one of:
//   festival  - the event is a festival, which the nightly sync never asks for
//               (classified "Miscellaneous / Fairs & Festivals", not music)
//   elsewhere - outside the US and Canada, which the sync doesn't cover
//   other     - a US/Canadian music event the city queries didn't reach
// setlist.fm: the artist's setlists from the last 12 months in the US and
// Canada, and how many of them the catalogue has a row for on that date
// (split at CAPTURE_BEGAN, before which it can't have them).

import fs from 'node:fs'

const env = Object.fromEntries(
  fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
    .filter(line => line.includes('=') && !line.startsWith('#'))
    .map(line => {
      const i = line.indexOf('=')
      return [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^["']|["']$/g, '')]
    }),
)
const SUPA = env.NEXT_PUBLIC_SUPABASE_URL
const SUPA_KEY = env.SUPABASE_SERVICE_ROLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const TM_KEY = env.TICKETMASTER_API_KEY
const SFM_KEY = env.SETLISTFM_API_KEY
if (!SUPA || !SUPA_KEY || !TM_KEY) throw new Error('Supabase and TICKETMASTER_API_KEY must be in .env.local')

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : dflt }
const TM_SAMPLE = arg('tm', 120)
const SFM_SAMPLE = SFM_KEY ? arg('sfm', 40) : 0

const sleep = ms => new Promise(r => setTimeout(r, ms))
const key = s => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/^the /, '').replace(/[^a-z0-9]/g, '')
const isoToday = new Date().toISOString().slice(0, 10)
// The first night the Ticketmaster capture ran: nothing before it can be in
// the catalogue from Ticketmaster, so setlist.fm gaps are split at it.
const CAPTURE_BEGAN = '2026-09-16'
const yearAgo = (() => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - 1); return d.toISOString().slice(0, 10) })()

// ── The known-artist list, read from the source files ────────────────────────
function names(file) {
  return [...fs.readFileSync(file, 'utf8').matchAll(/^\s*["'](.+?)["'],?\s*$/gm)].map(m => m[1].replace(/\\'/g, "'"))
}
const all = []
const seen = new Set()
for (const n of [...names('lib/shows/topArtists.ts'), ...names('lib/shows/festivalArtists.ts')]) {
  if (seen.has(key(n))) continue
  seen.add(key(n)); all.push(n)
}
const topCount = names('lib/shows/topArtists.ts').length
const sample = n => { const step = all.length / n; return Array.from({ length: n }, (_, i) => ({ name: all[Math.floor(i * step)], rank: Math.floor(i * step) })) }

// ── Catalogue ────────────────────────────────────────────────────────────────
const supaHeaders = { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` }
async function catalogueHas(ids) {
  const have = new Set()
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids.slice(i, i + 100).map(id => `"${id}"`).join(',')
    const res = await fetch(`${SUPA}/rest/v1/shows?select=id&id=in.(${encodeURIComponent(list)})`, { headers: supaHeaders })
    if (!res.ok) throw new Error(`catalogue read failed: HTTP ${res.status}`)
    for (const r of await res.json()) have.add(r.id)
  }
  return have
}
// Any row on that date whose artist or support names the act, from any source.
async function catalogueOnDate(artist, date) {
  const res = await fetch(`${SUPA}/rest/v1/shows?select=artist,support&show_date=eq.${date}&artist=ilike.*${encodeURIComponent(artist.replace(/[*,()]/g, ' '))}*&limit=5`, { headers: supaHeaders })
  return res.ok && (await res.json()).length > 0
}

// ── Ticketmaster ─────────────────────────────────────────────────────────────
let lastTm = 0
async function tm(path, params) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lastTm + 260 - Date.now(); if (wait > 0) await sleep(wait)
    lastTm = Date.now()
    const res = await fetch(`https://app.ticketmaster.com/discovery/v2/${path}?${new URLSearchParams({ apikey: TM_KEY, ...params })}`)
    if (res.ok) return res.json()
    if (res.status !== 429 && res.status < 500) return null
    await sleep(1500 * (attempt + 1))
  }
  return null
}
function isFestival(ev, artist) {
  const cls = ev.classifications?.[0] ?? {}
  const text = `${ev.name} ${cls.segment?.name ?? ''} ${cls.genre?.name ?? ''} ${cls.subGenre?.name ?? ''}`
  if (/festival|fest\b|fairs/i.test(text)) return true
  // A bill named after something other than the act, with a long lineup.
  const acts = ev._embedded?.attractions ?? []
  return acts.length >= 6 && !key(ev.name).includes(key(artist))
}

async function measureTicketmaster() {
  const rows = []
  for (const { name, rank } of sample(TM_SAMPLE)) {
    const found = await tm('attractions.json', { keyword: name, size: '20' })
    const exact = (found?._embedded?.attractions ?? []).filter(a => key(a.name) === key(name))
      .sort((a, b) => (b.upcomingEvents?._total ?? 0) - (a.upcomingEvents?._total ?? 0))[0]
    if (!exact) { rows.push({ name, rank, attraction: false, events: 0 }); continue }
    const events = []
    for (let page = 0; page < 5; page++) {
      const body = await tm('events.json', { attractionId: exact.id, size: '200', page: String(page) })
      const list = body?._embedded?.events ?? []
      events.push(...list)
      if (list.length < 200) break
    }
    const live = events.filter(e => e.dates?.status?.code !== 'cancelled' && (e.dates?.start?.localDate ?? '') >= isoToday)
    const have = await catalogueHas(live.map(e => `tm-${e.id}`))
    const r = { name, rank, attraction: true, events: live.length, inCatalogue: 0, festival: 0, elsewhere: 0, other: 0, festivalNorthAm: 0, examples: [] }
    for (const e of live) {
      if (have.has(`tm-${e.id}`)) { r.inCatalogue++; continue }
      const venue = e._embedded?.venues?.[0] ?? {}
      const cc = venue.country?.countryCode
      const fest = isFestival(e, name)
      const northAm = cc === 'US' || cc === 'CA'
      if (fest) { r.festival++; if (northAm) r.festivalNorthAm++ }
      else if (!northAm) r.elsewhere++
      else r.other++
      if (northAm && r.examples.length < 3) r.examples.push(`${e.dates.start.localDate} ${e.name} @ ${venue.name}, ${venue.city?.name}${fest ? ' [fest]' : ''}`)
    }
    rows.push(r)
    process.stdout.write('.')
  }
  return rows
}

// ── setlist.fm ───────────────────────────────────────────────────────────────
let lastSfm = 0
async function sfm(path, params = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = lastSfm + 700 - Date.now(); if (wait > 0) await sleep(wait)
    lastSfm = Date.now()
    const res = await fetch(`https://api.setlist.fm/rest/1.0${path}?${new URLSearchParams(params)}`, { headers: { 'x-api-key': SFM_KEY, Accept: 'application/json' } })
    if (res.ok) return res.json()
    if (res.status === 404) return null
    if (res.status !== 429) return null
    await sleep(3000)
  }
  return null
}
const sfmIso = d => { const [dd, mm, yyyy] = d.split('-'); return `${yyyy}-${mm}-${dd}` }

async function measureSetlistFm() {
  const rows = []
  for (const { name, rank } of sample(SFM_SAMPLE)) {
    const found = await sfm('/search/artists', { artistName: name, sort: 'relevance' })
    const artist = (found?.artist ?? []).find(a => key(a.name) === key(name))
    if (!artist) { rows.push({ name, rank, setlists: 0 }); continue }
    const past = []
    for (let p = 1; p <= 3; p++) {
      const body = await sfm(`/artist/${artist.mbid}/setlists`, { p: String(p) })
      const list = body?.setlist ?? []
      for (const s of list) {
        const iso = sfmIso(s.eventDate)
        const cc = s.venue.city.country.code
        if (iso >= yearAgo && iso < isoToday && (cc === 'US' || cc === 'CA')) past.push({ iso, venue: s.venue.name, city: s.venue.city.name })
      }
      const oldest = list.length ? sfmIso(list[list.length - 1].eventDate) : null
      if (list.length < 20 || !oldest || oldest < yearAgo) break
    }
    const r = { name, rank, setlists: past.length, inCatalogue: 0, festivalVenue: 0, missingSinceCapture: 0, missing: [] }
    for (const s of past) {
      if (await catalogueOnDate(name, s.iso)) r.inCatalogue++
      else { if (s.iso >= CAPTURE_BEGAN) r.missingSinceCapture++; if (/fest|festival|grounds|park\b|field|speedway|raceway|fairground/i.test(s.venue)) r.festivalVenue++; if (r.missing.length < 3) r.missing.push(`${s.iso} ${s.venue}, ${s.city}`) }
    }
    rows.push(r)
    process.stdout.write('.')
  }
  return rows
}

// ── Report ───────────────────────────────────────────────────────────────────
const sum = (rows, f) => rows.reduce((n, r) => n + (r[f] ?? 0), 0)
console.log(`Known artists: ${all.length} (${topCount} streaming, ${all.length - topCount} festival-only)`)

const t = await measureTicketmaster()
const scale = all.length / t.length
console.log(`\n\n── Ticketmaster, ${t.length} sampled artists (upcoming events attached to the artist) ──`)
console.log(`with an attraction id: ${t.filter(r => r.attraction).length}`)
const tmTotals = { events: sum(t, 'events'), inCatalogue: sum(t, 'inCatalogue'), festival: sum(t, 'festival'), festivalNorthAm: sum(t, 'festivalNorthAm'), elsewhere: sum(t, 'elsewhere'), other: sum(t, 'other') }
console.table({ sample: tmTotals, 'scaled to all': Object.fromEntries(Object.entries(tmTotals).map(([k, v]) => [k, Math.round(v * scale)])) })
console.log('Biggest North American gaps:')
for (const r of [...t].sort((a, b) => (b.other + b.festivalNorthAm) - (a.other + a.festivalNorthAm)).slice(0, 12)) {
  if (r.other + r.festivalNorthAm === 0) break
  console.log(`  ${r.name} (#${r.rank + 1}): ${r.events} events, ${r.inCatalogue} in catalogue, ${r.festivalNorthAm} NA festivals, ${r.other} other NA -- ${r.examples.join(' | ')}`)
}

if (SFM_SAMPLE) {
  const s = await measureSetlistFm()
  const sScale = all.length / s.length
  console.log(`\n\n── setlist.fm, ${s.length} sampled artists (US/Canada setlists, last 12 months) ──`)
  const sTotals = { setlists: sum(s, 'setlists'), inCatalogue: sum(s, 'inCatalogue'), missing: sum(s, 'setlists') - sum(s, 'inCatalogue'), missingSinceCapture: sum(s, 'missingSinceCapture'), missingAtFestivalLikeVenue: sum(s, 'festivalVenue') }
  console.table({ sample: sTotals, 'scaled to all': Object.fromEntries(Object.entries(sTotals).map(([k, v]) => [k, Math.round(v * sScale)])) })
  for (const r of [...s].sort((a, b) => (b.setlists - b.inCatalogue) - (a.setlists - a.inCatalogue)).slice(0, 10)) {
    if (r.setlists - r.inCatalogue === 0) break
    console.log(`  ${r.name} (#${r.rank + 1}): ${r.setlists} setlists, ${r.inCatalogue} in catalogue -- ${r.missing.join(' | ')}`)
  }
}

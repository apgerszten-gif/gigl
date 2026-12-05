// Finds photos for artists the app shows with the placeholder, from Deezer's
// public artist search (no key needed), and saves them in public.artist_images.
//
//   node scripts/backfill-artist-photos.mjs                dry run: prints what it would save
//   node scripts/backfill-artist-photos.mjs --apply        writes it
//   node scripts/backfill-artist-photos.mjs --limit 500    how many artists to try (default 300)
//
// Which artists: every artist someone has logged (most-logged first), then
// artists with upcoming shows (most shows first), skipping any that already
// have a photo in artist_images. A photo is only taken when Deezer has an
// artist whose name is exactly the same (accents and case ignored) and a real
// picture rather than its grey placeholder; the most-followed one wins when
// two share a name. Nothing is guessed, and an artist with no match is left
// alone, so the next nightly run still looks them up on Ticketmaster.
//
// Only the picture's address is stored (source = 'deezer'), as the nightly
// sync does with Ticketmaster's; no image file is copied. Check Deezer's API
// terms cover how Gigl uses it before relying on this beyond a test.
//
// Writes with SUPABASE_SERVICE_ROLE_KEY from .env.local; never overwrites an
// existing photo, so it is safe to re-run.

import fs from 'node:fs'

const APPLY = process.argv.includes('--apply')
const limitArg = process.argv.indexOf('--limit')
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) || 300 : 300
const SPACING_MS = 250 // Deezer allows about 50 requests per 5 seconds

// Same folding as lib/nameKey.ts, which artist_images keys are built with.
export function nameKey(name) {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’‚ʼ`]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

// The best Deezer match for `name`, or null. Exact name only, a real picture,
// most fans first.
export function pickDeezerImage(name, results) {
  const key = nameKey(name)
  const matches = (results ?? [])
    .filter(r => r && typeof r.name === 'string' && nameKey(r.name) === key)
    .filter(r => {
      const url = r.picture_xl || r.picture_big
      // Deezer's stand-in for "no picture" has an empty id in its path.
      return typeof url === 'string' && url.startsWith('https://') && !url.includes('/artist//')
    })
    .sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0))
  return matches[0] ? (matches[0].picture_xl || matches[0].picture_big) : null
}

async function main() {
  const env = Object.fromEntries(
    fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
      .filter(line => line.includes('=') && !line.startsWith('#'))
      .map(line => {
        const i = line.indexOf('=')
        return [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^["']|["']$/g, '')]
      }),
  )
  const url = env.NEXT_PUBLIC_SUPABASE_URL
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be in .env.local')
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  const sleep = ms => new Promise(r => setTimeout(r, ms))

  async function get(path) {
    const res = await fetch(`${url}${path}`, { headers })
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`)
    return res.json()
  }
  async function pages(path, pageSize = 1000, maxRows = 20000) {
    const out = []
    for (let from = 0; from < maxRows; from += pageSize) {
      const res = await fetch(`${url}${path}`, { headers: { ...headers, Range: `${from}-${from + pageSize - 1}`, 'Range-Unit': 'items' } })
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`)
      const rows = await res.json()
      out.push(...rows)
      if (rows.length < pageSize) break
    }
    return out
  }

  // Candidates: logged artists first, then upcoming ones, by how often they appear.
  const counts = new Map()   // key -> { name, logged, shows }
  const note = (name, field) => {
    if (!name) return
    const k = nameKey(name)
    if (!k) return
    const row = counts.get(k) ?? { name, logged: 0, shows: 0 }
    row[field] += 1
    counts.set(k, row)
  }
  for (const r of await pages('/rest/v1/logged_shows?select=artist_name&order=created_at.desc')) note(r.artist_name, 'logged')
  const today = new Date().toISOString().slice(0, 10)
  for (const r of await pages(`/rest/v1/shows?select=artist&show_date=gte.${today}&order=show_date.asc`)) note(r.artist, 'shows')

  const ranked = [...counts.entries()]
    .sort(([, a], [, b]) => (b.logged - a.logged) || (b.shows - a.shows))
  console.log(`${ranked.length} artists in logs and upcoming shows`)

  // Drop the ones that already have a photo.
  const have = new Set()
  const keys = ranked.map(([k]) => k)
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100)
    const list = chunk.map(k => `"${k.replace(/"/g, '\\"')}"`).join(',')
    const rows = await get(`/rest/v1/artist_images?select=artist_key&image_url=not.is.null&artist_key=in.(${encodeURIComponent(list)})`)
    rows.forEach(r => have.add(r.artist_key))
  }
  const todo = ranked.filter(([k]) => !have.has(k)).slice(0, LIMIT)
  console.log(`${have.size} already have a photo; trying ${todo.length} (limit ${LIMIT})\n`)

  const found = []
  for (const [k, info] of todo) {
    await sleep(SPACING_MS)
    try {
      const res = await fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(info.name)}&limit=5`)
      if (!res.ok) { console.log(`  error ${res.status}  ${info.name}`); continue }
      const body = await res.json()
      const image = pickDeezerImage(info.name, body.data)
      if (image) { found.push({ artist_key: k, artist_name: info.name, image_url: image }); console.log(`  FOUND  ${info.name}  ${image}`) }
      else console.log(`  none   ${info.name}`)
    } catch (err) {
      console.log(`  error  ${info.name}: ${err.message}`)
    }
  }

  console.log(`\n${found.length} of ${todo.length} found`)
  if (!APPLY) { console.log('Dry run: nothing written. Re-run with --apply to save these.'); return }
  const now = new Date().toISOString()
  for (let i = 0; i < found.length; i += 200) {
    const batch = found.slice(i, i + 200).map(r => ({ ...r, source: 'deezer', checked_at: now }))
    const res = await fetch(`${url}/rest/v1/artist_images?on_conflict=artist_key`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(batch),
    })
    if (!res.ok) throw new Error(`save failed: HTTP ${res.status} ${await res.text()}`)
  }
  console.log(`Saved ${found.length}.`)
}

if (process.argv[1] && process.argv[1].endsWith('backfill-artist-photos.mjs')) main().catch(err => { console.error(err); process.exit(1) })

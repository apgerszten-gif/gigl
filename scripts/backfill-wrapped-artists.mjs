// Gives people who went through the Wrapped flow before it remembered their
// artists (lib/wrapped/artists.ts) a list, so the "Your Wrapped" card on You
// shows for them too.
//
//   node scripts/backfill-wrapped-artists.mjs            dry run: prints who'd get what
//   node scripts/backfill-wrapped-artists.mjs --apply    writes it
//
// Their screenshots and the names read off them were never stored, so the
// list is rebuilt from what the flow did leave: "Follow all N" (or a guest's
// follows written at sign-up) follows every kept artist within a second or
// two. So: artist follows made since the popup was switched on, grouped per
// person into bursts (each follow within BURST_GAP_MS of the last), and the
// biggest burst of at least MIN_BURST artists is their list. One-at-a-time
// follows from artist pages never look like that. Someone who never tapped
// Follow all can't be rebuilt and is left alone.
//
// Writes `wrapped_artists` into each account's auth user metadata with
// SUPABASE_SERVICE_ROLE_KEY from .env.local, only where none is set yet, so
// it's safe to re-run.

import fs from 'node:fs'

const APPLY = process.argv.includes('--apply')
const BURST_GAP_MS = 10_000
const MIN_BURST = 3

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

async function get(path) {
  const res = await fetch(`${url}${path}`, { headers })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`)
  return res.json()
}

// When the popup was switched on: the start of this season's runs.
const [setting] = await get('/rest/v1/app_settings?key=eq.wrapped_popup&select=value')
const since = setting?.value?.since
if (!since) throw new Error('The Wrapped popup has never been switched on, so there is nothing to rebuild.')
const season = String(new Date(since).getFullYear())
console.log(`Wrapped switched on ${since} (season ${season}). ${APPLY ? 'APPLYING.' : 'Dry run: nothing is written.'}`)

const follows = await get(`/rest/v1/artist_venue_follows?select=user_id,name,created_at&kind=eq.artist&created_at=gte.${encodeURIComponent(since)}&order=created_at.asc&limit=10000`)

const byUser = new Map()
for (const f of follows) {
  if (!byUser.has(f.user_id)) byUser.set(f.user_id, [])
  byUser.get(f.user_id).push(f)
}

let rebuilt = 0, skipped = 0, alreadySet = 0
for (const [userId, rows] of byUser) {
  const bursts = []
  let current = []
  for (const row of rows) {
    const last = current[current.length - 1]
    if (last && Date.parse(row.created_at) - Date.parse(last.created_at) > BURST_GAP_MS) {
      bursts.push(current)
      current = []
    }
    current.push(row)
  }
  if (current.length) bursts.push(current)

  const best = bursts
    .map(b => [...new Map(b.map(r => [r.name.trim().toLowerCase(), r.name.trim()])).values()])
    .filter(names => names.length >= MIN_BURST)
    .sort((a, b) => b.length - a.length)[0]
  if (!best) { skipped++; continue }

  const user = await get(`/auth/v1/admin/users/${userId}`)
  const handle = user.user_metadata?.username ?? userId.slice(0, 8)
  if (user.user_metadata?.wrapped_artists) {
    alreadySet++
    console.log(`  ${handle}: already has a list, left alone`)
    continue
  }

  rebuilt++
  console.log(`  ${handle}: ${best.length} artists: ${best.join(', ')}`)
  if (!APPLY) continue

  const wrapped_artists = { season, artists: best.map(name => ({ name, from: 'artists' })) }
  const res = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ user_metadata: { ...user.user_metadata, wrapped_artists } }),
  })
  if (!res.ok) console.log(`    write failed: HTTP ${res.status} ${await res.text()}`)
}

console.log(`${byUser.size} people followed artists since then: ${rebuilt} ${APPLY ? 'given' : 'would get'} a list, ${alreadySet} already had one, ${skipped} had no Follow-all burst.`)

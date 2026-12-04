// Imports festival lineups into public.shows, one row per set, from the
// lineup files in scripts/festivals/ (one JSON file per edition; a weekend
// festival played twice, like Coachella, is one file per weekend).
//
// Why lineups at all: big artists' festival sets are the largest gap in the
// catalogue (scripts/measure-artist-coverage.mjs). Ticketmaster usually
// carries a festival as one event per day with a single attraction named
// after the festival, never the bill, and the nightly sync asks for
// classificationName=music while festivals are filed under "Miscellaneous /
// Fairs & Festivals". It also has no past events, and setlist.fm only has a
// festival set when a fan happened to log it. The lineup, by day, is the only
// complete source, so it is transcribed (or built from Wikipedia by
// scripts/build-festival-lineups.mjs).
//
// Run:
//   node scripts/import-festival.mjs scripts/festivals/m3f-2026.json --dry-run
//   node scripts/import-festival.mjs scripts/festivals/*.json
//
// Re-running is safe and is the intended way to correct a lineup: ids are
// the file's id plus the artist's slug, so a second run updates rows in
// place. It does not delete rows for artists removed from a file - do that
// by hand if a set is cancelled.
//
// A lineup file:
//   {
//     "id": "somefest-2027",           prefixes every show id; names the photo folder
//     "name": "Somefest 2027",
//     "venue": "Somefest",             what people will type to find it
//     "city": "...", "state": "..",
//     "lat": 0, "lng": 0,              set them: a row without coordinates is
//                                      invisible to Near me (lib/geo.ts)
//     "emoji": "🎪",
//     "sources": ["https://..."],      where the day split came from
//     "days": [ { "isoDate": "2027-04-10", "artists": ["Artist One", ...] } ],
//     "pressPhotos": { "Artist One": "https://..." }    optional, see below
//   }
//
// Names, as billed: a b2b is one set under its billed name (search matches
// either half, and two rows would invent two sets). Set types ("DJ set",
// "presents Club NF") are left off, so the set sits with the artist's own
// tour dates. Check spellings against the catalogue: search is a raw ILIKE,
// so an accented name won't answer an unaccented query.
//
// pressPhotos is the last photo pass, for acts neither artist_images nor
// Ticketmaster has a photo of: festivals usually publish a press photo per
// act on their own site.

import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'

// Set per file by main() below.
let FESTIVAL = null
let DAYS = []
let PRESS_PHOTOS = {}
let ID_PREFIX = ''
let PHOTO_FOLDER = ''

function loadLineup(file) {
  const lineup = JSON.parse(fs.readFileSync(file, 'utf8'))
  const missing = ['id', 'venue', 'city', 'state'].filter(key => !lineup[key])
  if (missing.length > 0) throw new Error(`${file}: missing ${missing.join(', ')}`)
  if (!Array.isArray(lineup.days) || lineup.days.length === 0) throw new Error(`${file}: no days`)
  for (const day of lineup.days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day.isoDate ?? '')) throw new Error(`${file}: bad isoDate ${day.isoDate}`)
  }
  if (lineup.lat == null || lineup.lng == null) console.warn(`${file}: no lat/lng, so Near me won't find these sets`)
  FESTIVAL = { emoji: '🎪', lat: null, lng: null, ...lineup }
  DAYS = lineup.days
  PRESS_PHOTOS = lineup.pressPhotos ?? {}
  ID_PREFIX = `${lineup.id}-`
  PHOTO_FOLDER = lineup.id
}

// prunePastShows() deletes everything more than a year old except
// source = 'user' - the one value it skips. These
// rows cannot be re-fetched from anywhere if they go, so they take that
// value. Changing it to something like 'festival' means widening the
// .neq('source', 'user') filter in lib/shows/repository.ts first.
const SOURCE = 'user'


// ── Env ──────────────────────────────────────────────────────────────────────

function readEnvLocal() {
  const file = path.join(process.cwd(), '.env.local')
  if (!fs.existsSync(file)) return {}
  return Object.fromEntries(
    fs.readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(line => line.includes('=') && !line.trimStart().startsWith('#'))
      .map(line => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
  )
}

const env    = { ...readEnvLocal(), ...process.env }
const dryRun = process.argv.includes('--dry-run')

const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL
const ANON_KEY     = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const SERVICE_KEY  = env.SUPABASE_SERVICE_ROLE_KEY
const TM_KEY       = env.TICKETMASTER_API_KEY

const files = process.argv.slice(2).filter(arg => !arg.startsWith('--'))
if (files.length === 0) {
  console.error('Name one or more lineup files, e.g. scripts/festivals/m3f-2026.json')
  process.exit(1)
}
if (!SUPABASE_URL || !ANON_KEY) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required.')
  process.exit(1)
}
if (!dryRun && !SERVICE_KEY) {
  console.error('SUPABASE_SERVICE_ROLE_KEY is required to write. Add it to .env.local, or pass --dry-run.')
  process.exit(1)
}

const read  = createClient(SUPABASE_URL, ANON_KEY)
const write = SERVICE_KEY ? createClient(SUPABASE_URL, SERVICE_KEY) : null

// ── Helpers (small copies of the app's, so this stays a standalone script) ───

// lib/nameKey.ts
function nameKey(name) {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function slugify(name) {
  return nameKey(name).replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

// lib/ticketmaster.ts pickImage: ~10 crops of one photo come back; prefer the
// less-wide ones around 600px, and never Ticketmaster's generic fallback art.
const PREFERRED_RATIOS = ['3_2', '4_3', '1_1']

function pickImage(images) {
  const real = (images ?? []).filter(img => img.url && !img.fallback)
  if (real.length === 0) return null
  const scored = real.map(img => ({
    url: img.url,
    rank: PREFERRED_RATIOS.indexOf(img.ratio ?? ''),
    delta: Math.abs((img.width ?? 0) - 600),
  }))
  scored.sort((a, b) =>
    (a.rank < 0 ? 99 : a.rank) - (b.rank < 0 ? 99 : b.rank) || a.delta - b.delta)
  return scored[0].url
}

// lib/ticketmaster.ts lookupArtistImage. Exact name match only - the top
// result for a short name is often a different act, and a wrong photo is
// worse than the placeholder.
async function lookupArtistImage(name) {
  const params = new URLSearchParams({
    apikey: TM_KEY, keyword: name, classificationName: 'music', size: '10',
  })
  const res = await fetch(`https://app.ticketmaster.com/discovery/v2/attractions.json?${params}`)
  if (!res.ok) throw new Error(`attraction search for ${name} failed (${res.status})`)
  const data = await res.json()
  const key = nameKey(name)
  const match = (data._embedded?.attractions ?? []).find(a => nameKey(a.name) === key && pickImage(a.images))
  return match ? pickImage(match.images) : null
}

// A b2b is billed as one act and no attraction is named that way, so the
// exact match above can never hit. Fall back to the artists either side of
// the "b2b" - it is the same photo either way, and it is one of the two
// people who actually played.
function lookupNames(name) {
  const parts = name.split(/\s+b2b\s+/i)
  return parts.length > 1 ? [name, ...parts] : [name]
}

async function lookupSetImage(name) {
  for (const candidate of lookupNames(name)) {
    const url = await lookupArtistImage(candidate)
    if (url) return url
    await sleep(REQUEST_SPACING_MS)
  }
  return null
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// The nightly sync's own spacing, so this can't contribute to a rate limit.
const REQUEST_SPACING_MS = 250

// ── Photos ───────────────────────────────────────────────────────────────────
// Three passes, cheapest first. public.artist_images is the library the
// nightly sync has already built from Ticketmaster, so most well-known acts
// are answered without a request. The misses go to Ticketmaster's attraction
// search, and whatever is still blank after that comes from PRESS_PHOTOS.
// Everything found upstream is written back to artist_images, so the next
// festival import - and every screen that shows a logged set - gets it for
// free.

// Press photos are copied into our own storage rather than hotlinked, so a
// set's photo doesn't depend on the festival's server, or on it keeping a
// past edition's uploads. Public read; only the service role writes, the
// same arrangement as public.artist_images itself.
const PHOTO_BUCKET = 'artist-photos'
const PHOTO_EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

async function ensurePhotoBucket() {
  const { error } = await write.storage.getBucket(PHOTO_BUCKET)
  if (!error) return
  const { error: createError } = await write.storage.createBucket(PHOTO_BUCKET, {
    public: true,
    fileSizeLimit: '2MB',
    allowedMimeTypes: Object.keys(PHOTO_EXTENSIONS),
  })
  if (createError) throw new Error(`creating the ${PHOTO_BUCKET} bucket failed: ${createError.message}`)
}

async function copyPhoto(name, sourceUrl) {
  const res = await fetch(sourceUrl)
  if (!res.ok) throw new Error(`downloading ${sourceUrl} failed (${res.status})`)
  const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim()
  const extension = PHOTO_EXTENSIONS[contentType]
  if (!extension) throw new Error(`${sourceUrl} is ${contentType || 'untyped'}, not a photo`)

  const objectPath = `${PHOTO_FOLDER}/${slugify(name)}.${extension}`
  const { error } = await write.storage.from(PHOTO_BUCKET)
    .upload(objectPath, Buffer.from(await res.arrayBuffer()), { contentType, upsert: true })
  if (error) throw new Error(`uploading ${objectPath} failed: ${error.message}`)
  return write.storage.from(PHOTO_BUCKET).getPublicUrl(objectPath).data.publicUrl
}

// On --dry-run this only lists the photos; nothing is copied.
async function pressPhotoPass(names, byKey) {
  const photos = new Map(Object.entries(PRESS_PHOTOS).map(([name, url]) => [nameKey(name), url]))
  if (photos.size === 0) return []
  if (!dryRun) await ensurePhotoBucket()

  const found = []
  for (const name of names) {
    const sourceUrl = lookupNames(name).map(n => photos.get(nameKey(n))).find(Boolean)
    if (!sourceUrl) continue
    try {
      const url = dryRun ? sourceUrl : await copyPhoto(name, sourceUrl)
      byKey.set(nameKey(name), url)
      found.push({ artist_key: nameKey(name), artist_name: name, image_url: url, source: 'festival' })
    } catch (err) {
      console.warn(`  ! ${name}: ${err.message}`)
    }
    await sleep(REQUEST_SPACING_MS)
  }
  console.log(`photos: ${found.length} from PRESS_PHOTOS${dryRun ? ' (found, not copied)' : ', copied to storage'}`)
  return found
}

async function resolvePhotos(names) {
  const keys = Array.from(new Set(names.map(nameKey)))

  const { data, error } = await read
    .from('artist_images')
    .select('artist_key, image_url')
    .in('artist_key', keys)
    .not('image_url', 'is', null)
  if (error) throw new Error(`artist_images lookup failed: ${error.message}`)

  const byKey = new Map((data ?? []).map(row => [row.artist_key, row.image_url]))
  const fromLibrary = byKey.size
  const missing = names.filter(name => !byKey.has(nameKey(name)))

  console.log(`photos: ${fromLibrary} already in artist_images, ${missing.length} to look up`)

  const discovered = []
  if (TM_KEY) {
    for (const name of missing) {
      try {
        const url = await lookupSetImage(name)
        if (url) {
          byKey.set(nameKey(name), url)
          discovered.push({ artist_key: nameKey(name), artist_name: name, image_url: url, source: 'ticketmaster' })
        }
      } catch (err) {
        // A lookup that fails is a missing photo, not a failed import.
        console.warn(`  ! ${name}: ${err.message}`)
      }
      await sleep(REQUEST_SPACING_MS)
    }
    console.log(`photos: ${discovered.length} found on Ticketmaster`)
  } else {
    console.log('photos: no TICKETMASTER_API_KEY, skipping the Ticketmaster pass')
  }

  const blank = missing.filter(name => !byKey.has(nameKey(name)))
  if (blank.length > 0) discovered.push(...await pressPhotoPass(blank, byKey))
  console.log(`photos: ${missing.length - discovered.length} left blank`)

  return { byKey, discovered }
}

// ── Rows ─────────────────────────────────────────────────────────────────────

function buildRows(byKey) {
  const now = new Date().toISOString()
  const rows = []

  // An act billed on two days (a main-stage set and a DJ set, say) is two
  // sets: each takes its date in its id. Everyone else's id is just the slug.
  const days = new Map()
  for (const { artists } of DAYS) for (const a of artists) days.set(slugify(a), (days.get(slugify(a)) ?? 0) + 1)

  for (const { isoDate, artists } of DAYS) {
    for (const artist of artists) {
      const slug = slugify(artist)
      rows.push({
        id:           ID_PREFIX + slug + (days.get(slug) > 1 ? `-${isoDate}` : ''),
        source:       SOURCE,
        artist,
        support:      null,
        venue:        FESTIVAL.venue,
        city:         FESTIVAL.city,
        state:        FESTIVAL.state,
        show_date:    isoDate,
        lat:          FESTIVAL.lat,
        lng:          FESTIVAL.lng,
        emoji:        FESTIVAL.emoji,
        // Nothing synced these, so there is no SYNC_CITIES entry to name.
        metro:        null,
        image_url:    byKey.get(nameKey(artist)) ?? null,
        last_seen_at: now,
      })
    }
  }

  const ids = new Set()
  for (const row of rows) {
    if (ids.has(row.id)) throw new Error(`two sets slugify to ${row.id}; give one a distinct id`)
    ids.add(row.id)
  }

  return rows
}

// ── Run ──────────────────────────────────────────────────────────────────────

async function importLineup() {
  const names = DAYS.flatMap(d => d.artists)
  console.log(`${names.length} sets: ${DAYS.map(d => `${d.artists.length} on ${d.isoDate}`).join(', ')}`)

  const { byKey, discovered } = await resolvePhotos(names)
  const rows = buildRows(byKey)

  const withPhoto = rows.filter(r => r.image_url).length
  console.log(`rows: ${rows.length}, ${withPhoto} with a photo, ${rows.length - withPhoto} without`)

  if (dryRun) {
    console.log('\n--dry-run, nothing written. Sample, the first set of each day:')
    for (const { isoDate } of DAYS) {
      const row = rows.find(r => r.show_date === isoDate)
      if (row) console.log('  ' + JSON.stringify({ ...row, image_url: row.image_url ? '<url>' : null }))
    }
    console.log('\nWithout a photo: ' + rows.filter(r => !r.image_url).map(r => r.artist).join(', '))
    return
  }

  const { error: showsError } = await write.from('shows').upsert(rows, { onConflict: 'id' })
  if (showsError) throw new Error(`shows upsert failed: ${showsError.message}`)
  console.log(`upserted ${rows.length} shows`)

  if (discovered.length > 0) {
    const { error: imagesError } = await write
      .from('artist_images')
      .upsert(discovered.map(d => ({ ...d, checked_at: new Date().toISOString() })),
        { onConflict: 'artist_key' })
    // The photos are already on the shows rows; failing to cache them is not
    // worth failing the import over.
    if (imagesError) console.warn(`artist_images upsert failed: ${imagesError.message}`)
    else console.log(`cached ${discovered.length} artist photos`)
  }
}

async function main() {
  for (const file of files) {
    loadLineup(file)
    console.log(`
== ${FESTIVAL.name ?? FESTIVAL.id} (${file})`)
    await importLineup()
  }
}

main().catch(err => { console.error(err); process.exit(1) })

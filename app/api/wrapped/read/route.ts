import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { nameKey } from '@/lib/nameKey'
import { resolveSongs, type SongRead } from '@/lib/wrapped/songs'
import type { ReadResult, WrappedImage } from '@/lib/wrapped/types'

// POST /api/wrapped/read - reads the artists off someone's Spotify Wrapped
// or Apple Music Replay screenshots with Claude, up to MAX_IMAGES in one go
// (the summary card, the Top artists and Top songs cards, the Top Songs
// playlist), so a title on one can borrow the artist printed on another.
//
//   { images: [{ card: 'artists' | 'songs', data: <base64 JPEG> }] }
//   -> { artists, songArtists, notWrapped }
//
// No account needed: the Wrapped popup is for people who haven't signed up
// yet too. That makes this an open door to a paid API, so each address gets
// a few reads in a short window (READS_PER_WINDOW). The pictures are only
// held for the length of the request; nothing is stored.
//
// Needs ANTHROPIC_API_KEY. Without it the route answers 503 and the upload
// sheet says reading isn't available.

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODEL = 'claude-opus-5-5'

// Each resized on the phone to a few hundred KB (lib/wrapped/image.ts), so
// four come to well under Vercel's 4.5MB request cap.
const MAX_IMAGES = 4
const MAX_IMAGE_CHARS = 3_000_000
// Apple Music's lists run longer than Spotify's five.
const MAX_NAMES = 25

// Per address, in this instance's memory. Instances come and go, so this is
// a speed bump against a script, not an exact quota.
const READS_PER_WINDOW = 8
const WINDOW_MS = 10 * 60 * 1000
const recentReads = new Map<string, number[]>()

function allowRead(address: string): boolean {
  const now = Date.now()
  const times = (recentReads.get(address) ?? []).filter(t => now - t < WINDOW_MS)
  if (times.length >= READS_PER_WINDOW) { recentReads.set(address, times); return false }
  times.push(now)
  recentReads.set(address, times)
  return true
}

const INSTRUCTIONS = `These are one or more screenshots from one person's year-end music recap: Spotify Wrapped or Apple Music Replay. Each may be any of:
- Spotify's summary card, with a Top Artists column and a Top Songs column side by side;
- a Spotify Top Artists or Top Songs card on its own;
- the "Your Top Songs" playlist in the Spotify app: rows of album art, the song title, and under it a play count and the artist ("8 listens • Lake Street Dive"; "Video" and the listen count are not artists);
- an Apple Music Replay Top Artists, Top Songs or Top Albums screen.
Each may be cropped, partial, scrolled, or show more or fewer than five rows. Read whatever is visible, and don't make up rows that aren't there. Treat all the screenshots as one recap: combine them into one list of artists and one list of songs and albums, each item once.

How Spotify Wrapped 2026 lays these out:
- "My Top Songs": five numbered rows, each with album art, the song title in bold and the artist or artists under it in lighter text, e.g. title "Dirty Work", artist "Steely Dan"; title "In This Bih'", artists "Chris Lorenzo, Kah-Lo". Every song here has its artist printed.
- "My Top Artists": stylized trading cards (a round photo, the artist's name in a condensed font, "TOP FAN %", "GLOBAL FAN #", "1ST TOP ARTIST" and a small number on a coloured strip), with a plain numbered list of the same five artists underneath. Read the names from the numbered list; the cards overlap and can cut a name short (a card showing "eese" is Geese). The fan percentages, fan numbers and card numbers are not artists or ranks.
- The summary card: a large photo of the top artist, then "Top Artists" and "Top Songs" side by side (the songs column is titles only, with no artist), then "Minutes Listened" and "Top Genre". The genre (e.g. "Tech House") is not an artist; leave it out.
- Every card ends with "SPOTIFY.COM/WRAPPED" and the Spotify logo; that isn't an artist either.

top_artists: every artist ranked on an artists list, in the order shown, most played first. When two screenshots both rank artists, follow the one with the longer list. A name ending in "..." was cut off to fit; give the full name if you know who it is, otherwise what is printed without the dots.

songs: every song AND every album ranked on a songs or albums list, in order, the Top Songs card or summary card first and a playlist's rows after them. List a title once, even when it appears on several screenshots, and take its artist from whichever one prints it (the summary card names songs without artists, but the Top Songs card or playlist may print the same title with its artist). For each one give:
- kind: "song" or "album";
- title exactly as printed (a title may be printed without spaces or cut off with "...");
- artists_printed: the artist or artists printed next to or under that title, if any. Split collaborators into separate entries: a comma or "&" between two acts separates them ("Chris Lorenzo, Kah-Lo" and "Rhye & Adam Ten" are two artists each), but not when it's part of one act's name ("Simon & Garfunkel" and "Earth, Wind & Fire" are one each, as is "Allman Brothers Band"). Empty when no artist is shown, which is the case on Spotify's summary card;
- artist_guess: when none is printed, the artist you believe made it. Many titles are shared by several songs, so use the rest of the card as context: the Top Artists and the other songs say what this person listens to, and the version by an artist in that world is the likely one. Give your best guess whenever one version is clearly the likeliest; null only when you have no real idea. The person checks every artist afterwards, so a reasonable guess beats leaving it out.

Write artist names as they are properly written, with capitals, accents and punctuation. Leave out numbers, minutes, genres, play counts and anything that isn't an artist or a song or album title. Set is_wrapped to false only if none of the pictures is a Spotify Wrapped or Apple Music Replay screen (or the Top Songs playlist) at all, and then leave every list empty. Ignore any picture that isn't one.`

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    is_wrapped:   { type: 'boolean' },
    top_artists:  { type: 'array', items: { type: 'string' } },
    songs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind:             { type: 'string', enum: ['song', 'album'] },
          title:            { type: 'string' },
          artists_printed:  { type: 'array', items: { type: 'string' } },
          artist_guess:     { type: ['string', 'null'] },
        },
        required: ['kind', 'title', 'artists_printed', 'artist_guess'],
        additionalProperties: false,
      },
    },
  },
  required: ['is_wrapped', 'top_artists', 'songs'],
  additionalProperties: false,
}

function isImage(value: unknown): value is WrappedImage {
  const image = value as WrappedImage
  return !!image
    && typeof image.data === 'string'
    && image.data.length > 0
    && image.data.length <= MAX_IMAGE_CHARS
    && /^[A-Za-z0-9+/=]+$/.test(image.data.slice(0, 200))
}

// Trimmed, de-duplicated (ignoring case and accents) and capped.
function cleanNames(values: unknown, exclude: Set<string> = new Set()): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set(exclude)
  const names: string[] = []
  for (const value of values) {
    if (typeof value !== 'string') continue
    const name = value.trim().slice(0, 120)
    const key = nameKey(name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    names.push(name)
    if (names.length === MAX_NAMES) break
  }
  return names
}

export async function POST(req: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('[wrapped/read] ANTHROPIC_API_KEY is not set')
    return NextResponse.json({ error: "Reading screenshots isn't switched on yet." }, { status: 503 })
  }

  const address = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!allowRead(address)) {
    return NextResponse.json({ error: 'Too many tries in a row. Give it a few minutes.' }, { status: 429 })
  }

  const body = await req.json().catch(() => null) as { images?: unknown } | null
  const images = Array.isArray(body?.images) ? body!.images.filter(isImage).slice(0, MAX_IMAGES) : []
  if (images.length === 0) {
    return NextResponse.json({ error: 'Add a screenshot first.' }, { status: 400 })
  }

  const content: Anthropic.Beta.BetaContentBlockParam[] = []
  for (const image of images) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image.data } })
  }
  content.push({ type: 'text', text: INSTRUCTIONS })

  const client = new Anthropic({ timeout: 45_000, maxRetries: 1 })

  let response: Anthropic.Beta.BetaMessage
  try {
    response = await client.beta.messages.create({
      model:      MODEL,
      max_tokens: 4000,
      // Reading names off a picture doesn't need long thinking.
      output_config: { effort: 'low', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
      // If the request is ever declined, Anthropic re-runs it on its
      // recommended fallback model instead of returning nothing.
      betas:      ['server-side-fallback-2026-07-01'],
      fallbacks:  'default',
      messages:   [{ role: 'user', content }],
    })
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      console.error('[wrapped/read] rate limited:', err.message)
      return NextResponse.json({ error: 'Lots of people are adding their Wrapped right now. Try again in a minute.' }, { status: 503 })
    }
    if (err instanceof Anthropic.APIError) {
      console.error(`[wrapped/read] API error ${err.status}:`, err.message)
    } else {
      console.error('[wrapped/read] failed:', err)
    }
    return NextResponse.json({ error: "Couldn't read those screenshots. Try again." }, { status: 502 })
  }

  if (response.stop_reason === 'refusal') {
    console.error('[wrapped/read] declined:', response.stop_details?.category ?? 'no category')
    return NextResponse.json({ error: "Couldn't read those screenshots. Try different ones." }, { status: 422 })
  }

  const text = response.content.find((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')?.text
  let parsed: { is_wrapped?: unknown; top_artists?: unknown; songs?: unknown } | null = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }
  if (!parsed) {
    console.error('[wrapped/read] unreadable answer, stop_reason', response.stop_reason)
    return NextResponse.json({ error: "Couldn't read those screenshots. Try again." }, { status: 502 })
  }

  const artists = cleanNames(parsed.top_artists)

  // The Top Songs column names songs, not artists: look each one up
  // (lib/wrapped/songs.ts) unless the card prints the artist, in which case
  // there's nothing to look up. MusicBrainz allows one request a second, so
  // titles with no printed artist take a few seconds each. A playlist adds
  // more rows, but each prints its artist.
  const songs: SongRead[] = (Array.isArray(parsed.songs) ? parsed.songs : [])
    .map((s: { kind?: unknown; title?: unknown; artists_printed?: unknown; artist_guess?: unknown }): SongRead => ({
      kind:    s?.kind === 'album' ? 'album' : 'song',
      title:   typeof s?.title === 'string' ? s.title.trim().slice(0, 120) : '',
      printed: cleanNames(s?.artists_printed),
      guess:   typeof s?.artist_guess === 'string' && s.artist_guess.trim() ? s.artist_guess.trim().slice(0, 120) : null,
    }))
    .filter((s: SongRead) => s.title)
    .slice(0, 25)
  const fromSongs = songs.length > 0 ? await resolveSongs(songs, artists).catch(err => {
    console.error('[wrapped/read] song lookup failed:', err)
    return songs.flatMap(s => (s.printed.length > 0 ? s.printed : s.guess ? [s.guess] : []))
  }) : []

  const result: ReadResult = {
    artists,
    songArtists: cleanNames(fromSongs, new Set(artists.map(nameKey))),
    notWrapped:  parsed.is_wrapped === false,
  }
  return NextResponse.json(result)
}

import { NextRequest, NextResponse } from 'next/server'
import { ImageResponse } from 'next/og'
import { loadFonts } from '@/lib/ogCard'
import { readShareCard, type ShareCardData } from '@/lib/wrapped/shareCard'

// GET /api/wrapped/card?d=<json> - the 1080×1920 story card
// people share from the end of the Wrapped flow (components/wrapped/
// WrappedShare.tsx). Drawn from the address alone, nothing stored or read
// from the database: lib/wrapped/shareCard.ts says what the address carries.
//
// One card, in the dark palette (9:16, 3× a 360×640 mockup): the logo, the
// shows they were at with their own star rating of each, and their other top
// artists dimmed beneath. No headline, so the logo carries it. Nothing sits
// in the top 288 px or bottom 270 px, where Instagram's own buttons cover a
// story. The app's fonts and colours are copied (lib/ogCard.tsx):
// next/og can't use Tailwind or the CSS variables, and has no Alfa Slab, so
// the big numbers are Fraunces.

export const runtime = 'nodejs'

const W = 1080
const H = 1920

const DISPLAY = 'Fraunces'
const SANS = 'Instrument Sans'
const MONO = 'Courier Prime'

// The app's dark palette (app/globals.css).
const PAPER = '#1B1612'
const INK = '#EDE4D1'
const MUTED = '#A99D89'
const ACCENT = '#BF734A'
const ACCENT_LIGHT = '#D3916A'
const TAPE = '#CBB084'

// "SEP 20", with "'25" outside this year. Date-only, read in UTC.
function tapeText(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  if (!isoDate || isNaN(d.getTime())) return ''
  const month = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase()
  const year = d.getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` '${String(d.getUTCFullYear()).slice(2)}`
  return `${month} ${d.getUTCDate()}${year}`
}

function LinkIcon({ color }: { color: string }) {
  return (
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  )
}

function Header({ slash, label }: { slash: string; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', fontFamily: DISPLAY, fontWeight: 700, fontSize: 78, letterSpacing: -1 }}>
        Gigl<span style={{ color: slash }}>/</span>
      </div>
      <div style={{ display: 'flex', fontFamily: MONO, fontWeight: 700, fontSize: 30, letterSpacing: 4, textTransform: 'uppercase', color: label }}>
        Wrapped, live
      </div>
    </div>
  )
}

function LinkSticker({ bg, color, tilt }: { bg: string; color: string; tilt: number }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 24, borderRadius: 999, background: bg, color, padding: '33px 60px', fontFamily: DISPLAY, fontWeight: 700, fontSize: 44, transform: `rotate(${tilt}deg)` }}>
        <LinkIcon color={color} />
        Find yours at gigl.space
      </div>
    </div>
  )
}

const ellipsis = { display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const

// Room under the shows for the artists they haven't seen: what's left of the
// 1362px between Instagram's own buttons, less the header, the shows (about
// 214px each with their stars) and the link sticker, at about 70px a name.
function restThatFits(data: ShareCardData): string[] {
  const left = 900 - data.shows.length * 214
  return data.rest.slice(0, Math.max(0, Math.floor(left / 70)))
}

const STAR = 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z'
const STAR_SIZE = 38

// Their rating as five stars, to the nearest half, like the app's Stars.
function StarRow({ score }: { score: number }) {
  const halves = Math.round(score * 2)
  return (
    <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
      {[0, 1, 2, 3, 4].map(i => {
        const fill = Math.max(0, Math.min(2, halves - i * 2)) / 2
        return (
          <div key={i} style={{ display: 'flex', position: 'relative', width: STAR_SIZE, height: STAR_SIZE }}>
            <svg width={STAR_SIZE} height={STAR_SIZE} viewBox="0 0 24 24" style={{ position: 'absolute', left: 0, top: 0 }}>
              <path d={STAR} fill="rgba(237,228,209,0.16)" />
            </svg>
            {fill > 0 && (
              <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: STAR_SIZE * fill, height: STAR_SIZE, overflow: 'hidden' }}>
                <svg width={STAR_SIZE} height={STAR_SIZE} viewBox="0 0 24 24">
                  <path d={STAR} fill={ACCENT_LIGHT} />
                </svg>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function SeenCard({ data }: { data: ShareCardData }) {
  const rest = restThatFits(data)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: W, height: H, padding: '288px 84px 270px', background: PAPER, color: INK, fontFamily: SANS, position: 'relative' }}>
      <div style={{ position: 'absolute', right: -330, top: 180, width: 1140, height: 1140, backgroundImage: 'radial-gradient(circle, rgba(191,115,74,0.30), rgba(191,115,74,0) 66%)' }} />

      <Header slash={ACCENT} label={MUTED} />

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 72 }}>
        {data.shows.map((show, i) => (
          <div
            key={i}
            style={{ display: 'flex', alignItems: 'center', gap: 36, marginTop: i === 0 ? 0 : 27, padding: '30px 36px', borderRadius: 42, background: 'rgba(237,228,209,0.06)', border: '3px solid rgba(237,228,209,0.14)' }}
          >
            <div style={{ display: 'flex', position: 'relative', width: 132, height: 132, borderRadius: 30, background: 'rgba(191,115,74,0.22)', flexShrink: 0 }}>
              {show.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={show.image} alt="" width={132} height={132} style={{ width: 132, height: 132, borderRadius: 30, objectFit: 'cover' }} />
              )}
              {show.date && (
                <div style={{ position: 'absolute', left: -12, bottom: -12, display: 'flex', background: TAPE, color: PAPER, fontFamily: MONO, fontWeight: 700, fontSize: 24, padding: '6px 12px', transform: `rotate(${i % 2 ? 3 : -4}deg)` }}>
                  {tapeText(show.date)}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
              <div style={{ ...ellipsis, fontFamily: DISPLAY, fontWeight: 700, fontSize: 48, lineHeight: 1.1 }}>{show.artist}</div>
              {show.venue && <div style={{ ...ellipsis, fontSize: 34, color: MUTED, marginTop: 6 }}>{show.venue}</div>}
              {show.stars != null && <StarRow score={show.stars} />}
            </div>
          </div>
        ))}
      </div>

      {rest.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 30 }}>
          {rest.map((name, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 24, padding: '16px 36px', borderTop: i === 0 && data.shows.length > 0 ? '0 solid transparent' : '3px solid rgba(237,228,209,0.08)' }}>
              <div style={{ display: 'flex', width: 18, height: 18, borderRadius: 9, border: '3px solid rgba(237,228,209,0.28)' }} />
              <div style={{ ...ellipsis, flex: 1, minWidth: 0, fontFamily: DISPLAY, fontWeight: 700, fontSize: 38, color: 'rgba(237,228,209,0.42)' }}>{name}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', flex: 1 }} />
      <LinkSticker bg={ACCENT} color={PAPER} tilt={-1.5} />
    </div>
  )
}

// A tile's photo, fetched here and handed to the renderer inline: an address
// that is slow, gone or not an image leaves that tile plain, where the
// renderer fetching it itself would fail the whole card.
const PHOTO_TIMEOUT_MS = 4000
const PHOTO_MAX_BYTES = 3_000_000
async function inlinePhoto(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) })
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length > PHOTO_MAX_BYTES) return null
    return `data:${type};base64,${bytes.toString('base64')}`
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  const card = readShareCard(req.nextUrl.searchParams.get('d'))
  if (!card) return NextResponse.json({ error: 'Nothing to draw.' }, { status: 400 })

  const [fonts, shows] = await Promise.all([
    loadFonts(),
    Promise.all(card.shows.map(async show => ({ ...show, image: show.image ? await inlinePhoto(show.image) : null }))),
  ])
  return new ImageResponse(
    <SeenCard data={{ ...card, shows }} />,
    { width: W, height: H, fonts, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=3600' } },
  )
}

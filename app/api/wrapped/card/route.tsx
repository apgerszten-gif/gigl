import { NextRequest, NextResponse } from 'next/server'
import { ImageResponse } from 'next/og'
import { loadFonts } from '@/lib/ogCard'
import { readShareCard, type ShareCardData, type ShareCardKind } from '@/lib/wrapped/shareCard'

// GET /api/wrapped/card?kind=seen|top&d=<json> - the 1080×1920 story card
// people share from the end of the Wrapped flow (components/wrapped/
// WrappedShare.tsx). Drawn from the address alone, nothing stored or read
// from the database: lib/wrapped/shareCard.ts says what the address carries.
//
// Two cards, both drawn as the mockup was (9:16, 3× its 360×640): "seen" is
// the shows they were at, dark; "top" is their top artists, in clay. Nothing
// sits in the top 288 px or bottom 270 px, where Instagram's own buttons
// cover a story. The app's fonts and colours are copied (lib/ogCard.tsx):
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
// 1362px between Instagram's own buttons, less the header, the big number,
// the shows (about 187px each) and the link sticker, at about 70px a name.
function restThatFits(data: ShareCardData): string[] {
  const left = 790 - data.shows.length * 187
  return data.rest.slice(0, Math.max(0, Math.floor(left / 70)))
}

function SeenCard({ data }: { data: ShareCardData }) {
  const rest = restThatFits(data)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: W, height: H, padding: '288px 84px 270px', background: PAPER, color: INK, fontFamily: SANS, position: 'relative' }}>
      <div style={{ position: 'absolute', right: -330, top: 180, width: 1140, height: 1140, backgroundImage: 'radial-gradient(circle, rgba(191,115,74,0.30), rgba(191,115,74,0) 66%)' }} />

      <Header slash={ACCENT} label={MUTED} />

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 36, marginTop: 66 }}>
        <div style={{ display: 'flex', fontFamily: DISPLAY, fontWeight: 700, fontSize: 228, lineHeight: 0.8, color: ACCENT }}>{data.total}</div>
        <div style={{ display: 'flex', flexDirection: 'column', fontFamily: DISPLAY, fontWeight: 700, fontSize: 75, lineHeight: 1.05, letterSpacing: -1.2 }}>
          <div style={{ display: 'flex' }}>of my top artists.</div>
          <div style={{ display: 'flex', fontStyle: 'italic', fontWeight: 400, color: ACCENT_LIGHT }}>Seen live.</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 72 }}>
        {data.shows.map((show, i) => (
          <div
            key={i}
            style={{ display: 'flex', alignItems: 'center', gap: 36, marginTop: i === 0 ? 0 : 27, padding: '30px 36px', borderRadius: 42, background: 'rgba(237,228,209,0.06)', border: '3px solid rgba(237,228,209,0.14)' }}
          >
            <div style={{ display: 'flex', position: 'relative', width: 132, height: 132, borderRadius: 30, background: 'rgba(191,115,74,0.22)', flexShrink: 0 }}>
              {show.date && (
                <div style={{ position: 'absolute', left: -12, bottom: -12, display: 'flex', background: TAPE, color: PAPER, fontFamily: MONO, fontWeight: 700, fontSize: 24, padding: '6px 12px', transform: `rotate(${i % 2 ? 3 : -4}deg)` }}>
                  {tapeText(show.date)}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
              <div style={{ ...ellipsis, fontFamily: DISPLAY, fontWeight: 700, fontSize: 48, lineHeight: 1.1 }}>{show.artist}</div>
              {show.venue && <div style={{ ...ellipsis, fontSize: 34, color: MUTED, marginTop: 6 }}>{show.venue}</div>}
            </div>
            {show.rank != null && (
              <div style={{ display: 'flex', fontFamily: MONO, fontWeight: 700, fontSize: 30, color: ACCENT }}>#{show.rank}</div>
            )}
          </div>
        ))}
      </div>

      {rest.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 30 }}>
          {rest.map((name, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 24, padding: '16px 36px', borderTop: i === 0 ? '0 solid transparent' : '3px solid rgba(237,228,209,0.08)' }}>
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

function TopCard({ data }: { data: ShareCardData }) {
  const count = data.top.length
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: W, height: H, padding: '288px 84px 270px', background: ACCENT_LIGHT, color: PAPER, fontFamily: SANS, position: 'relative' }}>
      <Header slash={INK} label="rgba(27,22,18,0.7)" />

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 66, fontFamily: DISPLAY, fontWeight: 700, fontSize: 102, lineHeight: 1.02, letterSpacing: -2 }}>
        <div style={{ display: 'flex' }}>{count > 1 ? `My top ${count},` : 'My top artist,'}</div>
        <div style={{ display: 'flex', fontStyle: 'italic', fontWeight: 400 }}>now on stage.</div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 66 }}>
        {data.top.map((entry, i) => (
          <div
            key={i}
            style={{ display: 'flex', alignItems: 'center', gap: 36, padding: '33px 0', borderTop: '4.5px solid rgba(27,22,18,0.28)', borderBottom: i === count - 1 ? '4.5px solid rgba(27,22,18,0.28)' : '0 solid transparent' }}
          >
            <div style={{ display: 'flex', fontFamily: DISPLAY, fontWeight: 700, fontSize: 78, width: 78, lineHeight: 1 }}>{i + 1}</div>
            <div style={{ ...ellipsis, flex: 1, minWidth: 0, fontFamily: DISPLAY, fontWeight: 700, fontSize: 57, lineHeight: 1.05 }}>{entry.artist}</div>
            {entry.status === 'live' && (
              <div style={{ display: 'flex', background: PAPER, color: INK, fontSize: 32, padding: '12px 27px', borderRadius: 999 }}>Seen live</div>
            )}
            {entry.status === 'going' && (
              <div style={{ display: 'flex', border: `4.5px solid ${PAPER}`, fontSize: 32, padding: '9px 27px', borderRadius: 999 }}>Going</div>
            )}
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', flex: 1 }} />
      <LinkSticker bg={PAPER} color={INK} tilt={1.5} />
    </div>
  )
}

export async function GET(req: NextRequest) {
  const card = readShareCard(req.nextUrl.searchParams.get('kind'), req.nextUrl.searchParams.get('d'))
  if (!card) return NextResponse.json({ error: 'Nothing to draw.' }, { status: 400 })

  const fonts = await loadFonts()
  const kind: ShareCardKind = card.kind
  return new ImageResponse(
    kind === 'seen' ? <SeenCard data={card.data} /> : <TopCard data={card.data} />,
    { width: W, height: H, fonts, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=3600' } },
  )
}

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import { supabase } from '@/lib/supabase'
import type { Theme } from '@/lib/theme-setting'
import { LOGO_ASPECT, LOGO_DATA_URL } from '@/lib/logoData'

// The 1200×630 link preview for shared reviews and invites, drawn as the
// share sheet's review card (components/ShareReviewSheet.tsx) at link-preview
// size: a cream card on the paper page, the artist photo with its tan tape
// date, a Courier label, the artist in Fraunces, the place behind a
// dusty-rose pin, stars, the review as a pull quote, who they went with,
// and the wordmark. Colours follow the app's look (light or dark, the `theme` row in
// app_settings that /admin switches), so a link opens onto the page its
// preview showed. Nothing here can use Tailwind or the app's CSS variables,
// so the values below are app/globals.css's, copied.

const PALETTES = {
  light: {
    paper:       '#EDE3D0',
    cream:       '#FAF3E2',
    ink:         '#4A3528',
    inkMuted:    '#8B7560',
    accent:      '#B85827',
    accentLight: '#B85827',
    terra:       '#A8685A',
    tape:        '#CBB084',
    tapeInk:     '#4A3528',
    border:      'rgba(74, 53, 40, 0.22)',
    shadow:      '0 10px 28px rgba(74, 53, 40, 0.18)',
    halftone:    'rgba(74, 53, 40, 0.2)',
    tints:       ['rgba(168, 104, 90, 0.25)', 'rgba(184, 88, 39, 0.15)', 'rgba(74, 53, 40, 0.1)'],
  },
  dark: {
    paper:       '#1B1612',
    cream:       '#251E18',
    ink:         '#EDE4D1',
    inkMuted:    '#A99D89',
    accent:      '#BF734A',
    accentLight: '#D3916A',
    terra:       '#C08B7E',
    tape:        '#CBB084',
    tapeInk:     '#1B1612',
    border:      'rgba(237, 228, 209, 0.16)',
    shadow:      '0 10px 28px rgba(0, 0, 0, 0.5)',
    halftone:    'rgba(237, 228, 209, 0.18)',
    tints:       ['rgba(192, 139, 126, 0.25)', 'rgba(191, 115, 74, 0.15)', 'rgba(237, 228, 209, 0.1)'],
  },
} as const

type Palette = (typeof PALETTES)[Theme]

const W = 1200
const H = 630
const MARGIN = 44      // the paper around the card
const PHOTO = 380      // the artist photo's side
const TAPE_SIZE = 34   // the tape date's type
const BADGE = 132      // the artist bubble on a review's own photo

export interface OgCardContent {
  // A Courier label over the title ("Gertrude's take").
  label?:    string | null
  // Null draws the wordmark alone, for a link with nothing to show yet.
  title:     string | null
  place?:    string | null
  imageUrl?: string | null
  // A second, smaller picture in a round bubble on the photo's top-right
  // corner: the artist, when imageUrl is the review's own photo.
  badgeUrl?: string | null
  isoDate?:  string | null
  // Out of 5; null leaves the stars off, 'hidden' shows "?????".
  stars?:    number | 'hidden' | null
  quote?:    string | null
  // "with @mo and @mei": who the poster went with (lib/tags.ts).
  withLine?: string | null
  // Photos and first names of everyone going (an invite's preview).
  people?:   { name: string; avatarUrl: string | null }[]
}

// ── A review's own photo ─────────────────────────────────────────────────────

const SUPABASE_STORAGE = 'https://djjqrjljgwnvwwzbbevp.supabase.co/storage/v1/object/public/show-photos'
const MAX_PHOTO_BYTES = 2 * 1024 * 1024
const PHOTO_TIMEOUT_MS = 6000
const PHOTO_WIDTH = 1080   // one of the image optimizer's allowed widths

// A log's photo as a data URL the card can draw, or null when it can't be
// used. It is read through the site's own image optimizer (/_next/image),
// not straight from storage, for two reasons: next/og ignores a phone photo's
// EXIF rotation, so a portrait shot would be drawn on its side, and the
// optimizer turns it upright and shrinks it (a 3.5 MB photo comes back
// around 150 KB), which keeps the preview fast. Only PNG and JPEG can be
// drawn; anything else, a failed fetch or a slow one returns null, so the
// caller falls back to the artist photo and the preview is never lost.
export async function fetchOgPhoto(url: string | null | undefined, origin: string): Promise<string | null> {
  if (!url) return null
  const full = url.startsWith('http') ? url : `${SUPABASE_STORAGE}/${url}`
  try {
    const res = await fetch(`${origin}/_next/image?url=${encodeURIComponent(full)}&w=${PHOTO_WIDTH}&q=80`, {
      headers: { accept: 'image/jpeg' },
      signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
      cache: 'no-store',
    })
    if (!res.ok) return null
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (type !== 'image/jpeg' && type !== 'image/png') return null
    const bytes = await res.arrayBuffer()
    if (bytes.byteLength > MAX_PHOTO_BYTES) return null
    return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
  } catch {
    return null
  }
}

// ── Fonts ────────────────────────────────────────────────────────────────────

// Static cuts of the app's fonts (lib/og-fonts/README.md), read once per
// server instance. If they can't be read the card still draws, in next/og's
// default sans, rather than the link losing its preview.
const FONT_DIR = join(process.cwd(), 'lib', 'og-fonts')
const FONT_FILES = [
  { name: 'Fraunces',        file: 'Fraunces-Bold.ttf',          weight: 700, style: 'normal' },
  { name: 'Fraunces',        file: 'Fraunces-Italic.ttf',        weight: 400, style: 'italic' },
  { name: 'Instrument Sans', file: 'InstrumentSans-Regular.ttf', weight: 400, style: 'normal' },
  { name: 'Courier Prime',   file: 'CourierPrime-Bold.ttf',      weight: 700, style: 'normal' },
] as const

type Fonts = NonNullable<ConstructorParameters<typeof ImageResponse>[1]>['fonts']

let fontsLoading: Promise<Fonts> | null = null

export function loadFonts(): Promise<Fonts> {
  fontsLoading ??= Promise.all(FONT_FILES.map(async ({ file, ...font }) => {
    const bytes = await readFile(join(FONT_DIR, file))
    return { ...font, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
  })).catch(error => {
    console.error('[og] reading lib/og-fonts failed, drawing in the default font:', error)
    fontsLoading = null
    return undefined
  })
  return fontsLoading
}

const DISPLAY = 'Fraunces'
const SANS = 'Instrument Sans'
const MONO = 'Courier Prime'

// ── The app's look ───────────────────────────────────────────────────────────

// The look everyone is shown (lib/theme-setting.ts), read here because a
// preview is drawn by the server, not on the phone. Light, the app's
// default, when the row can't be read.
async function currentTheme(): Promise<Theme> {
  try {
    const { data, error } = await supabase.from('app_settings').select('value').eq('key', 'theme').maybeSingle()
    return !error && data?.value === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

// `?theme=` on the og routes, to check either look on a preview deployment.
export function themeParam(value: string | null): Theme | undefined {
  return value === 'light' || value === 'dark' ? value : undefined
}

// ── Pieces, drawn as components/ui.tsx draws them ────────────────────────────

// The tape date's typed text: "JUN 20", with "'25" after it outside this
// year. Date-only strings, so read in UTC to keep the day the show was on.
function tapeText(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`)
  if (isNaN(d.getTime())) return null
  const month = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase()
  const year = d.getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` '${String(d.getUTCFullYear()).slice(2)}`
  return `${month} ${d.getUTCDate()}${year}`
}

// The same placeholder tint ArtistPhoto picks for a name.
function tintFor(name: string, c: Palette): string {
  const sum = Array.from(name).reduce((total, ch) => total + ch.charCodeAt(0), 0)
  return c.tints[sum % c.tints.length]
}

const STAR_POINTS = '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'

// StarDisplay: five outlined stars, each filled left to right to the
// nearest eighth. Drawn, not typed: next/og's fonts have no ★, which is
// what printed the row of empty boxes.
function StarRow({ score, size, color }: { score: number; size: number; color: string }) {
  const rounded = Math.round(score * 8) / 8
  return (
    <div style={{ display: 'flex', gap: Math.round(size * 0.12) }}>
      {[0, 1, 2, 3, 4].map(i => {
        const fill = Math.max(0, Math.min(1, rounded - i))
        return (
          <div key={i} style={{ position: 'relative', display: 'flex', width: size, height: size }}>
            <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round">
              <polygon points={STAR_POINTS} />
            </svg>
            {fill > 0 && (
              <div style={{ position: 'absolute', top: 0, left: 0, display: 'flex', width: size * fill, height: size, overflow: 'hidden' }}>
                <svg width={size} height={size} viewBox="0 0 24 24" fill={color} stroke={color} strokeWidth="1.5" strokeLinejoin="round">
                  <polygon points={STAR_POINTS} />
                </svg>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// The .halftone dots ArtistPhoto's placeholder is printed with.
function Halftone({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} style={{ position: 'absolute', top: 0, left: 0 }}>
      <defs>
        <pattern id="halftone" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="7" cy="7" r="3" fill={color} />
        </pattern>
      </defs>
      <rect width={size} height={size} fill="url(#halftone)" />
    </svg>
  )
}

function PinIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  )
}

function MicIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.45 }}>
      <path d="m11 7.601-5.994 8.19a1 1 0 0 0 .1 1.298l.817.818a1 1 0 0 0 1.314.087L15.09 12" />
      <path d="M16.5 21.174C15.5 20.5 14.372 20 13 20c-2.058 0-3.928 2.356-6 2-2.072-.356-2.775-3.369-1.5-4.5" />
      <circle cx="16" cy="7" r="5" />
    </svg>
  )
}

// DateTag: the date typed in Courier on a strip of tan tape with torn ends,
// stuck across the photo's bottom-left corner. The tape is drawn as a
// polygon (the .tape-edge clip in globals.css) rather than clipped, since
// next/og's clip-path fights the photo's rounded clip. Courier is
// monospaced, 0.6em a character, so the strip is sized to its text.
function Tape({ text, c }: { text: string; c: Palette }) {
  const width = Math.ceil(text.length * TAPE_SIZE * 0.6) + 2 * 22
  const height = Math.round(TAPE_SIZE * 1.15) + 14
  const edge = [[0.04, 0], [0.96, 0.06], [1, 0.48], [0.97, 1], [0.03, 0.94], [0, 0.52]]
    .map(([x, y]) => `${(x * width).toFixed(1)},${(y * height).toFixed(1)}`).join(' ')
  return (
    <div style={{
      position: 'absolute', left: -26, bottom: -16, width, height, display: 'flex', alignItems: 'center', justifyContent: 'center',
      transform: 'rotate(-6deg)',
    }}>
      <svg width={width} height={height} style={{ position: 'absolute', top: 0, left: 0 }}>
        <polygon points={edge} fill={c.tape} />
      </svg>
      <div style={{ display: 'flex', fontFamily: MONO, fontWeight: 700, fontSize: TAPE_SIZE, lineHeight: 1, color: c.tapeInk, whiteSpace: 'nowrap', marginTop: 2 }}>
        {text}
      </div>
    </div>
  )
}

function Wordmark({ size, c, theme }: { size: number; c: Palette; theme: Theme }) {
  // The neon logo (lib/logoData.ts). `size` was a font size for the old text
  // wordmark; the logo is drawn about 1.8 times that tall. On the light look it
  // sits on a dark pill, as in the app (.logo-plate), since the glow washes out.
  const height = Math.round(size * 1.8)
  const logo = <img src={LOGO_DATA_URL} width={Math.round(height * LOGO_ASPECT)} height={height} />
  return theme === 'dark'
    ? <div style={{ display: 'flex' }}>{logo}</div>
    : <div style={{ display: 'flex', background: '#1B1612', borderRadius: 999, padding: `0 ${Math.round(height * 0.2)}px` }}>{logo}</div>
}

// ── The card ─────────────────────────────────────────────────────────────────

export async function ogCard(content: OgCardContent, options: { theme?: Theme } = {}): Promise<ImageResponse> {
  const [fonts, theme] = await Promise.all([loadFonts(), options.theme ?? currentTheme()])
  const c = PALETTES[theme]
  const tape = tapeText(content.isoDate)
  // A card with nothing but a title ("This invite has ended"), or nothing at
  // all (a review link whose log hasn't reached the server yet): the title
  // and the wordmark, centred.
  const bare = !content.place && !content.imageUrl && !tape && content.stars == null && !content.quote && !content.withLine && !content.people?.length
  const title = content.title ?? ''
  const titleSize = bare ? 64 : title.length > 34 ? 50 : title.length > 20 ? 60 : 74
  const quote = content.quote?.trim().replace(/\s+/g, ' ')

  return new ImageResponse(
    (
      <div style={{ position: 'relative', width: W, height: H, display: 'flex', background: c.paper, padding: MARGIN, fontFamily: SANS, color: c.ink }}>
        <div style={{
          flex: 1, display: 'flex', alignItems: 'center', gap: 56, padding: '0 56px',
          background: c.cream, border: `3px solid ${c.border}`, borderRadius: 36, boxShadow: c.shadow,
          justifyContent: bare ? 'center' : 'flex-start',
        }}>
          {!bare && (
            <div style={{ position: 'relative', display: 'flex', width: PHOTO, height: PHOTO, flexShrink: 0 }}>
              <div style={{ display: 'flex', width: PHOTO, height: PHOTO, borderRadius: 48, overflow: 'hidden', background: content.imageUrl ? c.paper : tintFor(title, c) }}>
                {content.imageUrl
                  ? <img src={content.imageUrl} width={PHOTO} height={PHOTO} style={{ width: PHOTO, height: PHOTO, objectFit: 'cover' }} />
                  : (
                    <div style={{ position: 'relative', display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                      <Halftone size={PHOTO} color={c.halftone} />
                      <MicIcon size={120} color={c.ink} />
                    </div>
                  )}
              </div>
              {content.badgeUrl && (
                // The artist, in a round bubble over the photo's top-right corner.
                <div style={{
                  position: 'absolute', right: -26, top: -26, display: 'flex', width: BADGE, height: BADGE, borderRadius: BADGE / 2,
                  overflow: 'hidden', background: c.paper, border: `6px solid ${c.cream}`, boxShadow: c.shadow,
                }}>
                  <img src={content.badgeUrl} width={BADGE - 12} height={BADGE - 12} style={{ width: BADGE - 12, height: BADGE - 12, objectFit: 'cover' }} />
                </div>
              )}
              {tape && <Tape text={tape} c={c} />}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, ...(bare ? { alignItems: 'center' } : { flex: 1, alignItems: 'flex-start' }) }}>
            {content.label && (
              <div style={{ display: 'flex', fontFamily: MONO, fontWeight: 700, fontSize: 25, letterSpacing: 2, textTransform: 'uppercase', color: c.accentLight, marginBottom: 14 }}>
                {content.label}
              </div>
            )}
            {title && (
              <div style={{
                display: 'block', fontFamily: DISPLAY, fontWeight: 700, fontSize: titleSize, lineHeight: 1.04,
                letterSpacing: -titleSize * 0.025, color: c.ink, lineClamp: 2, textAlign: bare ? 'center' : 'left',
              }}>
                {title}
              </div>
            )}
            {content.place && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, width: '100%' }}>
                <PinIcon size={30} color={c.terra} />
                <div style={{ display: 'block', flex: 1, minWidth: 0, fontSize: 30, color: c.inkMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {content.place}
                </div>
              </div>
            )}
            {content.people && content.people.length > 0 && (
              // Everyone going: a round photo each, side by side, then first names.
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 24, width: '100%' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  {content.people.slice(0, 4).map((person, i) => (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center', width: 56, height: 56, borderRadius: 28,
                      overflow: 'hidden', background: c.paper, border: `2px solid ${c.border}`,
                      fontFamily: DISPLAY, fontWeight: 700, fontSize: 26, color: c.inkMuted,
                    }}>
                      {person.avatarUrl
                        ? <img src={person.avatarUrl} width={56} height={56} style={{ width: 56, height: 56, objectFit: 'cover' }} />
                        : (person.name.trim().charAt(0) || '?').toUpperCase()}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'block', flex: 1, minWidth: 0, fontSize: 28, color: c.inkMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {/* One string: a second piece, even an empty one, and next/og fails the whole card. */}
                  {content.people.slice(0, 3).map(person => person.name).join(', ') + (content.people.length > 3 ? ` +${content.people.length - 3}` : '')}
                </div>
              </div>
            )}
            {content.stars === 'hidden' && (
              <div style={{ display: 'flex', marginTop: 22, fontFamily: DISPLAY, fontWeight: 700, fontSize: 44, letterSpacing: 13, color: c.accent, lineHeight: 1 }}>
                ?????
              </div>
            )}
            {typeof content.stars === 'number' && (
              <div style={{ display: 'flex', marginTop: 22 }}>
                <StarRow score={content.stars} size={46} color={c.accent} />
              </div>
            )}
            {quote && (
              // PullQuote: Fraunces italic behind a hanging quote mark.
              <div style={{ position: 'relative', display: 'flex', marginTop: 24, paddingLeft: 34 }}>
                <div style={{ position: 'absolute', left: 0, top: -6, display: 'flex', fontFamily: DISPLAY, fontWeight: 700, fontSize: 58, lineHeight: 1, color: c.accent }}>
                  &ldquo;
                </div>
                <div style={{ display: 'block', fontFamily: DISPLAY, fontStyle: 'italic', fontWeight: 400, fontSize: 32, lineHeight: 1.3, color: c.ink, lineClamp: 2 }}>
                  {quote}
                </div>
              </div>
            )}
            {content.withLine && (
              // WithLine under the review, as on the Feed and the review page.
              <div style={{ display: 'block', marginTop: 20, width: '100%', fontSize: 28, color: c.inkMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {content.withLine}
              </div>
            )}
            {bare && <div style={{ display: 'flex', marginTop: title ? 28 : 0 }}><Wordmark size={title ? 44 : 120} c={c} theme={theme} /></div>}
          </div>
        </div>

        {!bare && (
          // In the card's top-right corner, clear of the text column.
          <div style={{ position: 'absolute', right: MARGIN + 44, top: MARGIN + 36, display: 'flex' }}>
            <Wordmark size={38} c={c} theme={theme} />
          </div>
        )}
      </div>
    ),
    { width: W, height: H, fonts, headers: { 'Cache-Control': 'public, max-age=300, s-maxage=300' } },
  )
}

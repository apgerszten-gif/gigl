// What a review text's /t/<code> link answers with: a page that carries the
// link preview and then sends the person on to the rating screen.
//
// It has to be a page, not a server redirect. Messages draws its card from
// the tags on the page the link opens; it follows server redirects (which
// would land it on the rating screen's generic Gigl tags) but runs no script
// and follows no meta redirect (Apple's TN3156). So the card is read from
// here, and a person's browser leaves at once.

import { formatShowDate } from './dates'

const SITE = 'https://www.gigl.space'
const MAX_NAME = 70
const MAX_VENUE = 80

export interface ReviewPreviewShow {
  artist:    string
  venue?:    string | null
  showDate?: string | null
  imageUrl?: string | null
}

export function reviewPreviewTitle(artist: string): string {
  // "Rate the Killers show", not "Rate the The Killers show".
  const name = artist.trim().replace(/^the\s+/i, '')
  if (!name) return 'Rate the show'
  const short = clip(name, MAX_NAME)
  // Some listings are already called a show ("90s Rock Show").
  return /\bshow$/i.test(short) ? `Rate the ${short}` : `Rate the ${short} show`
}

// Cut to a length without splitting a character in two.
function clip(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : text
}

// The card's picture. Saved shows keep one of Ticketmaster's small crops; the
// same photo is published 2048 wide under another name, and Messages wants at
// least 900. Anything that isn't an https image is left off.
export function reviewPreviewImage(url: string | null | undefined): string | null {
  if (!url) return null
  let parsed: URL
  try {
    parsed = new URL(url, SITE)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.hostname === 's1.ticketm.net') {
    parsed.pathname = parsed.pathname.replace(/_(?:RETINA_PORTRAIT_3_2|EVENT_DETAIL_PAGE_16_9)(\.\w+)$/, '_TABLET_LANDSCAPE_LARGE_16_9$1')
  }
  return parsed.href
}

// Artist and venue names come from listings and from people, so everything
// written into the page is escaped.
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

// `destination` is a path on this site ("/log-show?...").
export function reviewPreviewPage(show: ReviewPreviewShow, destination: string): string {
  const title = escapeHtml(reviewPreviewTitle(show.artist))
  const description = escapeHtml([show.venue ? clip(show.venue, MAX_VENUE) : null, show.showDate ? formatShowDate(show.showDate) : null].filter(Boolean).join(' · '))
  const image = reviewPreviewImage(show.imageUrl)
  const href = escapeHtml(destination)
  // "<" is escaped so nothing in the address can close the script tag.
  const target = JSON.stringify(destination).replace(/</g, '\\u003c')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:site_name" content="Gigl">
<meta property="og:type" content="website">
${image ? `<meta property="og:image" content="${escapeHtml(image)}">
<meta name="twitter:card" content="summary_large_image">
` : ''}<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<script>window.location.replace(${target})</script>
<noscript><meta http-equiv="refresh" content="0;url=${href}"></noscript>
</head>
<body style="background:#1B1612;color:#EDE4D1;font-family:sans-serif;text-align:center;padding-top:40vh">
<noscript><a href="${href}" style="color:#D3916A">Rate the show</a></noscript>
</body>
</html>
`
}

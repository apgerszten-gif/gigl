// The link in a review text (lib/reviewTexts.ts) opens the rating screen for
// the one show the text is about. It has to be short: the template is one SMS
// segment, and a log-show link carrying the artist, venue and date doesn't fit.
// So the text carries /t/<code>, where the code is the saved show's row id
// (a uuid) packed into 22 characters, and app/t/[code]/route.ts looks the
// show up, writes the link's preview card and forwards to the screen.
//
// Anyone holding the link can see that one show's artist, venue, date and
// picture, and nothing else: it's an unguessable id, and the route reveals no other row.

const SITE = 'https://www.gigl.space'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CODE = /^[A-Za-z0-9_-]{22}$/

export function reviewLink(savedShowId: string): string | null {
  if (!UUID.test(savedShowId)) return null
  return `${SITE}/t/${Buffer.from(savedShowId.replace(/-/g, ''), 'hex').toString('base64url')}`
}

export function savedShowIdFromCode(code: string): string | null {
  if (!CODE.test(code)) return null
  const hex = Buffer.from(code, 'base64url').toString('hex')
  if (hex.length !== 32) return null
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

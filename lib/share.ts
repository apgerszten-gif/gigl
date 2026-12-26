// Sends a link out: the phone's own share sheet where there is one (texts,
// group chats, AirDrop), otherwise the clipboard. Returns what happened so
// the button can say "Link copied".
export async function shareLink(link: { title: string; text: string; url: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share(link)
      return 'shared'
    } catch (err) {
      // Backing out of the sheet throws AbortError; anything else falls
      // through to the clipboard.
      if ((err as Error).name === 'AbortError') return 'cancelled'
    }
  }
  try {
    await navigator.clipboard.writeText(link.url)
    return 'copied'
  } catch {
    return 'failed'
  }
}

// A review's public page: one person's log of one show. Keyed by handle and
// show id, the pair a log is unique on, so the link exists the moment the
// log is saved, before it has reached the server and has an id of its own.
export function reviewPath(username: string, showId: string, hideStars = false): string {
  return `/r/${encodeURIComponent(username)}/${encodeURIComponent(showId)}${hideStars ? '?b=1' : ''}`
}

// Opens the phone's Messages with this text. With no number, the person picks
// who gets it. "sms:<number>?&body=" is the form both iOS and Android accept.
export function openMessages(body: string, to = ''): void {
  window.location.href = `sms:${to}?&body=${encodeURIComponent(body)}`
}

// Opens the phone's Messages with a link to a show's page of reviews
// (/artist/<id>), no recipient filled in so the person picks who gets it.
// "sms:?&body=" is the form both iOS and Android accept. The page is public,
// so it works for someone who isn't on Gigl yet.
export function textShow(show: { artistId: string; artist: string; place: string | null }): void {
  const url  = `${window.location.origin}/artist/${encodeURIComponent(show.artistId)}`
  openMessages(`${show.artist}${show.place ? ` at ${show.place}` : ''}: see what people are saying on Gigl ${url}`)
}

// One review open on its own over the Feed: what a card's time opens, and
// where a texted review link lands (app/feed/[id]).
export function feedReviewPath(logId: string): string {
  return `/feed?review=${encodeURIComponent(logId)}`
}

// Opens the phone's Messages with a link to one person's review from the
// Feed. The link (/feed/<log id>) draws the same preview as the review's own
// page and opens it over the Feed. Public, so it works without an account.
export function textReview(review: { logId: string; username: string | null; artist: string; place: string | null }): void {
  const url   = `${window.location.origin}/feed/${encodeURIComponent(review.logId)}`
  const whose = review.username ? `@${review.username}'s` : 'A'
  openMessages(`${whose} take on ${review.artist}${review.place ? ` at ${review.place}` : ''}, on Gigl: ${url}`)
}

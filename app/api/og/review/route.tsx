import { NextRequest } from 'next/server'
import { supabase } from '@/lib/supabase'
import { getArtistImages } from '@/lib/artistImages'
import { computeShowScore, isRated } from '@/lib/rating'
import { placeOf } from '@/components/ui'
import { fetchOgPhoto, ogCard, themeParam } from '@/lib/ogCard'
import { isVideoUrl, resolveMediaUrls } from '@/lib/media'
import { taggedUsernames, withLineText } from '@/lib/tags'

// GET /api/og/review?u=<handle>&s=<show id>[&b=1] - the link preview for a
// shared review (/r/<handle>/<show id>), and of a texted one (/feed/<log
// id>), which borrows it. b=1 hides the stars and the review; who they went
// with shows either way, as on the review page.
// When the log has a photo, that is the card's picture and the artist's is a
// small bubble on its corner. theme=light|dark draws that look instead of the
// app's current one.
export const fetchCache = 'default-no-store'

export async function GET(req: NextRequest) {
  const username = req.nextUrl.searchParams.get('u') ?? ''
  const showId = req.nextUrl.searchParams.get('s') ?? ''
  const blind = req.nextUrl.searchParams.get('b') === '1'
  const theme = themeParam(req.nextUrl.searchParams.get('theme'))

  const { data: profile } = await supabase.from('profiles').select('id, username, display_name').eq('username', username).maybeSingle()
  const { data: log } = profile
    ? await supabase
      .from('logged_shows')
      .select('id, artist_id, artist_name, venue, stage, day, show_date, performance_rating, venue_rating, review, media_urls, photo_url')
      .eq('user_id', profile.id).eq('artist_id', showId).maybeSingle()
    : { data: null }
  if (!profile || !log) return ogCard({ title: null }, { theme })

  const [photo, withNames] = await Promise.all([
    getArtistImages(supabase, [log.artist_name]),
    taggedUsernames(supabase, log.id),
  ])
  // The log's own first photo leads, with the artist in a small bubble on its
  // corner; with no usable photo (none, a video, a format the card can't
  // draw, a slow fetch) the artist photo is the picture, as before.
  const firstPhoto = resolveMediaUrls(log).find(url => !isVideoUrl(url))
  const ownPhoto = await fetchOgPhoto(firstPhoto, req.nextUrl.origin)
  const artistPhoto = photo(log.artist_name)
  const who = (profile.display_name?.trim() || profile.username).split(/\s+/)[0]
  return ogCard({
    label:    blind ? `${who} rated it` : `${who}'s take`,
    title:    log.artist_name,
    place:    placeOf(log),
    imageUrl: ownPhoto ?? artistPhoto,
    badgeUrl: ownPhoto ? artistPhoto : null,
    isoDate:  log.show_date,
    stars:    blind ? 'hidden' : isRated(log) ? computeShowScore(log.performance_rating!, log.venue_rating!) : null,
    quote:    blind ? null : log.review,
    withLine: withLineText(withNames),
  }, { theme })
}

import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { notFound } from 'next/navigation'
import { computeShowScore } from '@/lib/rating'
import { getArtistImages } from '@/lib/artistImages'
import { formatShowDate } from '@/lib/dates'
import { resolveMediaUrls } from '@/lib/media'
import { Logo } from '@/components/Logo'
import { ContentMenu } from '@/components/ContentMenu'
import { LoadFailedPage } from '@/components/LoadFailed'
import { SetlistPanel } from '@/components/SetlistPanel'
import { LogThisShow } from '@/components/LogThisShow'
import { ShowRatingsCard } from '@/components/ShowRatingsCard'
import { TextShowLink } from '@/components/TextShowLink'
import { TicketPill } from '@/components/TicketPill'
import { hasTicketColumn } from '@/lib/shows/ticketColumn'
import { PhotoRow } from '@/components/PhotoRow'
import {
  ArtistPhoto, BackHeader, Card, Chip, DateTag, EmptyState, Label, PersonPhoto, Place, PullQuote, Stars,
} from '@/components/ui'
import { markInvocation, timeQuery, timeMark } from '@/lib/queryTiming'
import { artistHref, venueHref } from '@/lib/showLinks'
import { headlinersOf, isOpenerId, nightId } from '@/lib/openers'

// Read fresh on every visit: Next 14 would otherwise keep the first answer
// to every Supabase read here forever (see app/rankings/page.tsx).
export const fetchCache = 'default-no-store'

const SUPABASE_STORAGE = 'https://djjqrjljgwnvwwzbbevp.supabase.co/storage/v1/object/public/show-photos'

function resolvePhotoUrl(url: string): string {
  if (url.startsWith('http')) return url
  return `${SUPABASE_STORAGE}/${url}`
}

function isVideoUrl(url: string): boolean {
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
  return ['mp4', 'mov', 'webm', 'm4v', 'avi'].includes(ext ?? '')
}

function dayLabel(d: string) {
  if (d === 'friday')   return 'Fri Apr 17'
  if (d === 'saturday') return 'Sat Apr 18'
  return 'Sun Apr 19'
}

// The rest of the night: on an opener's page the headliner, and on the
// headliner's any openers people have logged, each to its own page.
async function otherActs(showId: string): Promise<{ name: string; href: string }[]> {
  if (isOpenerId(showId)) {
    const night = nightId(showId)
    const [headliners, { count }] = await Promise.all([
      headlinersOf(supabase, [showId]),
      supabase.from('logged_shows').select('id', { count: 'exact', head: true }).eq('artist_id', night),
    ])
    const name = headliners[night]
    return name ? [{ name, href: count ? `/artist/${encodeURIComponent(night)}` : artistHref(name) }] : []
  }
  const { data } = await supabase
    .from('logged_shows').select('artist_id, artist_name')
    .like('artist_id', `${showId.replace(/[\\%_]/g, ch => `\\${ch}`)}.opener-%`).limit(200)
  const byId = new Map((data ?? []).map(log => [log.artist_id as string, log.artist_name as string]))
  return Array.from(byId, ([id, name]) => ({ name, href: `/artist/${encodeURIComponent(id)}` }))
}

export default async function ArtistPage({ params }: { params: { artistId: string } }) {
  const pageStart = Date.now()
  const { cold } = markInvocation()
  console.log(`[perf] artist:page start cold=${cold} artistId=${params.artistId}`)

  const { data: logs, error: logsError } = await timeQuery(`artist:logged_shows(${params.artistId})`, supabase
    .from('logged_shows')
    .select('id, user_id, performance_rating, venue_rating, review, tags, photo_url, media_urls, artist_name, stage, day, venue, show_date, city')
    .eq('artist_id', params.artistId))

  if (logsError) {
    console.error('[artist] logs read failed:', logsError.message)
    return <LoadFailedPage what="this show" />
  }
  if (!logs || logs.length === 0) notFound()

  const userIds = Array.from(new Set(logs.map(l => l.user_id)))
  const { data: profiles } = await timeQuery(`artist:profiles(${userIds.length} ids)`, supabase
    .from('profiles').select('id, username, avatar_url').in('id', userIds))

  const profileMap: Record<string, { username: string; avatar_url: string | null }> = {}
  profiles?.forEach(p => { profileMap[p.id] = p })

  const artistName = logs[0]?.artist_name ?? 'Unknown'
  const stage      = logs[0]?.stage ?? ''
  const day        = logs[0]?.day   ?? ''
  const venueName  = logs[0]?.venue ?? ''
  const showDate   = logs[0]?.show_date ?? null
  // The catalogue row, when it has this show, is what knows the venue's city:
  // a log keeps only the venue's name, and nine cities have a Fillmore.
  // An opener's is the night's, under the headliner (lib/openers.ts).
  const night = nightId(params.artistId)
  const [artistImage, { data: listing }, others] = await Promise.all([
    getArtistImages(supabase, [artistName]),
    venueName && !stage
      ? supabase.from('shows').select('venue, city, state').eq('id', night).maybeSingle()
      : Promise.resolve({ data: null }),
    otherActs(params.artistId),
  ])

  // A show that hasn't happened yet (tonight's, logged early) can still be
  // bought: the pill sits under the venue. Only asked for when the column
  // exists (lib/shows/ticketColumn.ts), since naming it before then fails.
  const aheadOfToday = !!showDate && showDate >= new Date().toISOString().slice(0, 10)
  const ticketUrl: string | null = aheadOfToday && await hasTicketColumn()
    ? (await supabase.from('shows').select('ticket_url').eq('id', night).maybeSingle()).data?.ticket_url ?? null
    : null

  const rated = logs
    .filter(l => l.performance_rating != null && l.venue_rating != null)
    .map(l => ({ ...l, score: computeShowScore(l.performance_rating!, l.venue_rating!) }))
    .sort((a, b) => b.score - a.score)

  const avgScore = rated.length > 0 ? rated.reduce((a, l) => a + l.score, 0) / rated.length : 0
  const topScore = rated.length > 0 ? Math.max(...rated.map(l => l.score)) : 0

  const avgPerformance = rated.length > 0 ? rated.reduce((a, l) => a + l.performance_rating!, 0) / rated.length : 0
  const avgVenue       = rated.length > 0 ? rated.reduce((a, l) => a + l.venue_rating!,       0) / rated.length : 0
  const reviews = rated.filter(l => l.review)

  // Everyone's photos and videos from the night. Up to six, and videos aren't
  // crowded out by photos: the first three videos are kept, then photos fill
  // the rest, all in the order they were posted.
  const everyMedia = logs
    .flatMap(l => resolveMediaUrls(l).map(resolvePhotoUrl))
    .filter((u, i, arr) => arr.indexOf(u) === i)
  const keptVideos = new Set(everyMedia.filter(isVideoUrl).slice(0, 3))
  const keptPhotos = new Set(everyMedia.filter(u => !isVideoUrl(u)).slice(0, 6 - keptVideos.size))
  const photos = everyMedia.filter(u => keptVideos.has(u) || keptPhotos.has(u))

  // The venue's city, so "Ziggo Dome" reads "Ziggo Dome, Amsterdam". The
  // catalogue row knows it; a show it doesn't have (setlist.fm, older ones)
  // falls back to the city saved on a log (lib/shows/locate.ts). Left off
  // when the venue's name already says it ("Brooklyn Steel, Brooklyn").
  const city = (listing?.city || logs.find(l => l.city)?.city || '').trim()
  const venueLine = venueName && city && !venueName.toLowerCase().includes(city.toLowerCase())
    ? `${venueName}, ${city}`
    : venueName

  const place = stage
    ? [stage, day ? dayLabel(day) : null].filter(Boolean).join(' · ')
    : [venueLine, showDate ? formatShowDate(showDate) : null].filter(Boolean).join(' · ')

  // Where the place line goes. The catalogue row names the venue exactly,
  // state and all; without one, the log's venue name and the city above. A
  // festival set goes to its stage, which lists only rated sets and has no
  // page without one, so it's linked only once this set has a rating.
  const placeHref = listing
    ? venueHref({ name: listing.venue, city: listing.city, state: listing.state })
    : stage
      ? (rated.some(l => l.stage === stage) ? `/stage/${encodeURIComponent(stage)}` : null)
      : venueName
        ? venueHref({ name: venueName, city })
        : null

  timeMark(`artist:page total (${logs.length} logs)`, pageStart)

  return (
    <div className="min-h-screen bg-paper text-ink">
      <BackHeader title={<Logo href="/feed" />} href="/feed" />

      <div className="px-5 pt-5 pb-24 space-y-5">
        <div className="flex items-center gap-4">
          <ArtistPhoto name={artistName} src={artistImage(artistName)} className="w-24 h-24" iconSize={34}>
            <DateTag isoDate={showDate} />
          </ArtistPhoto>
          <div className="flex-1 min-w-0 space-y-1.5">
            {/* The artist and the venue each open every show Gigl has for
                them, past and coming up (/artists, /venues); a festival
                set's stage opens that stage's sets (/stage). */}
            <h1 className="font-display text-[28px] font-bold tracking-tight leading-none">
              <Link href={artistHref(artistName)} className="hover:text-accent">{artistName}</Link>
            </h1>
            {place && (placeHref
              ? <Link href={placeHref} className="block hover:text-accent"><Place>{place}</Place></Link>
              : <Place>{place}</Place>)}
            {others.length > 0 && (
              <p className="text-[12px] leading-snug text-ink-faint">
                with{' '}
                {others.map((act, i) => (
                  <span key={act.href}>{i > 0 && ', '}<Link href={act.href} className="hover:text-accent">{act.name}</Link></span>
                ))}
              </p>
            )}
            <TicketPill showId={night} artist={artistName} url={ticketUrl} className="!mt-0" />
            {rated.length > 0 && <Stars score={avgScore} size={20} />}
          </div>
        </div>

        {photos.length > 0 && <PhotoRow urls={photos} />}

        <TextShowLink artistId={params.artistId} artist={artistName} place={place || null} />

        <ShowRatingsCard
          showId={params.artistId}
          artistName={artistName}
          count={rated.length}
          avgScore={avgScore}
          topScore={topScore}
          avgPerformance={avgPerformance}
          avgVenue={avgVenue}
        />

        {/* The setlist and logging your own, side by side above the reviews.
            A festival set logged from its lineup has a day, not a date, and
            is logged from that lineup, which knows the stage. */}
        {showDate && (
          <div className="flex gap-2.5">
            <div className="flex-1 min-w-0">
              <SetlistPanel artist={artistName} isoDate={showDate} venue={listing?.venue ?? venueName} city={listing?.city} />
            </div>
            {!stage && (
              <LogThisShow show={{
                id:       params.artistId,
                artist:   artistName,
                venue:    listing?.venue ?? venueName,
                city:     listing?.city ?? '',
                state:    listing?.state ?? '',
                isoDate:  showDate,
                imageUrl: artistImage(artistName),
              }} />
            )}
          </div>
        )}

        <section>
          <Label className="mb-2.5">What people are saying</Label>
          {reviews.length === 0 ? (
            <EmptyState>No written reviews yet</EmptyState>
          ) : (
            <div className="flex flex-col gap-3">
              {reviews.map((log, i) => {
                const reviewer = profileMap[log.user_id]
                const username = reviewer?.username ?? 'anonymous'
                return (
                  <Card key={log.id ?? i} className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <Link href={`/u/${username}`} className="flex items-center gap-2.5 min-w-0">
                        <PersonPhoto name={username} src={reviewer?.avatar_url} className="w-8 h-8 text-sm border border-ink/15" />
                        <span className="text-sm font-semibold truncate">@{username}</span>
                      </Link>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Stars score={log.score} size={15} />
                        <ContentMenu kind="log" targetId={log.id} ownerId={log.user_id} ownerName={reviewer?.username ?? null} />
                      </div>
                    </div>
                    <PullQuote>{log.review}</PullQuote>
                    {log.tags && log.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {log.tags.map((tag: string) => <Chip key={tag}>{tag}</Chip>)}
                      </div>
                    )}
                  </Card>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { countNights } from '@/lib/openers'
import { notFound } from 'next/navigation'
import { showScore } from '@/lib/rating'
import { getArtistImages } from '@/lib/artistImages'
import { resolveMediaUrls } from '@/lib/media'
import { FollowButton } from '@/components/FollowButton'
import { ContentMenu } from '@/components/ContentMenu'
import { TaggedInList } from '@/components/TagDisplay'
import { PublicShowHistory, type PublicLog } from '@/components/PublicShowHistory'
import { PublicSavedShows } from '@/components/PublicSavedShows'
import { loadPublicSavedShows } from '@/lib/publicSavedShows'
import { loadShowCrews } from '@/lib/crews'
import type { HistoryPerson } from '@/components/ShowHistory'
import { loadTagsForLogs, loadTaggedIn } from '@/lib/tags'
import { Logo } from '@/components/Logo'
import { MyProfileLink } from '@/components/MyProfileLink'
import { JoinGiglPrompt } from '@/components/JoinGiglPrompt'
import { LoadFailed, LoadFailedPage } from '@/components/LoadFailed'
import { ProfileSongStrip } from '@/components/ProfileSong'
import { parseSong } from '@/lib/profileSong'
import { BackHeader, Card, Label, PersonPhoto, Stars, Stat } from '@/components/ui'

// Read fresh on every visit: Next 14 would otherwise keep the first answer
// to every Supabase read here forever (see app/rankings/page.tsx).
export const fetchCache = 'default-no-store'

const SUPABASE_STORAGE = 'https://djjqrjljgwnvwwzbbevp.supabase.co/storage/v1/object/public/show-photos'

function resolvePhotoUrl(url: string): string {
  if (url.startsWith('http')) return url
  return `${SUPABASE_STORAGE}/${url}`
}

export default async function PublicProfile({ params }: { params: { username: string } }) {
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url')
    .eq('username', params.username)
    .maybeSingle()

  // Only a read that worked can say there's nobody here.
  if (profileError) {
    console.error('[profile] read failed:', profileError.message)
    return <LoadFailedPage what="this profile" />
  }
  if (!profile) notFound()

  // Its own read: the column is added by hand, and naming a missing one would fail the profile.
  const { data: songRow } = await supabase.from('profiles').select('song').eq('id', profile.id).single()
  const song = parseSong((songRow as { song?: unknown } | null)?.song)

  const [{ data: showsRaw, error: showsError }, { count: followerCount, error: followersError }, { count: followingCount, error: followingError }, taggedInRead, savedShows, crews] = await Promise.all([
    supabase.from('logged_shows').select('*').eq('user_id', profile.id),
    supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', profile.id),
    supabase.from('follows').select('following_id', { count: 'exact', head: true }).eq('follower_id', profile.id),
    loadTaggedIn(supabase, profile.id),
    // Their upcoming saved shows (nothing when they have none, or before the SQL has run).
    loadPublicSavedShows(supabase, profile.id),
    // Who else is going to each of them, among people who follow each other with this one.
    loadShowCrews(supabase, profile.id),
  ])

  if (showsError) console.error('[profile] logs read failed:', showsError.message)
  const taggedIn = taggedInRead ?? []
  const shows = (showsRaw ?? []).slice().sort((a, b) => showScore(b) - showScore(a))
  const artistNames = [...shows.map(s => s.artist_name as string), ...taggedIn.map(t => t.artistName)]
  const [artistImage, tagged] = await Promise.all([
    getArtistImages(supabase, artistNames),
    loadTagsForLogs(supabase, shows.map(s => s.id)),
  ])

  // Who each log was with, by handle and photo.
  const taggedIds = Array.from(new Set(Object.values(tagged).flat()))
  const { data: people } = taggedIds.length > 0
    ? await supabase.from('profiles').select('id, username, avatar_url').in('id', taggedIds)
    : { data: [] as { id: string; username: string; avatar_url: string | null }[] }
  const personOf = new Map<string, HistoryPerson>((people ?? []).map(p => [p.id, { username: p.username, avatar_url: p.avatar_url }]))

  const logs: PublicLog[] = shows.map(s => ({
    id:                 s.id,
    artist_id:          s.artist_id,
    artist_name:        s.artist_name,
    stage:              s.stage,
    day:                s.day,
    venue:              s.venue,
    show_date:          s.show_date,
    performance_rating: s.performance_rating,
    venue_rating:       s.venue_rating,
    review:             s.review,
    tags:               s.tags,
    media:              resolveMediaUrls(s).map(resolvePhotoUrl),
    people:             (tagged[s.id] ?? []).flatMap(id => personOf.get(id) ?? []),
  }))
  const artistImages = Object.fromEntries(artistNames.map(name => [name, artistImage(name)]))

  const ratedShows = shows.filter(s => s.performance_rating != null && s.venue_rating != null)
  const avgScore = ratedShows.length > 0
    ? ratedShows.reduce((acc, s) => acc + showScore(s), 0) / ratedShows.length
    : 0

  return (
    <div className="min-h-screen bg-paper text-ink">
      <BackHeader title={<Logo href="/feed" />} href="/feed" right={<MyProfileLink hideForUsername={profile.username} />} />

      <div className="px-5 pt-4 pb-24 space-y-4">
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-3">
            <PersonPhoto name={profile.display_name || profile.username} src={profile.avatar_url} className="w-16 h-16 text-2xl border-1.5 border-ink shadow-riso" />
            {/* Follow sits under the name, not beside it: beside it, a name got
                about eight letters before it was cut off. */}
            <div className="flex-1 min-w-0">
              <h1 className="font-display text-xl font-bold tracking-tight leading-tight line-clamp-2 break-words">{profile.display_name}</h1>
              <p className="text-xs text-ink-muted truncate">@{profile.username}</p>
              <div className="mt-1.5 empty:hidden"><FollowButton targetUserId={profile.id} /></div>
            </div>
            <ContentMenu kind="profile" targetId={profile.id} ownerId={profile.id} ownerName={profile.username} className="self-start" />
          </div>

          <div className="flex border-t border-ink/10 pt-3">
            <div className="flex-1 flex">
              <Stat value={showsError ? '—' : countNights(shows)} label="Gigs" />
              <div className="flex-1 flex border-l border-ink/10">
                <Stat
                  value={ratedShows.length > 0 ? <Stars score={avgScore} size={11} /> : <span className="text-accent">—</span>}
                  label="Avg rating"
                />
              </div>
            </div>
            <div className="flex-1 flex border-l-1.5 border-ink">
              <Link href={`/u/${profile.username}/followers`} className="flex-1 flex">
                <Stat value={followersError ? '—' : followerCount ?? 0} label="Followers" />
              </Link>
              <Link href={`/u/${profile.username}/following`} className="flex-1 flex border-l border-ink/10">
                <Stat value={followingError ? '—' : followingCount ?? 0} label="Following" />
              </Link>
            </div>
          </div>
          <ProfileSongStrip song={song} />
        </Card>

        <PublicSavedShows shows={savedShows} crews={crews ?? {}} profileId={profile.id} />

        {showsError ? (
          <section className="space-y-3">
            <Label>Their shows</Label>
            <LoadFailed what="their shows" />
          </section>
        ) : (
          <PublicShowHistory logs={logs} artistImages={artistImages} />
        )}

        <TaggedInList logs={taggedIn} artistImage={artistImage} />

        <JoinGiglPrompt />
      </div>
    </div>
  )
}

'use client'

import { useCallback, useEffect, useRef, useState, Suspense } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowUpDown, Check, Pencil, Plus, X } from 'lucide-react'
import { TextBubble } from '@/components/icons/TextBubble'
import { editLogHref, logThisShowHref, type EditableLog } from '@/lib/editLog'
import { getPendingLogs } from '@/lib/pendingLogs'
import { headlinersOf, isOpenerId, nightId } from '@/lib/openers'
import { NIMINO_SHOW_ID } from '@/lib/niminoShow'
import { FinishNiminoPrompt } from '@/components/FinishNiminoPrompt'
import { venueHref } from '@/lib/showLinks'
import { createClient } from '@/lib/supabase/client'
import { computeShowScore } from '@/lib/rating'
import { textReview } from '@/lib/share'
import { ScoreStars } from '@/components/ScoreStars'
import { resolveMediaUrls } from '@/lib/media'
import { MediaGrid } from '@/components/MediaGrid'
import { ReviewReminders } from '@/components/ReviewReminders'
import { BattleModeCard } from '@/components/BattleModeCard'
import { useBattleMode } from '@/lib/battleMode'
import { ReactionBar } from '@/components/ReactionBar'
import { CommentsModal } from '@/components/CommentsModal'
import { LikersSheet } from '@/components/LikersSheet'
import { LoadFailed } from '@/components/LoadFailed'
import { ContentMenu } from '@/components/ContentMenu'
import { ReviewText, WithLine } from '@/components/TagDisplay'
import { AppHeader } from '@/components/AppHeader'
import BottomNav from '@/components/BottomNav'
import { REFRESH_EVENT, type RefreshDetail } from '@/components/PullToRefresh'
import { FeedTabs } from '@/components/FeedTabs'
import { Logo } from '@/components/Logo'
import { SignUpSheet } from '@/components/SignUpSheet'
import { ShareReviewSheet, type SharedReview } from '@/components/ShareReviewSheet'
import { ReviewPopup } from '@/components/ReviewPopup'
import { FEED_SEARCH_MIN, FeedSearchBar, FeedSearchResults } from '@/components/FeedSearch'
import {
  ArtistPhoto, Card, Chip, DateTag, EmptyState, LoadingLabel, PersonPhoto, Place, PullQuote, Stars, btnPrimary, btnQuiet, btnSecondary, placeOf,
} from '@/components/ui'
import { useAuth } from '@/components/AuthProvider'
import { readCache, writeCache } from '@/lib/staleCache'
import { timeQuery, timeMark } from '@/lib/queryTiming'
import { useArtistImages } from '@/lib/useArtistImages'
import { useNearby } from '@/lib/useNearby'
import { useFirstRun } from '@/lib/firstRun'
import { useMoved } from '@/lib/moved'
import { FirstRunGuide, FirstRunPill } from '@/components/FirstRunGuide'
import { distanceInMiles } from '@/lib/geo'
import { AppliedLine, PromptButton } from '@/components/PromptButton'
import { DEFAULT_SORT, FEED_SORTS, FeedSortSheet, type FeedSortId } from '@/components/FeedSort'

const SUPABASE_STORAGE = 'https://djjqrjljgwnvwwzbbevp.supabase.co/storage/v1/object/public/show-photos'
const FEED_CACHE_KEY = 'gigl_feed_cache'

// Everything a card shows, read for the Feed and for a single review opened
// on its own. Likes and the comment count come with each log, one query,
// rather than a third round trip after it: a single list of every like on
// 200 logs also ran into the 1,000-row cap on a Supabase response.
const LOG_COLUMNS = 'id, artist_id, artist_name, performance_rating, venue_rating, created_at, user_id, stage, day, venue, city, show_date, lat, lng, photo_url, media_urls, review, tags, show_tags(tagged_user_id), show_likes(user_id), show_comments(count)'

function resolvePhotoUrl(url: string): string {
  if (url.startsWith('http')) return url
  return `${SUPABASE_STORAGE}/${url}`
}

interface Interactions {
  likeCount:    number
  likedByMe:    boolean
  commentCount: number
}

interface GlobalLog {
  id:                 string
  artist_id:          string
  artist_name:        string
  performance_rating: number | null
  venue_rating:        number | null
  created_at:  string
  user_id:     string
  stage:       string | null
  day:         string | null
  venue:       string | null
  // The venue's city, so its link opens the right one (nine cities have a
  // Fillmore). Missing on feed caches written before it was read.
  city?:       string | null
  show_date:   string | null
  username:    string | null
  avatar_url?: string | null
  photo_url:   string | null
  media_urls:  string[] | null
  review:      string | null
  tags:        string[] | null
  // Where the show was, at city level (lib/shows/locate.ts), for Near me.
  // Null until the log has been placed; missing on older feed caches.
  lat?:        number | null
  lng?:        number | null
  // On an opener's log, who they opened for (lib/openers.ts).
  headliner?:  string
  // Everyone tagged on it (show_tags). Missing on feed caches written
  // before tagging came back.
  tagged?:     { username: string; avatar_url: string | null }[]
  // Who has liked it and how many comments it has, read in the same query
  // as the log and cached with it, so a card never shows up without them.
  // Missing on feed caches written before they were.
  like_user_ids?: string[]
  comment_count?: number
}

// A logged_shows row as LOG_COLUMNS reads it, before the people are added.
type LogRow = Omit<GlobalLog, 'username' | 'avatar_url' | 'tagged' | 'like_user_ids' | 'comment_count'> & {
  show_tags?:     { tagged_user_id: string | null }[] | null
  show_likes?:    { user_id: string }[] | null
  show_comments?: { count: number }[] | null
}

// The same act on the same night: a show can be listed under more than one id
// (Ticketmaster's and setlist.fm's, say), and your log may be under the other.
function nightOf(log: EditableLog): string | null {
  return log.show_date ? `${log.artist_name?.trim().toLowerCase()}|${log.show_date}` : null
}

function distanceFrom(centre: { lat: number; lng: number }, log: GlobalLog): number {
  return log.lat != null && log.lng != null ? distanceInMiles(centre, { lat: log.lat, lng: log.lng }) : Infinity
}

function FeedInner() {
  const router     = useRouter()
  const supabase   = createClient()
  const { user, loading: authLoading } = useAuth()

  const [globalFeed, setGlobalFeed]       = useState<GlobalLog[]>([])
  const [loading, setLoading]             = useState(true)
  // The last read of the stream, or of who you follow, didn't come back. What
  // was already on screen stays; with nothing there, the page says so.
  const [feedFailed, setFeedFailed]       = useState(false)
  const [followsFailed, setFollowsFailed] = useState(false)
  const [battleModeUnlocked, setBattleModeUnlocked]   = useState(false)
  const [battleCardDismissed, setBattleCardDismissed] = useState(false)
  // The /admin switch (lib/battleMode.ts): off hides the card for everyone.
  const battleMode = useBattleMode()
  // Read from the URL once on mount, for older links: Rankings used to carry
  // this choice here (?filter=following) when it had the same bar. Every
  // other change to this comes from the control itself.
  const searchParams = useSearchParams()
  const [filterMode, setFilterMode]       = useState<'all' | 'following'>(
    searchParams.get('filter') === 'following' ? 'following' : 'all',
  )
  const [followingIds, setFollowingIds]   = useState<Set<string>>(new Set())
  // What this person did on the Feed this visit, laid over each card's
  // counts. A like stands from the tap (it's what they asked for), and
  // only a failed save takes it back; a re-read of the Feed can't undo it.
  // Comment changes are kept until a read that started after them.
  const [myLikes, setMyLikes]             = useState<Record<string, boolean>>({})
  // Your own logs, by show id and by night, so other people's cards know
  // whether to offer "+ Log this show" or say "Logged". Null until read.
  const [myLogs, setMyLogs]               = useState<{ userId: string; byShow: Map<string, EditableLog> } | null>(null)
  const [commentDeltas, setCommentDeltas] = useState<Record<string, { delta: number; at: number }>>({})
  const [activeComments, setActiveComments] = useState<string | null>(null)
  const [activeLikers, setActiveLikers] = useState<string | null>(null)
  const closeLikers = useCallback(() => setActiveLikers(null), [])
  // Your own review, being sent to friends (components/ShareReviewSheet.tsx).
  const [sharing, setSharing]             = useState<SharedReview | null>(null)
  const closeShare = useCallback(() => setSharing(null), [])
  // One review open on its own over the Feed: a card's time opens it, and a
  // texted review (/feed/<log id>, app/feed/[id]) arrives with it in the URL.
  const [openReviewId, setOpenReviewId]   = useState<string | null>(searchParams.get('review'))
  const closeReview = useCallback(() => setOpenReviewId(null), [])
  // That review read on its own, when it isn't among the logs loaded here.
  const [loneReview, setLoneReview]       = useState<GlobalLog | 'missing' | 'failed' | null>(null)
  const [reviewRetry, setReviewRetry]     = useState(0)
  // Signed-out visitors can read everything here. Reacting, commenting or
  // filtering to Following opens the sign-up sheet in this mode instead.
  const [signUpMode, setSignUpMode]       = useState<'signup' | 'signin' | null>(null)

  // The search box at the top. While it holds a search, its results stand in
  // for the stream below. Kept in the URL (?q=), so coming back from an
  // artist or venue page it opened lands on the same results.
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') ?? '')

  // How the stream is ordered (components/FeedSort.tsx). Most recent post is
  // the order the Feed always had; the others each read their own 200 logs,
  // so "highest rated" is the 200 best of everything, not a re-sort of the
  // newest 200. "Closest to me" is the exception: it re-orders the newest
  // 200 by distance from you, here, since a log's place is only known to
  // the kilometre and Postgres has no sort for it without PostGIS.
  const [sort, setSort] = useState<FeedSortId>(DEFAULT_SORT)
  const [sortOpen, setSortOpen] = useState(false)
  // Closest to me re-orders the same newest 200, so it needs no read of its own.
  const readSort: FeedSortId = sort === 'closest' ? DEFAULT_SORT : sort
  // A newer read has started: the answer to an older one is dropped.
  const feedRequest = useRef(0)

  // Location is asked for as the app opens, here, rather than on the Log
  // screen: the Feed is where the app lands, and Near me is its default
  // view. The answer is shared with the Log screen (lib/useNearby.ts).
  // The first-run tour (lib/firstRun.ts) is the only welcome: while it can run,
  // the location prompt and the "Rate the shows" card stand aside, and stay
  // aside for the rest of this visit once the tour has finished.
  const tour = useFirstRun({ start: true })
  const moved = useMoved()
  const tourSeen = useRef(false)
  if (tour.engaged) tourSeen.current = true
  const tourHeld = tour.pending || tour.engaged || tourSeen.current
  const nearby = useNearby({ passive: tourHeld })
  const [tourNudge, setTourNudge] = useState(false)
  const [tourPillShut, setTourPillShut] = useState(false)
  // The ring round Log comes up five seconds after the tour starts, whatever
  // the visitor is doing: scrolling, searching or just looking.
  useEffect(() => {
    if (!tour.active) return
    const t = setTimeout(() => setTourNudge(true), 5000)
    return () => clearTimeout(t)
  }, [tour.active])
  const searching = searchQuery.trim().length >= FEED_SEARCH_MIN

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (searchQuery.trim()) params.set('q', searchQuery)
    else params.delete('q')
    const qs = params.toString()
    window.history.replaceState(null, '', qs ? `/feed?${qs}` : '/feed')
  }, [searchQuery])

  // The open review lives in the URL too (?review=), so a reload keeps it
  // open and closing it leaves a plain /feed.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (openReviewId) params.set('review', openReviewId)
    else params.delete('review')
    const qs = params.toString()
    window.history.replaceState(null, '', qs ? `/feed?${qs}` : '/feed')
  }, [openReviewId])

  // Stale-while-revalidate: show whatever we last fetched immediately, so a
  // repeat visit never has to sit on a blank spinner while the real fetch
  // (below) is still in flight on a slow connection.
  useEffect(() => {
    const cached = readCache<GlobalLog[]>(FEED_CACHE_KEY)
    if (cached) {
      setGlobalFeed(cached)
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (authLoading) return
    fetchFeed(user?.id ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, readSort])

  // Pull down from the top to reload the list (components/PullToRefresh.tsx).
  useEffect(() => {
    if (authLoading) return
    const onRefresh = (e: Event) => {
      (e as CustomEvent<RefreshDetail>).detail.waits.push(fetchFeed(user?.id ?? null))
    }
    window.addEventListener(REFRESH_EVENT, onRefresh)
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, readSort])

  // `userId` is null for someone who hasn't signed up: the logs, names and
  // reaction counts are all public, and only the per-person lookups (your
  // profile flags, who you follow, what you've reacted to) are skipped.
  async function fetchFeed(userId: string | null) {
    const loadStart = Date.now()
    console.log(`[perf] feed:load start userId=${userId}`)

    const request = ++feedRequest.current
    if (userId) void readMyLogs(userId)

    // Stands in for the per-person queries when nobody is signed in.
    const nothing = Promise.resolve({ data: null, error: null })

    const [{ data: profileRow }, { data: logs, error: logsError }, { data: followRows, error: followsError }] = await Promise.all([
      userId
        ? timeQuery('feed:profiles', supabase.from('profiles').select('username_set, battle_mode_unlocked, battle_card_dismissed').eq('id', userId).single())
        : nothing,
      readLogs(readSort, userId),
      userId
        ? timeQuery('feed:follows', supabase.from('follows').select('following_id').eq('follower_id', userId))
        : nothing,
    ])

    // A newer read (another sort picked, say) has taken over from this one.
    if (request !== feedRequest.current) return

    // An account that never picked a username does that first. This used to
    // happen on `/`, which is now a plain redirect here (next.config.js).
    if (profileRow && profileRow.username_set === false) {
      router.replace('/choose-username')
      return
    }

    if (!followsError) setFollowingIds(new Set((followRows ?? []).map(r => r.following_id)))
    setFollowsFailed(!!followsError)

    if (profileRow) {
      setBattleModeUnlocked(!!profileRow.battle_mode_unlocked)
      // Ratchet, never downgrade: AuthProvider hands out a new `user` object
      // on every auth event (including background token refreshes), which
      // re-runs this fetch. A refetch racing ahead of the dismiss button's
      // own (fire-and-forget) write must never un-dismiss a card the user
      // already closed this session.
      setBattleCardDismissed(prev => prev || !!profileRow.battle_card_dismissed)
    }

    const withUsernames = logs && !logsError ? await withPeople(logs as unknown as LogRow[]) : null
    if (request !== feedRequest.current) return
    setFeedFailed(!withUsernames)
    if (!withUsernames) { setLoading(false); timeMark('feed:load total (failed)', loadStart); return }
    setGlobalFeed(withUsernames)
    // Only the default order is cached, which is what a repeat visit opens on.
    if (readSort === DEFAULT_SORT) writeCache(FEED_CACHE_KEY, withUsernames)
    // Comment changes made before this read began are in it now.
    setCommentDeltas(prev => Object.fromEntries(Object.entries(prev).filter(([, d]) => d.at > loadStart)))
    setLoading(false)
    timeMark(`feed:load total (${withUsernames.length} logs)`, loadStart)
  }

  // Which shows you've logged, with any still waiting to sync. Read beside the
  // Feed rather than with it, so it never holds the cards up. If it can't be
  // read, cards offer "+ Log this show" anyway: the log screen finds an
  // earlier log of yours for itself.
  async function readMyLogs(userId: string) {
    const { data, error } = await timeQuery('feed:my-logs', supabase
      .from('logged_shows').select('artist_id, artist_name, stage, day, venue, show_date').eq('user_id', userId))
    if (error) console.error('own logs failed:', error.message)
    const byShow = new Map<string, EditableLog>()
    for (const log of [...getPendingLogs(userId), ...((data ?? []) as EditableLog[])]) {
      byShow.set(log.artist_id, log)
      const night = nightOf(log)
      if (night) byShow.set(night, log)
    }
    setMyLogs({ userId, byShow })
  }

  // The 200 logs for a sort. Each one orders in the database, so the 200 are
  // the right ones: the best rated of everything, not the best of the newest.
  async function readLogs(sortId: FeedSortId, userId: string | null): Promise<{ data: unknown[] | null; error: { message: string } | null }> {
    const logs = () => supabase.from('logged_shows').select(LOG_COLUMNS)
    const newest = { ascending: false }
    const last = { ascending: false, nullsFirst: false }

    switch (sortId) {
      case 'show':
        return timeQuery('feed:logged_shows(show)', logs().order('show_date', last).order('created_at', newest).limit(200))

      case 'high':
      case 'low': {
        const asc = sortId === 'low'
        // show_score() is the two ratings averaged, a function added by hand at
        // the end of supabase-schema.sql. Until that has run, fall back to
        // ordering by Performance and then Venue, which is close, rather than
        // an empty Feed.
        const scored = await timeQuery('feed:logged_shows(score)', logs().order('show_score', { ascending: asc, nullsFirst: false }).order('created_at', newest).limit(200))
        if (!scored.error) return scored
        return timeQuery('feed:logged_shows(score fallback)', logs()
          .order('performance_rating', { ascending: asc, nullsFirst: false })
          .order('venue_rating', { ascending: asc, nullsFirst: false })
          .order('created_at', newest)
          .limit(200))
      }

      case 'tagged': {
        if (!userId) return { data: [], error: null }
        const { data: tagRows, error: tagsError } = await timeQuery('feed:tagged-ids', supabase
          .from('show_tags')
          .select('logged_show_id')
          .eq('tagged_user_id', userId)
          .order('created_at', newest)
          // The ids go back in a URL: a hundred keeps it well short of the
          // limit on a request line.
          .limit(100))
        if (tagsError) return { data: null, error: tagsError }
        const ids = (tagRows ?? []).map(r => r.logged_show_id as string)
        if (ids.length === 0) return { data: [], error: null }
        return timeQuery('feed:logged_shows(tagged)', logs().in('id', ids).order('created_at', newest).limit(200))
      }

      default:
        return timeQuery('feed:logged_shows', logs().order('created_at', newest).limit(200))
    }
  }

  // Each log's poster and the people they tagged (one profiles read), with
  // its likes and comment count, in the shape the cards read. Null when the
  // names can't be read: a stream of "@anonymous" isn't the Feed.
  async function withPeople(logs: LogRow[]): Promise<GlobalLog[] | null> {
    if (logs.length === 0) return []
    const taggedIdsOf = (l: { show_tags?: { tagged_user_id: string | null }[] | null }) =>
      (l.show_tags ?? []).map(t => t.tagged_user_id).filter((id): id is string => !!id)
    const userIds = Array.from(new Set([...logs.map(l => l.user_id), ...logs.flatMap(taggedIdsOf)]))
    const [{ data: profiles, error }, headliners] = await Promise.all([
      timeQuery(`feed:profiles-by-id(${userIds.length} ids)`, supabase.from('profiles').select('id, username, avatar_url').in('id', userIds)),
      headlinersOf(supabase, logs.map(l => l.artist_id)),
    ])
    if (error) return null

    const profileMap: Record<string, { username: string; avatar_url: string | null }> = {}
    profiles?.forEach(p => { profileMap[p.id] = p })

    return logs.map(({ show_tags, show_likes, show_comments, ...l }) => ({
      ...l,
      headliner:  isOpenerId(l.artist_id) ? headliners[nightId(l.artist_id)] : undefined,
      username:   profileMap[l.user_id]?.username ?? null,
      avatar_url: profileMap[l.user_id]?.avatar_url ?? null,
      tagged:     taggedIdsOf({ show_tags }).flatMap(id => profileMap[id] ? [profileMap[id]] : []),
      like_user_ids: (show_likes ?? []).map(r => r.user_id),
      comment_count: show_comments?.[0]?.count ?? 0,
    }))
  }

  // A card's heart and counts: what the last read said, with this visit's own
  // taps laid on top.
  function interactionsOf(item: GlobalLog): Interactions {
    const likers = item.like_user_ids ?? []
    const likedBefore = !!user && likers.includes(user.id)
    const mine = myLikes[item.id]
    const likedByMe = mine ?? likedBefore
    return {
      likeCount:    likers.length + (likedByMe === likedBefore ? 0 : likedByMe ? 1 : -1),
      likedByMe,
      commentCount: Math.max(0, (item.comment_count ?? 0) + (commentDeltas[item.id]?.delta ?? 0)),
    }
  }

  async function toggleLike(item: GlobalLog) {
    if (!user) { setSignUpMode('signup'); return }
    const showId = item.id
    const next = !interactionsOf(item).likedByMe
    setMyLikes(prev => ({ ...prev, [showId]: next }))

    // upsert and an exact delete, so a double tap or a retried request can't
    // trip over the one-like-per-person rule.
    const { error } = next
      ? await supabase.from('show_likes').upsert({ logged_show_id: showId, user_id: user.id }, { onConflict: 'logged_show_id,user_id', ignoreDuplicates: true })
      : await supabase.from('show_likes').delete().eq('logged_show_id', showId).eq('user_id', user.id)

    if (error) {
      console.error('show_likes toggle failed:', error.message)
      // Back to what it was, unless they've tapped again since.
      setMyLikes(prev => {
        if (prev[showId] !== next) return prev
        const rest = { ...prev }
        delete rest[showId]
        return rest
      })
    }
  }

  function bumpCommentCount(showId: string, delta: number) {
    setCommentDeltas(prev => ({ ...prev, [showId]: { delta: (prev[showId]?.delta ?? 0) + delta, at: Date.now() } }))
  }

  // After a block, their logs go now rather than on the next load (which
  // leaves them out anyway, under the logged_shows read policy). The cache
  // too, or a repeat visit would flash them back in before that load.
  function hidePerson(userId: string) {
    if (openReview && typeof openReview === 'object' && openReview.user_id === userId) closeReview()
    const remaining = globalFeed.filter(item => item.user_id !== userId)
    setGlobalFeed(remaining)
    writeCache(FEED_CACHE_KEY, remaining)
    setFollowingIds(prev => {
      const next = new Set(prev)
      next.delete(userId)
      return next
    })
  }

  function dismissBattleCard() {
    setBattleCardDismissed(true)
    if (user) {
      void supabase.from('profiles').update({ battle_card_dismissed: true }).eq('id', user.id)
    }
  }

  function timeAgo(dateStr: string) {
    const diff = Date.now() - new Date(dateStr).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 1)  return 'just now'
    if (mins < 60) return `${mins}m ago`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24)  return `${hrs}h ago`
    return `${Math.floor(hrs / 24)}d ago`
  }

  // Following means nothing without an account, even if ?filter= (from
  // Rankings) asked for it.
  const activeFilter = user ? filterMode : 'all'

  const byPeople = activeFilter === 'following'
    ? globalFeed.filter(item => item.user_id === user?.id || followingIds.has(item.user_id))
    : globalFeed

  // Closest to me puts the logs of the nearest shows first. A log that hasn't
  // been placed yet (no lat/lng) can't be near anything, so it goes last.
  const centre = sort === 'closest' && nearby.active ? nearby.coords : null
  const visibleFeed = centre
    ? [...byPeople].sort((a, b) => distanceFrom(centre, a) - distanceFrom(centre, b))
    : byPeople

  // What didn't load, for when there's nothing to show in its place.
  const failedRead = feedFailed ? 'the feed' : activeFilter === 'following' && followsFailed ? 'who you follow' : null

  // Picking a sort. Tagged-in needs an account, like Following; Closest to me
  // needs a position, which is asked for here if it isn't already on.
  function pickSort(next: FeedSortId) {
    setSortOpen(false)
    if (next === sort) return
    if (next === 'tagged' && !user) { setSignUpMode('signup'); return }
    if (next === 'closest' && !nearby.active) nearby.enable()
    // A sort that reads different logs clears the stream first, so the old
    // order doesn't sit there until the new one lands.
    if ((next === 'closest' ? DEFAULT_SORT : next) !== readSort) { setGlobalFeed([]); setLoading(true) }
    setSort(next)
    setSearchQuery('')
  }

  const sortChanged = sort !== DEFAULT_SORT
  const sortName = FEED_SORTS.find(s => s.id === sort)!.applied
  const sortNote =
    sort === 'closest' && !nearby.active
      ? (nearby.status === 'denied'
          ? 'Gigl can’t see your location, so this is newest first. Allow it in your browser’s site settings.'
          : nearby.status === 'locating'
            ? 'Finding you…'
            : 'Couldn’t get your location, so this is newest first. Tap Sort and Closest to me to try again.')
      : `Sorted by ${sortName}`

  // The open review, from the logs loaded here when it's among them.
  const reviewInFeed = openReviewId ? globalFeed.find(item => item.id === openReviewId) ?? null : null

  // Otherwise it's read on its own (older than the 200 newest, say), once
  // the Feed has loaded without it. Missing means deleted, or hidden from
  // this viewer by a block.
  useEffect(() => {
    setLoneReview(null)
    if (!openReviewId || loading || reviewInFeed) return
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase.from('logged_shows').select(LOG_COLUMNS).eq('id', openReviewId).maybeSingle()
      if (cancelled) return
      // 22P02: the link's id isn't an id at all, so there's no such review.
      if (error && error.code !== '22P02') { setLoneReview('failed'); return }
      if (!data) { setLoneReview('missing'); return }
      const found = await withPeople([data as unknown as LogRow])
      if (!cancelled) setLoneReview(found?.[0] ?? 'failed')
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReviewId, loading, !!reviewInFeed, reviewRetry])

  const openReview = reviewInFeed ?? loneReview

  const artistImage = useArtistImages([
    ...visibleFeed.map(item => item.artist_name ?? ''),
    ...(openReview && typeof openReview === 'object' ? [openReview.artist_name ?? ''] : []),
  ])

  // "+ Log this show" on someone else's log, or "Logged" once you have it,
  // which opens yours to update.
  function logAction(item: GlobalLog) {
    if (authLoading || item.user_id === user?.id) return null
    if (user && myLogs?.userId !== user.id) return null
    const night = nightOf(item)
    const mine = user ? myLogs?.byShow.get(item.artist_id) ?? (night ? myLogs?.byShow.get(night) : undefined) : undefined
    const name = item.artist_name ?? 'this show'
    return mine ? (
      <Link
        href={editLogHref(mine, '/feed')}
        prefetch={false}
        aria-label={`Logged. Update your log of ${name}`}
        className={`${btnQuiet} gap-1 px-3 py-1.5 text-[10px] uppercase tracking-label`}
      >
        <Check className="w-3 h-3" strokeWidth={2.5} />
        Logged
      </Link>
    ) : (
      <Link
        href={logThisShowHref(item, item.username)}
        prefetch={false}
        aria-label={`Log this show: ${name}`}
        className={`${btnSecondary} px-3 py-1.5 text-[11px]`}
      >
        + Log this show
      </Link>
    )
  }

  // One log's card: in the Feed, and on its own in the open review.
  function renderCard(item: GlobalLog, key: string, large = false) {
    const name      = item.artist_name ?? 'Unknown'
    const isMe      = item.user_id === user?.id
    const username  = item.username ?? 'anonymous'
    const hasScore  = item.performance_rating != null && item.venue_rating != null
    const score     = hasScore
      ? computeShowScore(item.performance_rating!, item.venue_rating!)
      : null
    const hasTags   = !!item.tags && item.tags.length > 0
    const mediaUrls = resolveMediaUrls(item).map(resolvePhotoUrl)
    const place     = placeOf(item)
    const profileHref = isMe ? '/profile' : `/u/${username}`

    const itemInteractions = interactionsOf(item)

    // Your own nimino review while it's just the two stars from the QR landing
    // page: it glows and asks you to finish it, until it has a review, a
    // photo, a tag or a tagged friend. Not on the open review (large).
    const finishNimino = isMe && !large && item.artist_id === NIMINO_SHOW_ID
      && !item.review && mediaUrls.length === 0 && !hasTags && Array.isArray(item.tagged) && item.tagged.length === 0
    const editHref = editLogHref({ ...item, artist_name: name }, '/feed')

    return (
      <Card
        key={key}
        flat={finishNimino}
        className={`${large ? 'overflow-hidden flex flex-col min-h-[80dvh]' : 'overflow-hidden'}${finishNimino ? ' !border-[1.8px] !border-[#ffab6a] shadow-[0_0_8px_rgba(255,150,70,.8),0_0_20px_rgba(255,120,40,.6),0_0_44px_rgba(255,100,30,.4)]' : ''}`}
      >
        {finishNimino && <FinishNiminoPrompt editHref={editHref} />}
        {mediaUrls.length > 0 && (
          <div className="border-b-1.5 border-ink">
            <MediaGrid framed={!large} urls={mediaUrls} maxHeight={large ? '52dvh' : 170} wide={large} />
          </div>
        )}

        <div className={`px-3.5 pt-2.5 pb-2.5 space-y-1.5${large ? ' flex-1' : ''}`}>
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Link href={profileHref} aria-label={`@${username}`} className="flex-shrink-0">
                <PersonPhoto name={username} src={item.avatar_url} className="w-7 h-7 text-xs border border-ink/15" />
              </Link>
              <div className="min-w-0">
                <Link href={profileHref} className={`block text-[10.7px] font-semibold truncate ${isMe ? 'text-accent' : 'text-ink'}`}>@{username}</Link>
                {/* The time opens this review on its own, over the Feed. */}
                {item.id ? (
                  <button
                    type="button"
                    onClick={() => setOpenReviewId(item.id)}
                    className="block text-[9.4px] text-ink-muted hover:text-accent"
                  >
                    {timeAgo(item.created_at)}
                  </button>
                ) : (
                  <p className="text-[9.4px] text-ink-muted">{timeAgo(item.created_at)}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {/* Tap for Performance and Venue: the stars are their average. */}
              {hasScore && <ScoreStars performance={item.performance_rating!} venue={item.venue_rating!} size={13} />}
              {/* Text a review to someone. Anyone else's goes straight to
                  Messages with a link that opens it over the Feed (lib/share.ts,
                  app/feed/[id]); your own opens "Text your take" first, for
                  its hide-my-stars switch (components/ShareReviewSheet.tsx). */}
              <button
                type="button"
                onClick={() => isMe && item.username
                  ? setSharing({
                    username: item.username, showId: item.artist_id, artist: name, place,
                    isoDate: item.show_date, imageUrl: artistImage(name), score, review: item.review,
                  })
                  : textReview({ logId: item.id, username: item.username, artist: name, place })}
                aria-label={isMe ? `Text your review of ${name} to friends` : `Text @${username}'s review of ${name} to someone`}
                className="p-1 -m-1 text-ink-faint hover:text-accent"
              >
                <TextBubble className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
              {/* Your own log: edit it here, as on You (lib/editLog.ts). */}
              {isMe && (
                <Link
                  href={editHref}
                  aria-label={`Edit your log of ${name}`}
                  className="p-1 -m-1 text-ink-faint hover:text-accent"
                >
                  <Pencil className="w-3.5 h-3.5" strokeWidth={2} />
                </Link>
              )}
              <ContentMenu kind="log" targetId={item.id} ownerId={item.user_id} ownerName={item.username} onBlocked={hidePerson} />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex-1 min-w-0 space-y-0.5">
              <Link href={`/artist/${item.artist_id}`} className="block font-display text-[17px] font-bold tracking-tight leading-tight">
                {name}
              </Link>
              {/* A festival set's place opens its stage, a show's its venue. */}
              {place && (item.stage
                ? <Link href={`/stage/${encodeURIComponent(item.stage)}`} className="block"><Place compact>{place}</Place></Link>
                : item.venue
                  ? <Link href={venueHref({ name: item.venue, city: item.city })} className="block hover:text-accent"><Place compact>{place}</Place></Link>
                  : <Place compact>{place}</Place>)}
              {item.headliner && <p className="text-[10.2px] text-ink-faint truncate">with {item.headliner}</p>}
            </div>
            <Link href={`/artist/${item.artist_id}`} aria-label={name} className="flex-shrink-0">
              <ArtistPhoto name={name} src={artistImage(name)} className="w-[58px] h-[58px]" iconSize={20}>
                <DateTag isoDate={item.show_date} />
              </ArtistPhoto>
            </Link>
          </div>

          {item.review && (
            <PullQuote compact>
              <ReviewText text={item.review} tagged={(item.tagged ?? []).map(p => p.username)} />
            </PullQuote>
          )}

          {hasTags && (
            <div className="flex flex-wrap gap-1">
              {item.tags!.map(tag => <Chip key={tag} compact>{tag}</Chip>)}
            </div>
          )}

          <WithLine people={item.tagged ?? []} logId={item.id} />
        </div>

        <ReactionBar
          likeCount={itemInteractions.likeCount}
          likedByMe={itemInteractions.likedByMe}
          commentCount={itemInteractions.commentCount}
          onToggleLike={() => toggleLike(item)}
          onOpenLikers={() => setActiveLikers(item.id)}
          onOpenComments={() => setActiveComments(item.id)}
          action={logAction(item)}
        />
      </Card>
    )
  }

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      <AppHeader>
        <Logo href="/feed" />
      </AppHeader>

      {/* Everything up here stays put while a search is on, and only the
          stream below gives way to results: hiding anything above the box
          would slide it up under the finger mid-word. */}
      <div className="px-5 pt-3 space-y-3">
        {tour.active && !tourNudge && !tourPillShut && (
          <FirstRunPill guide={tour.guide} onClose={() => setTourPillShut(true)} />
        )}

        {/* Sent on from gigl.space, where they may have been signed in. It
            stands in for the welcome below until they sign in or close it.
            It opens the sign-in page rather than the sheet, which has no
            Google: signing in another way makes a second, empty account. */}
        {moved.open && !tour.engaged && (
          <Card className="relative px-4 py-3.5">
            <h2 className="pr-7 font-display text-xl font-bold tracking-tight leading-tight">
              Gigl moved to gigl.show
            </h2>
            <p className="mt-1 text-[13px] leading-snug text-ink-muted">
              Sign in the way you did before to see your shows.
            </p>
            <Link href="/auth" className={`${btnPrimary} mt-3 px-4 py-2.5 text-[11px]`}>
              Sign in
            </Link>
            <button type="button" onClick={moved.close} aria-label="Close" className="absolute right-2 top-2 p-2 text-ink-muted">
              <X className="w-4 h-4" strokeWidth={2} />
            </button>
          </Card>
        )}

        {/* The front door for someone who scanned a code: what this is, and
            that writing a log doesn't need an account until it's posted. */}
        {!authLoading && !user && !tourHeld && (
          <Card className="px-4 py-3.5">
            <h2 className="font-display text-xl font-bold tracking-tight leading-tight">
              Rate the shows you&apos;ve been to
            </h2>
            <p className="mt-1 text-[13px] leading-snug text-ink-muted">
              See what everyone thought, then add your own. You only need an account when you post.
            </p>
            <div className="mt-3 flex items-center gap-4">
              <Link href="/log" className={`${btnPrimary} px-4 py-2.5 text-[11px]`}>
                <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                Log a show
              </Link>
              <button
                type="button"
                onClick={() => setSignUpMode('signin')}
                className="text-[12px] font-semibold text-ink underline underline-offset-[3px]"
              >
                I have an account
              </button>
            </div>
          </Card>
        )}

        <ReviewReminders />

        {/* The filter bar, then the search under it, the same order as
            Rankings. Picking a filter mid-search brings the stream back,
            since that's what the filter is for. */}
        <div className="space-y-2.5">
          <FeedTabs
            filter={activeFilter}
            onFilterChange={next => {
              if (next === 'following' && !user) { setSignUpMode('signup'); return }
              setFilterMode(next)
              setSearchQuery('')
            }}
          />
          <div className="flex items-stretch gap-2">
            <div className="flex-1 min-w-0">
              <FeedSearchBar value={searchQuery} onChange={setSearchQuery} />
            </div>
            {/* Search looks everywhere, so the sort sits out while it's on.
                The button stays put, dimmed, so the box doesn't move. */}
            <PromptButton label="Sort" icon={ArrowUpDown} on={sortChanged} disabled={searching} onClick={() => setSortOpen(true)} />
          </div>
          {sortChanged && !searching && (
            <AppliedLine clearLabel="Reset" onClear={() => pickSort(DEFAULT_SORT)}>{sortNote}</AppliedLine>
          )}
        </div>
      </div>

      {searching ? <FeedSearchResults query={searchQuery} /> : <main className="px-5 pt-4 space-y-4">
        {loading && <LoadingLabel />}

        {battleMode.on && battleModeUnlocked && !battleCardDismissed && (
          <BattleModeCard onDismiss={dismissBattleCard} onEnter={() => router.push('/battle')} />
        )}

        {!loading && visibleFeed.length === 0 && failedRead && (
          <LoadFailed what={failedRead} onRetry={() => fetchFeed(user?.id ?? null)} />
        )}

        {!loading && visibleFeed.length === 0 && !failedRead && (
          <EmptyState>
            {sort === 'tagged'
              ? 'Nobody has tagged you in a show yet. When someone does, it lands here.'
              : activeFilter === 'following'
                ? 'No activity yet from people you follow.'
                : 'No ratings yet. Be the first to log a show.'}
          </EmptyState>
        )}

        {visibleFeed.map((item, i) => {
          const card = renderCard(item, item.id || `${item.user_id}-${item.artist_id}-${i}`)
          return i === 0 ? <div key={`tour-${item.id || i}`} data-tour="mycard">{card}</div> : card
        })}
      </main>}

      <BottomNav />

      {sortOpen && <FeedSortSheet sort={sort} onPick={pickSort} onClose={() => setSortOpen(false)} />}

      {tour.active && tourNudge && (
        <FirstRunGuide step="nudge" guide={tour.guide} anchors={['log']} tap="Tap Log" onSkipTour={tour.finish} />
      )}
      {/* Out of the way while "Text your take" is open: the card would cover the sheet. */}
      {tour.posted && !sharing && (
        <FirstRunGuide step="after" guide={tour.guide} anchors={['mycard']} action={{ label: 'Done', onClick: tour.finish }} onSkipTour={tour.finish} />
      )}

      {openReviewId && (
        <ReviewPopup label="Review" onClose={closeReview}>
          {openReview === null ? (
            <Card><LoadingLabel /></Card>
          ) : openReview === 'missing' ? (
            <EmptyState>This review isn&apos;t on Gigl any more.</EmptyState>
          ) : openReview === 'failed' ? (
            <LoadFailed what="this review" onRetry={() => setReviewRetry(n => n + 1)} />
          ) : (
            renderCard(openReview, `open-${openReview.id}`, true)
          )}
        </ReviewPopup>
      )}

      {sharing && <ShareReviewSheet review={sharing} onClose={closeShare} />}

      {activeLikers && <LikersSheet loggedShowId={activeLikers} onClose={closeLikers} />}

      {activeComments && (
        <CommentsModal
          loggedShowId={activeComments}
          onClose={() => setActiveComments(null)}
          onCountChange={delta => bumpCommentCount(activeComments, delta)}
          onNeedAccount={() => setSignUpMode('signup')}
        />
      )}

      {/* Nothing to finish on sign-in: the feed refetches as the signed-in
          user on its own, which is enough to light up their reactions. */}
      {signUpMode && (
        <SignUpSheet
          title={signUpMode === 'signin' ? 'Good to have you back' : 'Join in'}
          blurb="Make an account to react, comment and follow people. It's also how you post your own logs."
          initialMode={signUpMode}
          onClose={() => setSignUpMode(null)}
          onSignedIn={() => setSignUpMode(null)}
        />
      )}
    </div>
  )
}

export default function FeedPage() {
  return (
    <Suspense fallback={null}>
      <FeedInner />
    </Suspense>
  )
}

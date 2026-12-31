'use client'

import { useCallback, useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Camera, Check, ImagePlus, Loader2, Pencil, Share2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { countNights } from '@/lib/openers'
import { showScore } from '@/lib/rating'
import { CENTRED, framingStyle, readFraming, resolveMediaUrls, withFraming, type Framing } from '@/lib/media'
import { PhotoFramer } from '@/components/PhotoFramer'
import { waitForPendingFlush } from '@/lib/pendingLogs'
import { clearFormDraft } from '@/lib/formDraft'
import { BlockedPeople } from '@/components/BlockedPeople'
import { LoadFailed } from '@/components/LoadFailed'
import { MediaGrid } from '@/components/MediaGrid'
import { UserSearch } from '@/components/UserSearch'
import { SavedShowsSection } from '@/components/SavedShowsSection'
import { NotificationsBell } from '@/components/NotificationsSection'
import { WrappedWelcome } from '@/components/wrapped/WrappedWelcome'
import { BattleRecordBadge } from '@/components/BattleRecordBadge'
import { editLogHref } from '@/lib/editLog'
import { deleteLog } from '@/lib/deleteLog'
import { useBattleMode } from '@/lib/battleMode'
import { VideoPlayer } from '@/components/VideoPlayer'
import { LOCAL_STORAGE_KEY } from '@/lib/festivals'
import { useAuth } from '@/components/AuthProvider'
import { AppHeader } from '@/components/AppHeader'
import BottomNav from '@/components/BottomNav'
import { Logo } from '@/components/Logo'
import { MyProfileSong } from '@/components/ProfileSong'
import {
  ArtistPhoto, Card, Chip, DateTag, EmptyState, ErrorNote, Label, PersonPhoto, Place, PullQuote, Stars, Stat, placeOf,
  btnPrimary, btnQuiet, btnSecondary, fieldInput, inputBox,
} from '@/components/ui'
import { timeQuery, timeMark } from '@/lib/queryTiming'
import { NAME_RULES_TEXT, USERNAME_RULES_TEXT, isValidFullName, isValidUsername, normalizeFullName, normalizeUsername } from '@/lib/username'
import { starOut } from '@/lib/blockedWords'
import { USERNAME_SET_EVENT } from '@/lib/usernameSet'
import { uploadAvatar, removeAvatar } from '@/lib/avatar'
import { uploadFile } from '@/lib/mediaUpload'
import { updateMyProfile } from '@/lib/useMyProfile'
import { useArtistImages } from '@/lib/useArtistImages'
import { SUPPORT_MAILTO } from '@/lib/contact'
import { TaggedInList } from '@/components/TagDisplay'
import { ShareReviewSheet, type SharedReview } from '@/components/ShareReviewSheet'
import { TextBubble } from '@/components/icons/TextBubble'
import { HistoryControls, NoHistoryMatches, TimelineList, useShowHistory, type HistoryPerson } from '@/components/ShowHistory'
import { loadTagsForLogs, loadTaggedIn, type TaggedInLog } from '@/lib/tags'
import { readCache, writeCache } from '@/lib/staleCache'

const SUPABASE_STORAGE = 'https://djjqrjljgwnvwwzbbevp.supabase.co/storage/v1/object/public/show-photos'
const TAGS = ['transcendent', 'intimate', 'chaotic', 'nostalgic', 'epic', 'euphoric', 'sleeper hit', 'top 3', 'made me cry', 'peak performance']

function getVideoDuration(file: File): Promise<number> {
  return new Promise(resolve => {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => { URL.revokeObjectURL(video.src); resolve(video.duration) }
    video.onerror = () => resolve(0)
    video.src = URL.createObjectURL(file)
  })
}

function isVideoUrl(url: string): boolean {
  const ext = url.split('?')[0].split('.').pop()?.toLowerCase()
  return ['mp4', 'mov', 'webm', 'm4v', 'avi'].includes(ext ?? '')
}

// Some phones hand over a video with no type, so the name counts too.
function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name)
}

function resolvePhotoUrl(url: string | null): string | null {
  if (!url) return null
  if (url.startsWith('http')) return url
  return `${SUPABASE_STORAGE}/${url}`
}

interface Show {
  id:                  string
  artist_id:           string
  artist_name:         string
  stage:               string | null
  day:                 string | null
  venue:               string | null
  show_date:           string | null
  performance_rating:  number | null
  venue_rating:        number | null
  crowd_rating:        number | null
  review:              string | null
  tags:                string[] | null
  photo_url:           string | null
  media_urls:          string[] | null
}

interface Profile {
  username:            string
  display_name:        string
  avatar_url:          string | null
  battle_mode_unlocked: boolean
}

// Last visit's You, per account, shown instantly on the next one
// (lib/staleCache.ts) while the fresh read runs.
const PROFILE_CACHE_KEY = 'gigl_profile_cache'
interface ProfileCache {
  profile:    Profile
  shows:      Show[]
  followers:  number
  following:  number
  taggedIn:   TaggedInLog[]
  withPeople: Record<string, HistoryPerson[]>
}

const NO_SHOWS: Show[] = []

export default function ProfilePage() {
  const router = useRouter()
  const supabase = createClient()
  const { user, loading: authLoading } = useAuth()

  const [profile, setProfile]               = useState<Profile | null>(null)
  // Null until they've been read (or painted from last visit), so a read that
  // failed is never shown as no shows.
  const [loadedShows, setShows]             = useState<Show[] | null>(null)
  const shows = loadedShows ?? NO_SHOWS
  const [loading, setLoading]               = useState(true)
  // Bumped by Try again, which reads everything afresh.
  const [attempt, setAttempt]               = useState(0)
  const [copied, setCopied]                 = useState(false)
  const [editingId, setEditingId]           = useState<string | null>(null)
  const [sharing, setSharing]               = useState<SharedReview | null>(null)
  const closeShare = useCallback(() => setSharing(null), [])
  const [editReview, setEditReview]         = useState('')
  const [editTags, setEditTags]             = useState<string[]>([])
  // Logs whose edit is being saved. A big upload can run for minutes, and other
  // logs may be opened and saved meanwhile.
  const [savingIds, setSavingIds]           = useState<Set<string>>(new Set())
  const [editError, setEditError]           = useState<string | null>(null)
  // Counts editors opened, so a late save only closes the one it came from.
  const editorOpened                        = useRef(0)
  const [editPhotoFile, setEditPhotoFile]   = useState<File | null>(null)
  const [editPhotoPreview, setEditPhotoPreview] = useState<string | null>(null)
  // How that photo is framed on its card, and whether the sheet for it is up.
  const [editFraming, setEditFraming]       = useState<Framing>(CENTRED)
  const [adjusting, setAdjusting]           = useState(false)
  // The stored URL the editor opened with. What's on screen can be older than
  // what's saved (it paints from a cache), so Save writes media only for what
  // was changed here.
  const [editOpened, setEditOpened]         = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingShow, setDeletingShow]       = useState(false)
  const [battleMap, setBattleMap] = useState<Record<string, { wins: number; losses: number }>>({})
  // The /admin switch (lib/battleMode.ts): off hides the win-loss badges.
  const battleMode = useBattleMode()
  // Null until read: a dash, not a 0.
  const [followerCount, setFollowerCount]   = useState<number | null>(null)
  const [followingCount, setFollowingCount] = useState<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const [avatarBusy, setAvatarBusy]         = useState(false)
  const [avatarError, setAvatarError]       = useState<string | null>(null)
  // The name and username editor under the photo.
  const [editingName, setEditingName]       = useState(false)
  // "Edit profile" opens the photo and username controls.
  const [manage, setManage] = useState(false)
  const [nameDraft, setNameDraft]           = useState('')
  const [handleDraft, setHandleDraft]       = useState('')
  const [nameError, setNameError]           = useState<string | null>(null)
  const [nameBusy, setNameBusy]             = useState(false)
  const [taggedIn, setTaggedIn]             = useState<TaggedInLog[]>([])
  // Who you went with, per log, for the Timeline's "with" line.
  const [withPeople, setWithPeople]         = useState<Record<string, HistoryPerson[]>>({})

  // Taking yourself off someone else's log. If their review still has your
  // @name, saving that log again would tag you again.
  const [untagError, setUntagError]         = useState<string | null>(null)
  async function untagMe(log: TaggedInLog) {
    if (!user) return
    setUntagError(null)
    setTaggedIn(prev => prev.filter(t => t.logId !== log.logId))
    const { error } = await supabase.from('show_tags').delete().eq('logged_show_id', log.logId).eq('tagged_user_id', user.id)
    if (error) {
      console.error('untagging yourself failed:', error.message)
      setTaggedIn(prev => [...prev, log])
      setUntagError(`Couldn't take you off that ${log.artistName} log. Try again.`)
    }
  }

  useEffect(() => {
    if (authLoading) return
    if (!user) { router.push('/auth'); return }

    let live = true
    const cacheKey = `${PROFILE_CACHE_KEY}:${user.id}`

    // What this phone saw last time, straight away, while the fresh read
    // below is in flight (the Feed does the same, lib/staleCache.ts).
    const cached = readCache<ProfileCache>(cacheKey)
    if (cached) {
      setProfile(cached.profile)
      setShows(cached.shows)
      setFollowerCount(cached.followers)
      setFollowingCount(cached.following)
      setTaggedIn(cached.taggedIn)
      setWithPeople(cached.withPeople)
      setLoading(false)
    }

    async function load(userId: string) {
      const loadStart = Date.now()

      // Everything at once rather than one after another: this used to be
      // eight round trips back to back, and the page waited for all of them.
      const profileQ = timeQuery('profile:profiles', supabase.from('profiles').select('username, display_name, avatar_url, battle_mode_unlocked').eq('id', userId).single())
      const showsQ = timeQuery('profile:logged_shows', supabase.from('logged_shows').select('*').eq('user_id', userId))
      const followersQ = timeQuery('profile:followers', supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', userId))
      const followingQ = timeQuery('profile:following', supabase.from('follows').select('following_id', { count: 'exact', head: true }).eq('follower_id', userId))
      const taggedQ = loadTaggedIn(supabase, userId).catch(() => null)
      // Who you went with needs the log ids, so it starts as soon as the logs
      // arrive, alongside everything else.
      const peopleQ = showsQ.then(({ data }) => loadWithPeople((data || []).map(s => s.id))).catch(() => ({}))
      // This viewer's own battle record per artist - never another user's,
      // and never blended into performance_rating/venue_rating/crowd_rating.
      const battleQ = timeQuery('profile:battle_records', supabase.from('battle_records').select('artist_id, wins, losses').eq('user_id', userId))

      // The page shows as soon as the profile and the logs are in; the rest
      // fills in behind it.
      // A read that failed changes nothing: what was on screen stays, and
      // with nothing there the page says it couldn't load.
      const [{ data: prof }, { data: showData, error: showsError }] = await Promise.all([profileQ, showsQ])
      if (!live) return
      const sorted = showsError ? null : (showData || []).slice().sort((a, b) => showScore(b) - showScore(a))
      if (prof) setProfile(prof)
      if (sorted) setShows(sorted)
      setLoading(false)
      timeMark(`profile:first paint (${sorted ? `${sorted.length} shows` : 'shows failed'})`, loadStart)

      const [{ count: followers, error: followersError }, { count: following, error: followingError }, tagged, people, { data: battleRows }] =
        await Promise.all([followersQ, followingQ, taggedQ, peopleQ, battleQ])
      if (!live) return
      const map: Record<string, { wins: number; losses: number }> = {}
      battleRows?.forEach(r => { map[r.artist_id] = { wins: r.wins, losses: r.losses } })
      setBattleMap(map)
      if (!followersError) setFollowerCount(followers ?? 0)
      if (!followingError) setFollowingCount(following ?? 0)
      if (tagged) setTaggedIn(tagged)
      if (sorted) setWithPeople(people)
      timeMark('profile:load total', loadStart)

      // Only a whole read is kept for next time.
      if (prof && sorted && tagged && !followersError && !followingError) {
        writeCache<ProfileCache>(cacheKey, {
          profile: prof, shows: sorted, followers: followers ?? 0, following: following ?? 0,
          taggedIn: tagged, withPeople: people,
        })
      }
    }
    load(user.id)
    return () => { live = false }
  }, [authLoading, user, router, attempt])

  function retry() {
    setLoading(true)
    setAttempt(n => n + 1)
  }

  // The people tagged on each of your logs, with their handles and photos.
  async function loadWithPeople(logIds: string[]): Promise<Record<string, HistoryPerson[]>> {
    const tagged = await loadTagsForLogs(supabase, logIds)
    const ids = Array.from(new Set(Object.values(tagged).flat()))
    if (ids.length === 0) return {}
    const { data: people } = await supabase.from('profiles').select('id, username, avatar_url').in('id', ids)
    const personOf = new Map((people ?? []).map(p => [p.id as string, { username: p.username as string, avatar_url: p.avatar_url as string | null }]))
    const result: Record<string, HistoryPerson[]> = {}
    for (const [logId, userIds] of Object.entries(tagged)) {
      result[logId] = userIds.flatMap(id => personOf.get(id) ?? [])
    }
    return result
  }

  // Your own profile link rather than the home page, so whoever joins from it
  // lands on someone to follow.
  async function invite() {
    if (!profile) return
    const url = `${window.location.origin}/u/${profile.username}`

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Gigl', text: 'Join me on Gigl', url })
      } catch {
        // user backed out of the native share sheet — nothing to do
      }
      return
    }

    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  async function signOut() {
    await supabase.auth.signOut()
    localStorage.removeItem(LOCAL_STORAGE_KEY)
    router.push('/')
  }

  function startEdit(show: Show) {
    editorOpened.current += 1
    setEditingId(show.id)
    setEditReview(show.review || '')
    setEditTags(show.tags || [])
    setEditPhotoFile(null)
    const opened = resolveMediaUrls(show)[0] ?? null
    setEditOpened(opened)
    setEditPhotoPreview(resolvePhotoUrl(opened))
    setEditFraming(readFraming(opened ?? ''))
    setAdjusting(false)
    setConfirmDeleteId(null)
    setEditError(null)
  }

  // Counts as a new editor, so a save still running speaks up if it fails.
  function closeEditor() {
    editorOpened.current += 1
    setEditingId(null)
  }

  // The shape the photo takes on its Feed card (MediaGrid).
  const cardAspect = (show: Show) => (resolveMediaUrls(show).length > 1 ? 8 / 5 : 2 / 1)

  async function saveEdit(showId: string, artistId: string) {
    const editor = editorOpened.current
    setSavingIds(ids => new Set(ids).add(showId))
    setEditError(null)
    // What to say about the photo once the words are known to be in.
    let photoNote: string | null = null
    const review = starOut(editReview.trim()) || null
    const reworded = review !== (shows.find(s => s.id === showId)?.review ?? null)
    const tags   = editTags.length > 0 ? editTags : null
    let photoUrl: string | null | undefined = undefined
    let wordsSaved = false

    if (editPhotoFile) {
      if (user) {
        // The words go first: closing the app mid-upload mustn't lose them.
        wordsSaved = !(await supabase.from('logged_shows').update({ review, tags }).eq('id', showId)).error
        if (wordsSaved) setShows(prev => prev && prev.map(s => (s.id === showId ? { ...s, review, tags } : s)))
        const ext  = editPhotoFile.name.split('.').pop()
        const path = `${user.id}/${artistId}-${Date.now()}.${ext}`
        const uploadError = await uploadFile(supabase, 'show-photos', path, editPhotoFile, editPhotoFile.type)
        if (uploadError === null) {
          const { data: urlData } = supabase.storage.from('show-photos').getPublicUrl(path)
          photoUrl = isVideoFile(editPhotoFile) ? urlData.publicUrl : withFraming(urlData.publicUrl, editFraming)
        } else {
          console.error('profile: photo upload failed:', uploadError)
          photoNote = "Your changes are saved, but the photo didn't upload. Check your connection and try again; very large files (over 50 MB) can't be uploaded."
        }
      }
    } else if (editPhotoPreview === null && editOpened) {
      photoUrl = null
    }

    // Not written again once saved, so a late finish can't undo a newer edit.
    const update: Record<string, unknown> = wordsSaved ? {} : { review, tags }
    if (photoUrl !== undefined) {
      // This editor shows the log's first photo or video, so replacing or
      // removing acts on that one alone. The log is read as it is now, so
      // nothing else on it is dropped.
      await waitForPendingFlush()
      const { data: row } = await supabase.from('logged_shows').select('photo_url, media_urls').eq('id', showId).maybeSingle()
      const stored = row ? resolveMediaUrls(row) : []
      const shown = editOpened && withFraming(editOpened, CENTRED)
      const others = stored.filter(url => withFraming(url, CENTRED) !== shown)
      if (!row) {
        photoNote = "Your words are saved, but the photo wasn't changed. Check your connection and try again."
      } else if (shown && others.length === stored.length) {
        // The one shown here has gone since this list was loaded.
        photoNote = "Your words are saved, but the photo wasn't changed: it isn't the one on the log now. Reload and try again."
      } else {
        const media = photoUrl ? [photoUrl, ...others] : others
        update.photo_url  = media[0] ?? null
        update.media_urls = media.length > 0 ? media : null
      }
    } else if (!editPhotoFile && editOpened && !isVideoUrl(editOpened)
      && withFraming(editOpened, editFraming) !== withFraming(editOpened, readFraming(editOpened))) {
      // Only the framing changed. This editor shows the first item alone, so
      // read the log as it is now and change that one URL: writing back the
      // list on screen could drop something added since it was loaded.
      await waitForPendingFlush()
      const { data: row } = await supabase.from('logged_shows').select('photo_url, media_urls').eq('id', showId).maybeSingle()
      const [first, ...rest] = row ? resolveMediaUrls(row) : []
      if (first && withFraming(first, CENTRED) === withFraming(editOpened, CENTRED)) {
        update.photo_url  = withFraming(first, editFraming)
        update.media_urls = [update.photo_url, ...rest]
      } else {
        photoNote = "Your changes are saved, but the photo's new framing wasn't. Reload and try again."
      }
    }

    const { error } = Object.keys(update).length > 0
      ? await supabase.from('logged_shows').update(update).eq('id', showId)
      : { error: null }
    if (!error) {
      // Notes typed on the log screen and never saved are older than these.
      if (user && reworded) clearFormDraft(user.id, artistId)
      setShows(prev => prev && prev.map(s =>
        s.id === showId
          ? { ...s, ...(update as Partial<Show>), ...(wordsSaved ? {} : { review, tags }) }
          : s
      ))
      // startEdit clears the picked file for whichever editor comes next.
      if (editorOpened.current === editor) setEditingId(null)
      if (photoNote) alert(photoNote)
    } else {
      console.error('profile: saving an edit failed:', error.message)
      const failure = wordsSaved
        ? "Your words are saved, but the photo wasn't changed. Try again."
        : "Couldn't save that. Try again."
      // In the editor it came from, or over whatever has been opened since.
      if (editorOpened.current === editor) setEditError(failure)
      else alert(failure)
    }
    setSavingIds(ids => { const next = new Set(ids); next.delete(showId); return next })
  }

  // Through the server (lib/deleteLog.ts): a log that was in a battle can't
  // be deleted from here. Same delete as on the Update log screen.
  async function deleteShow(show: Show) {
    if (!user || deletingShow) return
    setDeletingShow(true)
    const failure = await deleteLog(user.id, show.id, show.artist_id)
    setDeletingShow(false)
    if (failure) { alert(failure); return }
    setShows(prev => prev && prev.filter(s => s.id !== show.id))
    setEditingId(null)
    setConfirmDeleteId(null)
  }

  const ratedShows = shows.filter(s => s.performance_rating != null && s.venue_rating != null)
  const avgScore = ratedShows.length > 0
    ? ratedShows.reduce((acc, s) => acc + showScore(s), 0) / ratedShows.length
    : 0

  async function changeAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !user || !profile) return
    setAvatarBusy(true)
    setAvatarError(null)
    try {
      const url = await uploadAvatar(supabase, user.id, file, profile.avatar_url)
      setProfile(p => p ? { ...p, avatar_url: url } : p)
      updateMyProfile(user.id, { avatar_url: url })
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Upload failed.')
    } finally {
      setAvatarBusy(false)
    }
  }

  function startEditingName() {
    setNameDraft(profile?.display_name ?? '')
    setHandleDraft(profile?.username ?? '')
    setNameError(null)
    setEditingName(true)
  }

  async function saveName() {
    if (!user || !profile) return
    const display = normalizeFullName(nameDraft)
    const handle = normalizeUsername(handleDraft)
    if (!display) { setNameError('Add your name so friends can find you.'); return }
    if (!handle) { setNameError('Pick a username.'); return }
    if (display !== profile.display_name && !isValidFullName(display)) { setNameError(NAME_RULES_TEXT); return }
    // What they already have stays theirs, whatever has been reserved since.
    if (handle !== profile.username && !isValidUsername(handle)) { setNameError(USERNAME_RULES_TEXT); return }
    setNameBusy(true)
    setNameError(null)
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: display, username: handle, username_set: true })
      .eq('id', user.id)
    setNameBusy(false)
    if (error) {
      // 23514: the database's own check on names (end of supabase-schema.sql).
      setNameError(error.code === '23505' ? 'That username is taken. Try another.'
        : error.code === '23514' ? error.message
        : "Couldn't save that. Try again.")
      return
    }
    setProfile(p => p ? { ...p, display_name: display, username: handle } : p)
    updateMyProfile(user.id, { display_name: display, username: handle })
    window.dispatchEvent(new Event(USERNAME_SET_EVENT))
    setEditingName(false)
  }

  async function clearAvatar() {
    if (!user || !profile) return
    setAvatarBusy(true)
    setAvatarError(null)
    try {
      await removeAvatar(supabase, user.id, profile.avatar_url)
      setProfile(p => p ? { ...p, avatar_url: null } : p)
      updateMyProfile(user.id, { avatar_url: null })
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Removing your photo failed.')
    } finally {
      setAvatarBusy(false)
    }
  }

  const artistImage = useArtistImages([...shows.map(s => s.artist_name), ...taggedIn.map(t => t.artistName)])
  const history = useShowHistory(shows)

  if (loading) return (
    <div className="min-h-screen bg-paper flex items-center justify-center">
      <div className="w-7 h-7 rounded-full border-2 border-accent border-t-transparent animate-spin" />
      <BottomNav />
    </div>
  )

  const name = profile?.display_name || profile?.username || ''

  const footer = (
    <footer className="pt-2 pb-4 flex flex-wrap justify-center gap-x-4 gap-y-2 text-[11px] text-ink-faint">
      <button type="button" onClick={signOut} className="underline underline-offset-[3px]">Sign out</button>
      <BlockedPeople className="underline underline-offset-[3px]" />
      <Link href="/privacy" className="underline underline-offset-[3px]">Privacy Policy</Link>
      <Link href="/terms" className="underline underline-offset-[3px]">Terms of Service</Link>
      <a href={SUPPORT_MAILTO} className="underline underline-offset-[3px]">Contact us</a>
      <Link href="/delete-account" className="underline underline-offset-[3px]">Delete account</Link>
    </footer>
  )

  // Signing out has to work whatever didn't load.
  if (!profile) return (
    <div className="min-h-full bg-paper text-ink pb-6">
      <AppHeader showProfile={false}>
        <Logo href="/feed" />
      </AppHeader>
      <div className="px-5 pt-7 space-y-4">
        <LoadFailed what="your profile" note="Nothing's been lost." onRetry={retry} />
        {footer}
      </div>
      <BottomNav />
    </div>
  )

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      {/* Your own profile, so the header carries an invite button rather than your photo. */}
      <AppHeader showProfile={false}>
        <Logo href="/feed" />
        <button
          type="button"
          onClick={invite}
          className={`${btnSecondary} shadow-riso px-2.5 py-2 text-[10px] whitespace-nowrap`}
        >
          {copied ? <Check className="w-3.5 h-3.5" strokeWidth={2.5} /> : <Share2 className="w-3.5 h-3.5" strokeWidth={2} />}
          {copied ? 'Link copied' : 'Invite friends to Gigl'}
        </button>
      </AppHeader>

      <div className="px-5 pt-7 space-y-4">
        <Card className="relative p-4 space-y-3">
          {/* One row, centred: photo, name and username, and the song tile
              (a third of the row) all share the same middle line. */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={avatarBusy}
              aria-label={profile?.avatar_url ? 'Change profile photo' : 'Add a profile photo'}
              className="relative flex-shrink-0"
            >
              <PersonPhoto name={name} src={profile?.avatar_url} className="w-12 h-12 text-lg border-1.5 border-ink shadow-riso" />
              <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-accent text-cream border-1.5 border-ink flex items-center justify-center">
                {avatarBusy
                  ? <Loader2 className="w-3 h-3 animate-spin" strokeWidth={2.5} />
                  : <Camera className="w-3 h-3" strokeWidth={2.5} />}
              </span>
            </button>
            <input ref={avatarInputRef} type="file" accept="image/*" className="hidden" onChange={changeAvatar} />
            <div className="flex-1 min-w-0">
              <h1 className="font-display text-lg font-bold tracking-tight leading-tight line-clamp-2 break-words">{profile?.display_name}</h1>
              <p className="text-[11px] text-ink-muted whitespace-nowrap">
                @{profile?.username} ·{' '}
                <button type="button" onClick={() => setManage(m => !m)} aria-expanded={manage} className="text-ink-faint underline underline-offset-[3px]">
                  {manage ? 'Done' : 'Edit profile'}
                </button>
              </p>
              {manage && (
                <div className="mt-1 flex flex-col items-start gap-0.5">
                  {profile?.avatar_url ? (
                    <button type="button" onClick={clearAvatar} disabled={avatarBusy} className="text-[11px] text-ink-faint underline underline-offset-[3px]">
                      Remove photo
                    </button>
                  ) : (
                    <button type="button" onClick={() => avatarInputRef.current?.click()} disabled={avatarBusy} className="text-[11px] font-semibold text-accent">
                      + Add a photo
                    </button>
                  )}
                  {!editingName && (
                    <button type="button" onClick={startEditingName} className="text-[11px] text-ink-faint underline underline-offset-[3px]">
                      Edit username
                    </button>
                  )}
                </div>
              )}
            </div>
            {/* Your profile song, in a tile on the right. */}
            {user && <MyProfileSong userId={user.id} compact />}
          </div>

          {/* All four numbers in one row under the name, so the name has the
              full width and stops wrapping. */}
          <div className="grid grid-cols-4 items-center border-y border-ink/10 py-2.5">
            <Stat value={loadedShows ? countNights(shows) : '—'} label="Gigs" />
            <div className="flex border-l border-ink/10">
              <Stat
                value={ratedShows.length > 0 ? <Stars score={avgScore} size={11} /> : <span className="text-accent">—</span>}
                label="Rating"
              />
            </div>
            <Link href={profile ? `/u/${profile.username}/followers` : '#'} className="flex border-l border-ink/10">
              <Stat value={followerCount ?? '—'} label="Followers" />
            </Link>
            <Link href={profile ? `/u/${profile.username}/following` : '#'} className="flex border-l border-ink/10">
              <Stat value={followingCount ?? '—'} label="Following" />
            </Link>
          </div>

          {avatarError && <ErrorNote>{avatarError}</ErrorNote>}

          {editingName && (
            <form onSubmit={e => { e.preventDefault(); void saveName() }} className="space-y-2" data-no-pull-refresh>
              <label className={`${inputBox} block px-4 py-2.5 focus-within:ring-2 focus-within:ring-accent/40`}>
                <span className="block mb-1 font-mono text-[11.5px] font-bold uppercase text-ink-muted">Full name</span>
                <input value={nameDraft} onChange={e => setNameDraft(e.target.value)} maxLength={60} autoComplete="name" className={fieldInput} />
              </label>
              <label className={`${inputBox} block px-4 py-2.5 focus-within:ring-2 focus-within:ring-accent/40`}>
                <span className="block mb-1 font-mono text-[11.5px] font-bold uppercase text-ink-muted">Username</span>
                <input
                  value={handleDraft}
                  onChange={e => setHandleDraft(e.target.value)}
                  autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username"
                  className={fieldInput}
                />
              </label>
              {nameError && <ErrorNote>{nameError}</ErrorNote>}
              <div className="flex items-center gap-4">
                <button type="submit" disabled={nameBusy} className={`${btnPrimary} px-5 py-2.5 text-[11px]`}>
                  {nameBusy ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={() => setEditingName(false)} disabled={nameBusy} className="text-[12px] font-semibold text-ink-muted">
                  Cancel
                </button>
              </div>
            </form>
          )}

          <UserSearch />

          {/* The bell on the corner; its popover holds your notifications. */}
          <NotificationsBell username={profile?.username ?? null} />
        </Card>

        <WrappedWelcome />

        <SavedShowsSection />

        <section className="space-y-3">
          <Label>My shows</Label>

          {!loadedShows ? (
            <LoadFailed what="your shows" note="Nothing's been lost." onRetry={retry} />
          ) : shows.length === 0 ? (
            <EmptyState>
              <p className="mb-4">No shows logged yet</p>
              <Link href="/log" className={`${btnPrimary} px-6 py-3 text-xs`}>Log your first show →</Link>
            </EmptyState>
          ) : (
            <>
            <HistoryControls history={history} />
            {history.filtered.length === 0 ? (
              <NoHistoryMatches onClear={history.clear} />
            ) : history.view === 'timeline' ? (
              <TimelineList
                groups={history.timeline}
                artistImage={artistImage}
                mediaOf={show => resolveMediaUrls(show).map(u => resolvePhotoUrl(u)!)}
                peopleOf={show => withPeople[show.id] ?? []}
                hrefOf={show => `/artist/${encodeURIComponent(show.artist_id)}`}
                editHrefOf={show => editLogHref(show, '/profile')}
                onTop={year => { history.setYear(year); history.setView('ranked') }}
              />
            ) : (
            <div className="flex flex-col gap-3">
              {history.ranked.map((show, i) => {
                const score     = showScore(show)
                const hasScore  = show.performance_rating != null && show.venue_rating != null
                const isEditing = editingId === show.id
                const mediaUrls = resolveMediaUrls(show).map(u => resolvePhotoUrl(u)!)
                const place     = placeOf(show)
                return (
                  <Card key={show.id} className="overflow-hidden">
                    {mediaUrls.length > 0 && !isEditing && (
                      <div className="border-b-1.5 border-ink">
                        <MediaGrid urls={mediaUrls} maxHeight={220} />
                      </div>
                    )}

                    {/* The header opens the show's page, as a public profile's
                        Ranked view does, through a link stretched over it from
                        the artist's name: the share and edit buttons and the
                        battle badge sit above it (z-10), since a button can't
                        go inside a link. The stretch gets z-[1] so it also
                        covers the stars, which are `relative` and would
                        otherwise sit on top of it and swallow the tap. Not
                        while the log is being edited, so a stray tap doesn't
                        throw the edit away. */}
                    <div className="relative p-3 flex items-center gap-3">
                      <span className="font-slab text-2xl leading-none w-7 flex-shrink-0 text-center text-accent">{i + 1}</span>
                      <ArtistPhoto name={show.artist_name} src={artistImage(show.artist_name)} className="w-12 h-12" iconSize={16}>
                        <DateTag isoDate={show.show_date} />
                      </ArtistPhoto>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-[15px] font-bold leading-tight truncate">
                            {isEditing
                              ? show.artist_name
                              : <Link href={`/artist/${encodeURIComponent(show.artist_id)}`} className="after:absolute after:inset-0 after:z-[1]">{show.artist_name}</Link>}
                          </h3>
                          {hasScore && <Stars score={score} size={12} />}
                        </div>
                        {place && <Place className="mt-0.5">{place}</Place>}
                        {battleMode.on && battleMap[show.artist_id] && (
                          <div className="relative z-10 mt-1 w-fit">
                            <BattleRecordBadge
                              wins={battleMap[show.artist_id].wins}
                              losses={battleMap[show.artist_id].losses}
                              unlocked={!!profile?.battle_mode_unlocked}
                              context="personal"
                              artistName={show.artist_name}
                            />
                          </div>
                        )}
                      </div>
                      {profile?.username && hasScore && (
                        <button
                          type="button"
                          onClick={() => setSharing({
                            username: profile.username, showId: show.artist_id, artist: show.artist_name, place,
                            isoDate: show.show_date, imageUrl: artistImage(show.artist_name), score, review: show.review,
                          })}
                          aria-label={`Text your review of ${show.artist_name} to friends`}
                          className="relative z-10 p-1.5 flex-shrink-0 text-ink-faint hover:text-accent"
                        >
                          <TextBubble className="w-4 h-4" strokeWidth={2} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => isEditing ? closeEditor() : startEdit(show)}
                        aria-label={isEditing ? 'Close editor' : 'Edit this log'}
                        className={`relative z-10 p-1.5 flex-shrink-0 ${isEditing ? 'text-accent' : 'text-ink-faint'}`}
                      >
                        <Pencil className="w-4 h-4" strokeWidth={2} />
                      </button>
                    </div>

                    {isEditing ? (
                      <div className="px-3 pb-3 space-y-2.5" data-no-pull-refresh>
                        <input ref={fileInputRef} type="file" accept="image/*,video/*" className="hidden"
                          onChange={async e => {
                            const file = e.target.files?.[0]
                            if (!file) return
                            if (isVideoFile(file)) {
                              const dur = await getVideoDuration(file)
                              if (dur > 30) { alert('Video must be 30 seconds or less.'); e.target.value = ''; return }
                            }
                            // A log holds 1 video and 2 photos; the others on it stay.
                            const others = resolveMediaUrls(show).slice(1)
                            if (isVideoFile(file) && others.some(isVideoUrl)) { alert('This log already has a video.'); e.target.value = ''; return }
                            if (!isVideoFile(file) && others.filter(url => !isVideoUrl(url)).length >= 2) { alert('This log already has 2 photos.'); e.target.value = ''; return }
                            // Supabase Storage's 50 MB upload limit (see log-show).
                            if (file.size > 50 * 1024 * 1024) { alert('That file is too large to upload. Try a shorter clip, or film in 1080p rather than 4K.'); e.target.value = ''; return }
                            setEditPhotoFile(file)
                            setEditPhotoPreview(URL.createObjectURL(file))
                            setEditFraming(CENTRED)
                            setAdjusting(!isVideoFile(file))
                            e.target.value = ''
                          }}
                        />
                        {editPhotoPreview ? (
                          <div className="relative rounded-card border-1.5 border-ink overflow-hidden">
                            {((editPhotoFile && isVideoFile(editPhotoFile)) || isVideoUrl(editPhotoPreview)) ? (
                              <VideoPlayer src={editPhotoPreview} style={{ maxHeight: 180, objectFit: 'cover' }} />
                            ) : (
                              <div className="overflow-hidden" style={{ aspectRatio: String(cardAspect(show)) }}>
                                <img src={editPhotoPreview} alt="" className="block w-full h-full" style={framingStyle(editFraming)} />
                              </div>
                            )}
                            <div className="absolute top-2 right-2 flex gap-1.5">
                              {!((editPhotoFile && isVideoFile(editPhotoFile)) || isVideoUrl(editPhotoPreview)) && (
                                <button type="button" onClick={() => setAdjusting(true)} className="rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-semibold text-white">
                                  Adjust
                                </button>
                              )}
                              <button type="button" onClick={() => fileInputRef.current?.click()} className="rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-semibold text-white">
                                Replace
                              </button>
                              <button
                                type="button"
                                onClick={() => { setEditPhotoPreview(null); setEditPhotoFile(null) }}
                                aria-label="Remove photo"
                                className="w-6 h-6 rounded-full bg-black/70 text-white text-sm leading-none"
                              >×</button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full flex items-center justify-center gap-2 rounded-card border-1.5 border-dashed border-ink/25 bg-paper px-4 py-3.5 text-[11px] font-semibold uppercase tracking-label text-ink-faint"
                          >
                            <ImagePlus className="w-4 h-4" strokeWidth={1.75} /> Add a photo / video
                          </button>
                        )}
                        {adjusting && editPhotoPreview && (
                          <PhotoFramer
                            src={editPhotoPreview}
                            initial={editFraming}
                            aspect={cardAspect(show)}
                            onDone={framing => { setEditFraming(framing); setAdjusting(false) }}
                            onClose={() => setAdjusting(false)}
                          />
                        )}
                        <p className="text-[11px] leading-snug text-ink-faint">
                          {resolveMediaUrls(show).length > 1
                            ? `${resolveMediaUrls(show).length === 2 ? 'The other one stays' : `The other ${resolveMediaUrls(show).length - 1} stay`} on this log.`
                            : 'One photo or video per edit.'}
                          {' '}Videos can be 30 seconds at most.
                        </p>
                        <textarea
                          value={editReview}
                          onChange={e => setEditReview(e.target.value)}
                          maxLength={280}
                          placeholder="Add a review..."
                          rows={3}
                          className={`${inputBox} block w-full resize-none px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent/40`}
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {TAGS.map(tag => {
                            const active = editTags.includes(tag)
                            return (
                              <button key={tag} type="button" onClick={() => setEditTags(prev =>
                                active ? prev.filter(t => t !== tag) : [...prev, tag]
                              )}>
                                <Chip active={active}>{tag}</Chip>
                              </button>
                            )
                          })}
                        </div>
                        {editError && <ErrorNote>{editError}</ErrorNote>}
                        <div className="flex gap-2">
                          <button type="button" onClick={closeEditor} className={`${btnQuiet} flex-1 py-2.5 text-[11px]`}>Cancel</button>
                          <button
                            type="button"
                            onClick={() => saveEdit(show.id, show.artist_id)}
                            disabled={savingIds.has(show.id)}
                            className={`${btnPrimary} flex-[2] py-2.5 text-[11px]`}
                          >{savingIds.has(show.id) ? 'Saving...' : 'Save'}</button>
                        </div>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => router.push(editLogHref(show, '/profile'))} className={`${btnQuiet} flex-1 py-2.5 text-[11px]`}>↺ Update ratings</button>
                          {confirmDeleteId === show.id ? (
                            <>
                              <button type="button" onClick={() => setConfirmDeleteId(null)} disabled={deletingShow} className={`${btnQuiet} flex-1 py-2.5 text-[11px]`}>Keep it</button>
                              <button
                                type="button"
                                onClick={() => deleteShow(show)}
                                disabled={deletingShow}
                                className="flex-1 rounded-card border-1.5 border-danger/30 bg-danger/10 py-2.5 text-[11px] font-bold text-danger disabled:opacity-50"
                              >{deletingShow ? 'Deleting…' : 'Delete'}</button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(show.id)}
                              className="flex-1 rounded-card border-1.5 border-ink/15 bg-cream py-2.5 text-[11px] font-semibold text-danger/60"
                            >Delete show</button>
                          )}
                        </div>
                      </div>
                    ) : (
                      (show.review || (show.tags && show.tags.length > 0)) && (
                        <div className="px-3 pb-3 space-y-2.5">
                          {show.review && <PullQuote>{show.review}</PullQuote>}
                          {show.tags && show.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {show.tags.map(tag => <Chip key={tag}>{tag}</Chip>)}
                            </div>
                          )}
                        </div>
                      )
                    )}
                  </Card>
                )
              })}
            </div>
            )}
            </>
          )}
        </section>

        <TaggedInList logs={taggedIn} artistImage={artistImage} onRemove={untagMe} />

        {untagError && <ErrorNote>{untagError}</ErrorNote>}

        {footer}
      </div>

      {sharing && <ShareReviewSheet review={sharing} onClose={closeShare} />}

      <BottomNav />
    </div>
  )
}

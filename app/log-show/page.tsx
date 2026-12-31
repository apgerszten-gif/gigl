'use client'

import { useCallback, useEffect, useRef, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Lock, Play, Plus, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { festivalOfArtist, hasDayOccurred, formatSetTime } from '@/lib/festivals'
import { formatShowDate } from '@/lib/dates'
import { RATING_WORDS, computeShowScore, deriveLegacyEmoji } from '@/lib/rating'
import { resolveMediaUrls } from '@/lib/media'
import { FirstShowCelebration } from '@/components/FirstShowCelebration'
import { useAuth } from '@/components/AuthProvider'
import { ArtistPhoto, Card, Label, Place, Stars, btnDanger, btnPrimary, btnQuiet, btnSecondary, headerClass } from '@/components/ui'
import { SignUpSheet } from '@/components/SignUpSheet'
import { useFirstRun } from '@/lib/firstRun'
import { FirstRunGuide } from '@/components/FirstRunGuide'
import type { TourStep } from '@/lib/firstRunCopy'
import { StarRatingRow } from '@/components/StarRatingRow'
import { ShareReviewSheet } from '@/components/ShareReviewSheet'
import { markEventPosted } from '@/lib/eventPrompts'
import { Sheet } from '@/components/Sheet'
import { NotesWithMentions, WentWithField, usePeopleGraph } from '@/components/TagPeople'
import { hasPickedUsername } from '@/lib/usernameSet'
import { mentionedUsernames, unmention, type TaggedPerson } from '@/lib/tags'
import {
  enqueuePendingLog, getPendingLogForArtist, getPendingLogs, getPendingTagsForArtist, flushPendingLogs, unseenLogWrite, type LogWrite,
  saveGuestDraft, getGuestDraftForArtist, clearGuestDraft, pendingLogAdds, pendingLogIsWhole, joinMedia, type GuestDraft,
} from '@/lib/pendingLogs'
import { keepFormDraft, draftToRestore, clearFormDraft, type FormValues } from '@/lib/formDraft'
import { timeQuery, timeMark } from '@/lib/queryTiming'
import { deleteLog } from '@/lib/deleteLog'
import { isOpenerId, openerId, readNight, type Night } from '@/lib/openers'
import { nameKey } from '@/lib/nameKey'
import { useStartLogging } from '@/lib/useStartLogging'
import { NightActs } from '@/components/NightActs'
import { useArtistImages } from '@/lib/useArtistImages'
import { uploadShowMedia, type MediaResult, type MediaStage } from '@/lib/mediaUpload'
import { PhotoFramer } from '@/components/PhotoFramer'
import { CENTRED, framingStyle, readFraming, withFraming, type Framing } from '@/lib/media'

const MAX_VIDEOS = 1
const MAX_PHOTOS = 2
const MAX_VIDEO_SECONDS = 30
// Supabase Storage refuses any single file over 50 MB (its default upload
// limit). Phones upload the original file, uncompressed: a 30s 1080p clip
// is ~30 MB, but 4K runs ~3-7 MB a second, so it's caught here, on pick.
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024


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

interface MediaItem {
  url:      string
  isVideo:  boolean
  file?:    File   // present only for newly-added, not-yet-uploaded items
  // Where a new file is on its way up. It starts the moment the file is
  // picked (when signed in, or as soon as a signed-out person makes an
  // account), and Save waits until it's done or has failed.
  stage?:   MediaStage | 'done' | 'failed'
  upload?:  Promise<MediaResult>
  // How a photo is framed on its card (lib/media.ts), once someone has chosen.
  framing?: Framing
}

// Title bar for the log flow: no profile photo, just a way out.
function FlowHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <header className={headerClass}>
      <h1 className="flex-1 min-w-0 font-display text-[17px] font-bold tracking-tight truncate">{title}</h1>
      <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-ink-muted">
        <X className="w-5 h-5" strokeWidth={2} />
      </button>
    </header>
  )
}

function LogShowInner() {
  const router       = useRouter()
  const supabase     = createClient()
  const searchParams = useSearchParams()
  const { user, loading: authLoading } = useAuth()

  const artistId       = searchParams.get('artistId') ?? ''
  const artistName     = searchParams.get('artistName') ?? 'Unknown artist'
  const stageParam     = searchParams.get('stage') ?? ''
  const dayParam       = searchParams.get('day') ?? ''
  const venueParam     = searchParams.get('venue') ?? ''
  const showDateParam  = searchParams.get('showDate') ?? ''
  // Where to go once saved: a shared review this person came from ("Were
  // you there? Rate it"), which then shows both ratings side by side, the
  // Feed or You, after Edit on one of their own logs (lib/editLog.ts), or a
  // venue's page asking about a night there, to rate the next act.
  // Only these paths on this site are followed.
  const returnToParam  = searchParams.get('returnTo')
  const returnTo       = returnToParam && (returnToParam.startsWith('/r/') || returnToParam === '/feed' || returnToParam === '/profile' || returnToParam.startsWith('/venues?'))
    ? returnToParam
    : null
  // Ticketmaster's photo for a show picked in search; otherwise the artist's
  // photo from artist_images, if there is one.
  const imageParam     = searchParams.get('image')
  const artistImage    = useArtistImages([artistName])

  const [stage, setStage]         = useState(stageParam)
  const [day, setDay]             = useState(dayParam)
  const [showVenue, setShowVenue] = useState(venueParam)
  const [showDate, setShowDate]   = useState(showDateParam)

  // Shows can only be logged starting the calendar day they happen -
  // re-rating an already-logged show is exempt, since it can only exist if
  // the show already happened. Only applies to the festival-lineup path;
  // a Ticketmaster-sourced show has no `festival` and so is never locked.
  // Worked out from the artist's own lineup rather than the last show picked on
  // this phone, which may be another festival: "+ Log this show" on a Feed card
  // comes straight here.
  const festival = festivalOfArtist(artistId)

  // Set time isn't stored on logged_shows (only stage/day are, via query
  // params / the prefill below) - looked up from the static schedule by
  // artistId instead, so it shows up on both the fresh-log and re-rate paths.
  const scheduledArtist = festival?.artists.find(a => a.id === artistId)
  const setTime = scheduledArtist ? formatSetTime(scheduledArtist) : null
  const dayName    = day ? day.charAt(0).toUpperCase() + day.slice(1) : null
  const dateLabel  = stage
    ? [dayName, setTime].filter(Boolean).join(' · ')
    : (showDate ? formatShowDate(showDate) : '')
  const placeLabel = stage || showVenue || 'Venue unavailable'

  const [loadingExisting, setLoadingExisting] = useState(true)
  const [existingId, setExistingId]           = useState<string | null>(null)
  // Whose stored log this form has loaded. Until it matches who is saving
  // (signed out a moment ago, or the load failed), a blank field here must
  // not overwrite what they have.
  const [loadedFor, setLoadedFor]             = useState<string | null>(null)
  const [loadFailed, setLoadFailed]           = useState(false)
  const [loadAttempt, setLoadAttempt]         = useState(0)
  // Deleting a log you already saved: tap once to ask, tap again to do it.
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deleting, setDeleting]                 = useState(false)
  const [deleteError, setDeleteError]           = useState<string | null>(null)

  const dayLocked = !existingId && !!festival && !!day && !hasDayOccurred(festival, day)

  // Stars already tapped on a venue's page (components/EventRating.tsx). They
  // stand over whatever is saved until changed here.
  const starsParam = Number(searchParams.get('stars'))
  const tappedStars = useRef([1, 2, 3, 4, 5].includes(starsParam) ? starsParam : 0)
  const [performance, setPerformance] = useState(tappedStars.current)
  const [venue, setVenue]             = useState(0)

  // The rest of this act's night (lib/openers.ts): who they opened for, who
  // else played, and what of it this person has logged. On an opener's log the
  // venue stars come from their log of another act that night, since the room
  // was the same: `carried` says whose.
  const opener = isOpenerId(artistId)
  const [night, setNight]     = useState<Night | null>(null)
  const [carried, setCarried] = useState<string | null>(null)

  const [thoughts, setThoughts] = useState('')

  // Typed and not saved yet is kept on this phone (lib/formDraft.ts).
  // `loaded` is what the form showed before any of it.
  const loaded = useRef<{ values: FormValues; seen: boolean } | null>(null)
  // Whose waiting save the form has been filled from.
  const shownWaiting = useRef<string | null>(null)
  const [restored, setRestored] = useState(false)
  useEffect(() => {
    if (loadingExisting || !loaded.current || !artistId) return
    keepFormDraft(user?.id, artistId, loaded.current.values, { performance, venue, review: thoughts }, loaded.current.seen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [performance, venue, thoughts, loadingExisting])

  // Called as a load finishes: notes what it put on the form, then puts back
  // anything typed earlier and never saved.
  function restoreTyped(userId: string | undefined, values: FormValues, seen: boolean, venueCarried = false) {
    loaded.current = { values, seen }
    const typed = draftToRestore(userId, artistId, values, seen)
    // The stars carried over from the night's other log are the ones shown.
    if (venueCarried) delete typed.venue
    // Stars just tapped on a venue's page are newer than anything typed here.
    if (tappedStars.current) delete typed.performance
    if (typed.performance !== undefined) setPerformance(typed.performance)
    if (typed.venue !== undefined) setVenue(typed.venue)
    if (typed.review !== undefined) setThoughts(typed.review)
    setRestored(Object.keys(typed).length > 0)
  }

  function discardTyped() {
    if (!loaded.current) return
    const { values } = loaded.current
    setPerformance(values.performance)
    setVenue(values.venue)
    setThoughts(values.review)
    setRestored(false)
    clearFormDraft(user?.id, artistId)
  }

  // Highlight tags aren't on this screen any more, but a log re-rated here
  // keeps the ones it already has rather than being saved over with none.
  const [existingTags, setExistingTags] = useState<string[]>([])

  const [media, setMedia] = useState<MediaItem[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Photos waiting to be framed, by their url on this screen.
  const [toFrame, setToFrame] = useState<string[]>([])

  // Who you went with (lib/tags.ts). @mentions in the review are tags for as
  // long as the @ stays in the text; `wentWith` is everyone tagged from the
  // bar instead, plus anyone already tagged on this log whom the review
  // doesn't mention. `known` maps a username to its person, for the
  // mentions. `tagsReady` is false while tags already on the log, or on
  // a signed-out draft, are loading (or if they couldn't be), and saving then
  // only adds to them.
  const graph = usePeopleGraph()
  const [wentWith, setWentWith]   = useState<TaggedPerson[]>([])
  const [known, setKnown]         = useState<Record<string, TaggedPerson>>({})
  const [tagsReady, setTagsReady] = useState(true)
  const lookedUp = useRef(new Set<string>())
  // Files taken off the log while still on their way up, by their url here.
  const removedMedia = useRef(new Set<string>())

  function remember(people: TaggedPerson[]) {
    if (people.length === 0) return
    setKnown(prev => ({ ...prev, ...Object.fromEntries(people.map(p => [p.username, p])) }))
  }

  const mentioned = mentionedUsernames(thoughts)
  const tagged: TaggedPerson[] = []
  for (const person of [...mentioned.map(u => known[u]), ...wentWith]) {
    if (!person || person.id === user?.id || graph.blocked.has(person.id)) continue
    if (!tagged.some(p => p.id === person.id)) tagged.push(person)
  }

  // An @username typed out by hand, rather than picked from the list: look
  // it up once it has sat still for a moment. One that isn't anyone stays
  // plain text.
  useEffect(() => {
    const unknown = mentioned.filter(u => !known[u] && !lookedUp.current.has(u))
    if (unknown.length === 0) return
    const timer = setTimeout(async () => {
      unknown.forEach(u => lookedUp.current.add(u))
      const { data } = await supabase.from('profiles').select('id, username, display_name, avatar_url').in('username', unknown)
      remember(data ?? [])
    }, 500)
    return () => clearTimeout(timer)
  }, [thoughts, known])

  // Whose Feed card "+ Log this show" was tapped on (logThisShowHref): offered
  // under "Went with", since they were there, though maybe not together.
  const withParam = searchParams.get('with')
  const [suggested, setSuggested] = useState<TaggedPerson | null>(null)
  useEffect(() => {
    if (!withParam) return
    let cancelled = false
    supabase.from('profiles').select('id, username, display_name, avatar_url').eq('username', withParam).maybeSingle()
      .then(({ data }) => { if (!cancelled) setSuggested(data) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withParam])

  function addWentWith(person: TaggedPerson) {
    remember([person])
    setWentWith(prev => prev.some(p => p.id === person.id) ? prev : [...prev, person])
  }

  // Untagging from a chip also takes the @ off their name in the review,
  // which would otherwise tag them again.
  function untag(person: TaggedPerson) {
    setWentWith(prev => prev.filter(p => p.id !== person.id))
    if (mentioned.includes(person.username)) setThoughts(text => unmention(text, person.username))
  }

  const [saving, setSaving] = useState(false)
  const [celebration, setCelebration] = useState<{ username: string | null } | null>(null)
  // After a save: "Logged." with "Send to friends", then the share sheet.
  const [logged, setLogged]           = useState<{ username: string | null; score: number } | null>(null)
  const [sharing, setSharing]         = useState(false)
  const leave = useCallback(() => router.push('/feed'), [router])
  // Straight back to the Log tab's search, for a night or a festival with
  // more than one set to log.
  const logAnother = useCallback(() => router.push('/log'), [router])
  // Another act from the same night, from the "Logged." sheet. It takes this
  // form's place in the history: closing it shouldn't land on the log just saved.
  const startLogging = useStartLogging()
  function logAct(name: string, id?: string) {
    const known = night?.acts.find(act => nameKey(act.name) === nameKey(name))
    startLogging({
      id: id ?? known?.id ?? openerId(artistId, name), artist: name, venue: showVenue,
      city: night?.city ?? '', state: night?.state ?? '', isoDate: showDate || null, imageUrl: null,
    }, { replace: true })
  }
  // The venue page that sent someone here is still underneath: step back to
  // it rather than stacking a copy, or leaving this form behind it.
  const backToVenue = useCallback((url: string) => {
    if (window.history.length > 1) router.back()
    else router.replace(url)
  }, [router])
  // Closing the form. With no dock under it, this is the way out, so a page
  // opened straight from a link (a review text, a reload), with nothing behind
  // it to step back to, goes to the feed instead of doing nothing.
  const closeForm = useCallback(() => {
    if (window.history.length > 1) router.back()
    else router.replace('/feed')
  }, [router])
  const [signUpOpen, setSignUpOpen]     = useState(false)

  // The first-run tour (lib/firstRun.ts) picks up here, after its silence on
  // the search screen. Which step it's on follows from what's been filled in.
  const tour = useFirstRun()
  const [tourNotesDone, setTourNotesDone]   = useState(false)
  const [tourExtrasDone, setTourExtrasDone] = useState(false)
  const [notesFocused, setNotesFocused]     = useState(false)

  // Ratings, review and tags from a log that hasn't reached the server yet:
  // a queued save, or a draft written before signing up.
  function applyDraft(draft: Pick<LogWrite, 'performance_rating' | 'venue_rating' | 'review' | 'tags'> | null) {
    if (!draft) return
    setPerformance(draft.performance_rating)
    setVenue(draft.venue_rating)
    // Undefined: that save doesn't touch the review, so the stored one shows.
    if (draft.review !== undefined) setThoughts(draft.review ?? '')
    if (draft.tags && draft.tags.length > 0) setExistingTags(draft.tags)
  }

  function keepTappedStars() {
    if (tappedStars.current) setPerformance(tappedStars.current)
  }

  // Changed here, so the tapped ones are done with. They leave the address
  // too, or a reload or a step forward would put them back.
  function changePerformance(n: number) {
    tappedStars.current = 0
    setPerformance(n)
    const url = new URL(window.location.href)
    if (!url.searchParams.has('stars')) return
    url.searchParams.delete('stars')
    window.history.replaceState(window.history.state, '', url.pathname + url.search)
  }

  // Prefill from an existing log for this artist, if one exists.
  useEffect(() => {
    if (!artistId) { setLoadingExisting(false); return }
    if (authLoading) return

    // Signed out, nothing on the server is theirs. The only thing to bring
    // back is a draft they already tried to post, e.g. before the page
    // reloaded while they were signing up.
    if (!user) {
      const draft = getGuestDraftForArtist(artistId)
      applyDraft(draft)
      keepTappedStars()
      restoreTyped(undefined, { performance: draft?.performance_rating ?? 0, venue: draft?.venue_rating ?? 0, review: draft?.review ?? '' }, false)
      if (draft?.taggedUserIds?.length) {
        setTagsReady(false)
        void showTagged(draft.taggedUserIds, draft.review).then(shown => { if (shown) setTagsReady(true) })
      }
      setLoadingExisting(false)
      if (!stageParam) void readNight(supabase, artistId, null).then(setNight)
      return
    }

    async function load(userId: string) {
      const loadStart = Date.now()
      setLoadFailed(false)
      const [{ data, error: loadError }, theNight] = await Promise.all([
        timeQuery('log-show:logged_shows', supabase
          .from('logged_shows')
          .select('id, stage, day, venue, show_date, performance_rating, venue_rating, review, tags, photo_url, media_urls')
          .eq('user_id', userId)
          .eq('artist_id', artistId)
          .maybeSingle()),
        stageParam ? null : readNight(supabase, artistId, userId, getPendingLogs(userId)),
      ])
      setNight(theNight)

      if (data) {
        setExistingId(data.id)
        if (data.stage) setStage(data.stage)
        if (data.day) setDay(data.day)
        if (data.venue) setShowVenue(data.venue)
        if (data.show_date) setShowDate(data.show_date)
        if (data.performance_rating) setPerformance(data.performance_rating)
        if (data.venue_rating) setVenue(data.venue_rating)
        if (data.review) setThoughts(data.review)
        if (data.tags && data.tags.length > 0) setExistingTags(data.tags)
        const existingUrls = resolveMediaUrls(data)
        if (existingUrls.length > 0) showStoredMedia(existingUrls)
      }

      // A rating logged moments ago may still be queued locally, not yet
      // synced (e.g. the connection dropped right after saving) — prefer it
      // over the server row above since it reflects the user's most recent
      // intent.
      const pending = getPendingLogForArtist(userId, artistId)
      const adds = pendingLogAdds(userId, artistId)
      // A save still waiting from a screen that had the log in view is the
      // whole of it, so it stands in for a load that failed.
      const standsIn = !!loadError && pendingLogIsWhole(userId, artistId)
      if (standsIn) {
        if (pending?.stage) setStage(pending.stage)
        if (pending?.day) setDay(pending.day)
        if (pending?.venue) setShowVenue(pending.venue)
        if (pending?.show_date) setShowDate(pending.show_date)
      }
      applyDraft(pending)
      if (pending?.media_urls?.length) {
        showStoredMedia(adds.photos
          ? joinMedia(resolveMediaUrls(data ?? { photo_url: null }), pending.media_urls)
          : pending.media_urls)
      }
      shownWaiting.current = userId
      // Newer still: a draft written while signed out that never got posted
      // (they signed in some other way, or the page reloaded mid sign-up).
      // It never saw the stored log, so a review it lacks isn't a removal.
      const guest = getGuestDraftForArtist(artistId)
      applyDraft(guest && { ...guest, review: guest.review || undefined })
      keepTappedStars()
      // The venue stars from the headliner's log, or else another act's: an
      // opener's log takes them as they are, and a new log of the headliner
      // starts from them.
      const others = (theNight?.mine ?? []).filter(l => l.artist_id !== artistId && l.venue_rating)
      const from = others.find(l => !isOpenerId(l.artist_id)) ?? others[0]
      const carries = !!from && (opener || !(guest ?? pending ?? data)?.venue_rating)
      if (carries) setVenue(from.venue_rating!)
      setCarried(carries && opener ? from.artist_name : null)
      if (loadError && !standsIn) setLoadFailed(true)
      else setLoadedFor(userId)
      restoreTyped(userId, {
        performance: guest?.performance_rating ?? pending?.performance_rating ?? data?.performance_rating ?? 0,
        venue:       (carries ? from.venue_rating : null) ?? guest?.venue_rating ?? pending?.venue_rating ?? data?.venue_rating ?? 0,
        review:      (guest?.review || (pending?.review !== undefined ? pending.review : data?.review)) ?? '',
      }, !loadError || standsIn, carries && opener)

      setLoadingExisting(false)
      timeMark('log-show:prefill total', loadStart)

      // Who's tagged: a queued save's list if there is one, since it's newer,
      // or else the log's own tags. Loaded after the screen is up; until it
      // arrives, saving leaves the tags as they are.
      const review = guest?.review || (pending?.review !== undefined ? pending.review : data?.review)
      const waitingTags = getPendingTagsForArtist(userId, artistId)
      // The whole log is stood in for, but not who's tagged on it.
      if (standsIn && !waitingTags) { setTagsReady(false); return }
      let tagIds = waitingTags
      // A list that only adds needs the log's own tags under it.
      if ((!waitingTags || adds.people) && data) {
        setTagsReady(false)
        const { data: rows, error } = await supabase
          .from('show_tags').select('tagged_user_id').eq('logged_show_id', data.id).not('tagged_user_id', 'is', null)
        if (error) { console.error('show_tags prefill failed:', error.message); return }
        tagIds = Array.from(new Set([...(rows ?? []).map(r => r.tagged_user_id as string), ...(waitingTags ?? [])]))
      }
      // Plus whoever the signed-out draft was tagged with.
      if (guest?.taggedUserIds) tagIds = Array.from(new Set([...(tagIds ?? []), ...guest.taggedUserIds]))
      if (!tagIds || tagIds.length === 0) { setTagsReady(true); return }
      setTagsReady(false)
      if (await showTagged(tagIds, review)) setTagsReady(true)
    }
    load(user.id)
    // By id, not the user object: every token refresh hands over a new one,
    // and reloading then would undo what's being edited on this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistId, authLoading, user?.id, router, loadAttempt])

  // Puts people back under "Went with", apart from those the review mentions.
  // False if they couldn't be read.
  async function showTagged(ids: string[], review: string | null | undefined): Promise<boolean> {
    const { data: people, error } = await supabase
      .from('profiles').select('id, username, display_name, avatar_url').in('id', ids)
    if (error) { console.error('tagged profiles prefill failed:', error.message); return false }
    remember(people ?? [])
    const inReview = new Set(mentionedUsernames(review))
    // Anyone picked while this was loading (or before a retry) stays.
    const onLog = (people ?? []).filter(p => !inReview.has(p.username))
    setWentWith(prev => [...onLog, ...prev.filter(p => !onLog.some(o => o.id === p.id))])
    return true
  }

  // Stored photos, with anything just attached left after them.
  function showStoredMedia(urls: string[]) {
    setMedia(prev => [...urls.map(url => ({ url, isVideo: isVideoUrl(url) })), ...prev.filter(m => m.file)])
  }

  async function handleMediaSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files) return

    let videoCount = media.filter(m => m.isVideo).length
    let photoCount = media.filter(m => !m.isVideo).length

    const items: MediaItem[] = []
    for (const picked of Array.from(files)) {
      let file = picked
      const isVideo = file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name)
      if (isVideo) {
        // iOS hands over a video that is still backed by a temporary export,
        // and it can be gone by the time Save uploads it (a black preview,
        // then "didn't upload"). Copy it into memory now, so a clip that
        // can't be read fails here, where the person can pick it again.
        try {
          const ext = (file.name.split('.').pop() || 'mp4').toLowerCase()
          const type = file.type || (ext === 'mov' ? 'video/quicktime' : 'video/mp4')
          file = new File([await file.arrayBuffer()], file.name, { type })
        } catch {
          alert("Couldn't read that video from your phone. Pick it again, or choose a different clip.")
          continue
        }
      }
      if (isVideo) {
        if (videoCount >= MAX_VIDEOS) { alert(`You can only attach ${MAX_VIDEOS} video, plus up to ${MAX_PHOTOS} photos.`); continue }
        const duration = await getVideoDuration(file)
        if (duration > MAX_VIDEO_SECONDS) { alert(`Videos must be ${MAX_VIDEO_SECONDS} seconds or less.`); continue }
        if (file.size > MAX_UPLOAD_BYTES) { alert('That video is too large to upload. Try a shorter clip, or film in 1080p rather than 4K.'); continue }
        videoCount++
      } else {
        if (photoCount >= MAX_PHOTOS) { alert(`You can only attach ${MAX_PHOTOS} photos, plus ${MAX_VIDEOS} video.`); continue }
        if (file.size > MAX_UPLOAD_BYTES) { alert('That photo is too large to upload.'); continue }
        photoCount++
      }
      const item: MediaItem = { url: URL.createObjectURL(file), isVideo, file }
      items.push(user ? startUpload(item, user.id) : item)
    }
    setMedia(prev => [...prev, ...items])
    // Each new photo asks which part to show, one after the other. So does a
    // photo framed while it stood alone: a second attachment changes its shape.
    const reshaped = items.length > 0 && media.length === 1 && !media[0].isVideo
      && (media[0].framing || readFraming(media[0].url) !== CENTRED)
    setToFrame(prev => [...prev, ...(reshaped ? [media[0].url] : []), ...items.filter(m => !m.isVideo).map(m => m.url)])
    e.target.value = ''
  }

  // Sends one new photo or video up, and keeps its tile's stage in step:
  // Preparing (a video being compressed), Uploading, then Ready or Failed.
  function startUpload(item: MediaItem, userId: string): MediaItem {
    if (!item.file || item.upload) return item
    const upload = uploadShowMedia(supabase, userId, artistId, item.file, item.isVideo,
      stage => setMedia(prev => prev.map(m => (m.url === item.url ? { ...m, stage } : m))),
      () => !removedMedia.current.has(item.url),
    ).then(result => {
      setMedia(prev => prev.map(m => (m.url === item.url ? { ...m, stage: 'url' in result ? 'done' : 'failed' } : m)))
      return result
    })
    return { ...item, stage: item.isVideo ? 'preparing' : 'uploading', upload }
  }

  // The photo in the framing sheet, and the shape its card will have.
  const framingItem = media.find(m => m.url === toFrame[0])
  const cardAspect = media.length > 1 ? 8 / 5 : 2 / 1
  const framed = (url: string, item: MediaItem) => (item.framing ? withFraming(url, item.framing) : url)

  function removeMedia(index: number) {
    // A file already on its way up that nobody wants any more: don't try it
    // again, and remove it from storage if it lands, so it isn't left behind.
    if (media[index]) removedMedia.current.add(media[index].url)
    void media[index]?.upload?.then(result => {
      if ('path' in result) void supabase.storage.from('show-photos').remove([result.path])
    })
    setToFrame(prev => prev.filter(url => url !== media[index]?.url))
    setMedia(prev => prev.filter((_, i) => i !== index))
  }

  const canSave = performance > 0 && venue > 0

  // Which tour step this screen is on, if any. A log being edited isn't a
  // first show, so it gets none.
  let tourStep: TourStep | null = null
  if (tour.active && !existingId && !loadingExisting && !saving && !logged && !celebration && !framingItem) {
    if (signUpOpen) tourStep = 'signup'
    else if (performance === 0) tourStep = 'perf'
    else if (venue === 0) tourStep = 'venue'
    else if (!tourNotesDone) tourStep = 'notes'
    else if (!tourExtrasDone) tourStep = 'extras'
    else tourStep = 'save'
  }
  const tourDone = tour.posted && (!!celebration || !!logged)
  // The log is in: from here the Feed takes over ("that's you").
  useEffect(() => {
    if (celebration || logged) tour.markPosted()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [celebration, logged])
  // Save waits for every new photo and video to finish: a log posted while
  // its video was still preparing went up without it, and the video only
  // joined it later, if at all. A failed one doesn't hold Save up; its tile
  // says Failed, and saving says it didn't upload.
  const mediaBusy = media.some(m => m.stage === 'preparing' || m.stage === 'uploading')
  const mediaWait = media.some(m => m.isVideo && m.stage === 'preparing') ? 'Preparing video…'
    : media.some(m => m.isVideo && m.stage === 'uploading') ? 'Uploading video…'
    : media.filter(m => m.stage === 'uploading').length > 1 ? 'Uploading photos…' : 'Uploading photo…'
  // A weak signal can keep an upload going for minutes (lib/mediaUpload.ts),
  // so after a while say how to get past it.
  const uploading = media.some(m => m.stage === 'uploading')
  const [slowUpload, setSlowUpload] = useState(false)
  useEffect(() => {
    if (!uploading) { setSlowUpload(false); return }
    const timer = setTimeout(() => setSlowUpload(true), 30_000)
    return () => clearTimeout(timer)
  }, [uploading])
  // Signed out, uploads can only start once there's an account, so the save
  // that follows the sign-up sheet waits for them here.
  const [saveWhenReady, setSaveWhenReady] = useState<string | null>(null)
  useEffect(() => {
    if (!saveWhenReady || mediaBusy || framingItem) return
    setSaveWhenReady(null)
    void save(saveWhenReady)
  }, [saveWhenReady, mediaBusy, framingItem])
  const mediaVideoCount = media.filter(m => m.isVideo).length
  const mediaPhotoCount = media.filter(m => !m.isVideo).length
  const mediaFull = mediaVideoCount >= MAX_VIDEOS && mediaPhotoCount >= MAX_PHOTOS

  // The log as it stands on screen, minus who wrote it and any media.
  function currentDraft(): GuestDraft {
    return {
      artist_id:          artistId,
      artist_name:        artistName,
      stage:              stage || null,
      day:                day || null,
      venue:              showVenue || null,
      show_date:          showDate || null,
      performance_rating: performance,
      venue_rating:        venue,
      review:              thoughts.trim() || null,
      tags:                existingTags.length > 0 ? existingTags : null,
    }
  }

  // Everyone tagged, with anyone on a signed-out draft who hasn't loaded yet.
  function taggedIds(): string[] {
    const waiting = tagsReady ? [] : getGuestDraftForArtist(artistId)?.taggedUserIds ?? []
    return Array.from(new Set([...tagged.map(p => p.id), ...waiting]))
  }

  async function handleSave() {
    if (!canSave || saving || mediaBusy || saveWhenReady) return

    // Signed out: park the log on this phone, then ask for an account. The
    // sheet opens over this screen rather than navigating away, so attached
    // photos are still here to upload once it hands back a user id.
    if (!user) {
      saveGuestDraft(currentDraft(), taggedIds())
      setSignUpOpen(true)
      return
    }
    // Still a draft from before they signed in: they may have closed the sheet,
    // or reloaded, before picking a username. The sheet picks up from there.
    if (getGuestDraftForArtist(artistId)) {
      saveGuestDraft(currentDraft(), taggedIds())
      setSaving(true)
      if (!(await hasPickedUsername(user.id))) {
        setSaving(false)
        setSignUpOpen(true)
        return
      }
    }
    void save(user.id)
  }

  // An @username typed just before Save is looked up a moment after the draft
  // was parked, so the draft is parked again with that person on it.
  const taggedKey = tagged.map(p => p.id).join(',')
  useEffect(() => {
    if (signUpOpen && !user) saveGuestDraft(currentDraft(), taggedIds())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signUpOpen, taggedKey])

  async function save(userId: string) {
    setSaving(true)
    const saveStart = Date.now()
    console.log('[perf] log-show:save start')

    const draft = currentDraft()
    const score = computeShowScore(performance, venue)
    // While the log's own tags are still loading, these only add to them.
    let tagIds = taggedIds().filter(id => id !== userId)

    // Queue the rating locally before anything else touches the network.
    // From this line on, the rating itself can't be lost to a dropped
    // connection — everything below is best-effort.
    // Media already on the log stays; new photos and video join it in
    // uploadMedia below. Save waited for their uploads, so that's at once.
    const seen = loadedFor === userId
    const writeWith = (urls: string[]): LogWrite => ({
      ...(seen ? { ...draft, user_id: userId, emoji: deriveLegacyEmoji(score) } : unseenLogWrite(userId, draft)),
      ...(seen || urls.length > 0 ? { photo_url: urls[0] ?? null, media_urls: urls.length > 0 ? urls : null } : {}),
    })
    const how = { unseen: !seen, replaces: shownWaiting.current === userId, unseenPeople: !tagsReady }
    const keptMedia = media.filter(m => !m.file).map(m => framed(m.url, m))
    enqueuePendingLog(writeWith(keptMedia), tagIds, how)
    // The openers they've logged that night carry these venue stars too.
    if (!opener) {
      for (const log of night?.mine ?? []) {
        if (!isOpenerId(log.artist_id) || !log.performance_rating || log.venue_rating === venue) continue
        enqueuePendingLog({
          user_id: userId, artist_id: log.artist_id, artist_name: log.artist_name, performance_rating: log.performance_rating,
          venue_rating: venue, emoji: deriveLegacyEmoji(computeShowScore(log.performance_rating, venue)),
        }, undefined, { unseen: true })
      }
    }
    // Safely queued under a real account now, so a signed-out draft of it
    // has nothing left to do, nor does the typed one.
    if (getGuestDraftForArtist(artistId)) clearGuestDraft()
    loaded.current = { values: { performance, venue, review: thoughts }, seen }
    clearFormDraft(userId, artistId)
    setRestored(false)

    // An @username typed just before saving may not have been looked up yet.
    const unresolved = mentioned.filter(u => !known[u])
    if (unresolved.length > 0) {
      try {
        const { data: found } = await supabase.from('profiles').select('id').in('username', unresolved)
        const extra = (found ?? []).map(p => p.id as string).filter(id => id !== userId && !graph.blocked.has(id) && !tagIds.includes(id))
        if (extra.length > 0) tagIds = [...tagIds, ...extra]
      } catch {
        // tagged without them
      }
    }

    let isFirstShow = false
    // Someone with another act of the night logged isn't on their first, even
    // if that one hasn't reached the server yet.
    if (!existingId && !night?.mine.length) {
      try {
        const { count, error: countError } = await timeQuery('log-show:count-logged_shows', supabase.from('logged_shows').select('id', { count: 'exact', head: true }).eq('user_id', userId))
        isFirstShow = !countError && count === 0
      } catch {
        isFirstShow = false
      }
    }

    // Fire-and-forget — PendingLogsSync retries this in the background
    // regardless (on foreground/reconnect) if it fails here. Never await
    // this on the critical path; festival wifi is exactly the case this
    // queue exists for.
    void flushPendingLogs()
    if (media.some(m => m.file)) void uploadMedia()

    // The rating is queued; this adds the new photos and video, whose
    // uploads Save already waited for, and re-queues the log with their
    // addresses.
    async function uploadMedia() {
      // Best-effort media upload — if this fails, the rating above is already
      // safe; the show is logged without that photo/video, and they're told so
      // before leaving this screen (they can attach it again by editing).
      const mediaUrls: string[] = []
      const failed: MediaItem[] = []
      let failureReason = ''
      for (const item of media) {
        if (item.file) {
          // Finished before Save could be tapped. The fallback only covers a
          // file that somehow never started.
          const result = await (item.upload ?? uploadShowMedia(supabase, userId, artistId, item.file, item.isVideo))
          if ('url' in result) {
            mediaUrls.push(framed(result.url, item))
          } else {
            console.error('log-show: media upload failed:', result.error)
            failureReason = result.error
            failed.push(item)
          }
        } else {
          mediaUrls.push(framed(item.url, item))
        }
      }
      enqueuePendingLog(writeWith(mediaUrls), tagIds, how)

      if (failed.length > 0) {
        const what = failed.every(f => f.isVideo) ? 'your video' : failed.every(f => !f.isVideo) ? (failed.length > 1 ? 'your photos' : 'your photo') : 'some of your photos and video'
        alert(`Your rating is saved, but ${what} didn't upload${failureReason ? ` (${failureReason})` : ''}. Check your connection and add it again by editing this log.`)
      }
      void flushPendingLogs()
    }


    // The tenth log unlocks Battle Mode (a trigger flips
    // profiles.battle_mode_unlocked), and nothing marks it here: a pop-up
    // over the log people just saved read as a gate they had to deal with.
    // The invitation is the card on Feed and Rankings
    // (components/BattleModeCard.tsx), there when they next look.

    // Came from a friend's shared review: straight back to it, where both
    // ratings now sit side by side. Before any celebration, since a first
    // log is exactly the friend this link was meant to bring in.
    // The Feed shows its last-known cards first; drop them so the card you just
    // edited comes back fresh (the Finish rating nimino prompt goes away at once).
    try { localStorage.removeItem('gigl_feed_cache') } catch { /* nothing cached */ }

    if (returnTo) {
      timeMark('log-show:save total (return to review)', saveStart)
      if (returnTo.startsWith('/venues?')) {
        // No "Logged." sheet on this path, so the first-run tour hears of it here.
        tour.markPosted()
        markEventPosted(artistName)
        backToVenue(returnTo)
      } else router.push(returnTo)
      return
    }

    if (isFirstShow) {
      const { data: profileRow } = await timeQuery('log-show:profiles-username', supabase.from('profiles').select('username').eq('id', userId).single())
      setCelebration({ username: profileRow?.username ?? null })
      setSaving(false)
      timeMark('log-show:save total (first show)', saveStart)
      return
    }

    timeMark('log-show:save total', saveStart)
    const { data: me } = await supabase.from('profiles').select('username').eq('id', userId).single()
    setLogged({ username: me?.username ?? null, score })
    setSaving(false)
  }

  // Delete this show: the same removal as on You. Afterwards back to where
  // Update log was opened from (the Feed or You), or You when it wasn't.
  async function handleDelete() {
    if (!user || !existingId || deleting) return
    setDeleting(true)
    setDeleteError(null)
    const failure = await deleteLog(user.id, existingId, artistId)
    if (failure) {
      setDeleteError(failure)
      setDeleting(false)
      return
    }
    if (returnTo?.startsWith('/venues?')) backToVenue(returnTo)
    else router.push(returnTo ?? '/profile')
  }

  if (loadingExisting) return null

  if (dayLocked) {
    const unlockDate = festival?.dayDates[day]
    return (
      <div className="min-h-screen bg-paper text-ink">
        <FlowHeader title="Log a show" onClose={closeForm} />

        <div className="px-8 py-16 flex flex-col items-center text-center">
          <span className="mb-4 w-12 h-12 rounded-full bg-accent/10 border-1.5 border-accent/30 text-accent flex items-center justify-center">
            <Lock className="w-5 h-5" strokeWidth={2} />
          </span>
          <h2 className="font-display text-xl font-bold leading-snug mb-2.5">
            Not showtime yet<span className="text-accent">.</span>
          </h2>
          <p className="text-[13px] text-ink-muted leading-normal mb-7">
            You can log {artistName} once {dayName ?? 'its day'}{unlockDate ? ` (${unlockDate})` : ''} arrives.
          </p>
          <button type="button" onClick={closeForm} className={`${btnPrimary} px-7 py-3 text-xs`}>Back</button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-paper text-ink" data-no-pull-refresh>
      <FlowHeader title={existingId ? 'Update log' : 'Log a show'} onClose={closeForm} />

      <div className="px-5 pt-4 pb-10 space-y-5">
        <Card className="p-3 flex items-center gap-3">
          <ArtistPhoto name={artistName} src={imageParam || artistImage(artistName)} className="w-14 h-14" />
          <div className="flex-1 min-w-0">
            {dateLabel && <Label tone="accent">{dateLabel}</Label>}
            <h2 className="font-display text-base font-bold leading-tight truncate">{artistName}</h2>
            <Place className="mt-0.5">{placeLabel}</Place>
            {night?.headliner && <p className="mt-0.5 text-[11px] text-ink-faint truncate">with {night.headliner}</p>}
          </div>
        </Card>

        {(loadFailed || restored) && (
          <p role="status" className="px-1 text-[13px] leading-snug text-ink-muted">
            {loadFailed
              ? 'Couldn’t check for an earlier log of this show. Anything you leave blank stays as it was. '
              : 'Your unsaved changes are back. '}
            <button
              type="button"
              onClick={loadFailed ? () => setLoadAttempt(n => n + 1) : discardTyped}
              className="font-semibold text-accent underline underline-offset-[3px]"
            >
              {loadFailed ? 'Try again' : 'Discard'}
            </button>
          </p>
        )}

        <Card className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Label tone="ink">Your rating</Label>
            {canSave
              ? <Stars score={computeShowScore(performance, venue)} size={16} />
              : !carried && <span className="text-[11px] italic text-ink-faint">Both required</span>}
          </div>
          <div data-tour="perf"><StarRatingRow label="Performance" value={performance} onChange={changePerformance} words={RATING_WORDS.performance} /></div>
          {carried ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-display text-base font-bold">Venue</p>
                <p className="text-[11px] text-ink-faint truncate">From your {carried.replace(/^the /i, '')} log</p>
              </div>
              <Stars score={venue} size={16} />
            </div>
          ) : (
            <div data-tour="venue"><StarRatingRow label="Venue"       value={venue}       onChange={setVenue}       words={RATING_WORDS.venue} /></div>
          )}
        </Card>

        <section
          data-tour="notes"
          className="space-y-1.5"
          onFocusCapture={() => setNotesFocused(true)}
          onBlurCapture={() => { setNotesFocused(false); if (thoughts.trim()) setTourNotesDone(true) }}
        >
          <Label tone="ink">Field notes</Label>
          <NotesWithMentions
            value={thoughts}
            onChange={setThoughts}
            placeholder="What made this set stand out?"
            graph={graph}
            exclude={new Set(tagged.map(p => p.id))}
            onPicked={person => remember([person])}
          />
        </section>

        <section data-tour="photos" className="space-y-1.5">
          <Label tone="ink">
            Photos &amp; video{' '}
            <span className="normal-case tracking-normal font-medium text-ink-faint">· 2 photos + 1 video</span>
          </Label>
          <div className="flex gap-2.5 overflow-x-auto pt-1.5 pr-1.5">
            {media.map((item, i) => (
              <div key={i} className="relative flex-shrink-0">
                {item.isVideo ? (
                  <div className="relative w-16 h-16 rounded-card border-1.5 border-ink overflow-hidden bg-ink/80">
                    <video src={`${item.url}#t=0.1`} muted playsInline preload="metadata" className="block w-full h-full object-cover" />
                    <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <Play className="w-5 h-5 text-white drop-shadow" fill="currentColor" />
                    </span>
                    {item.stage && (
                      <span className="absolute inset-x-0 bottom-0 bg-black/70 py-0.5 text-center font-mono text-[9px] font-bold uppercase tracking-label text-white">
                        {item.stage === 'preparing' ? 'Preparing' : item.stage === 'uploading' ? 'Uploading' : item.stage === 'done' ? 'Ready' : 'Failed'}
                      </span>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setToFrame([item.url])}
                    aria-label="Choose what shows in the feed"
                    className="relative block h-16 rounded-card border-1.5 border-ink overflow-hidden"
                    style={{ aspectRatio: String(cardAspect) }}
                  >
                    <img src={item.url} alt="" className="block w-full h-full" style={framingStyle(item.framing ?? readFraming(item.url))} />
                    <span className="absolute inset-x-0 bottom-0 bg-black/70 py-0.5 text-center font-mono text-[9px] font-bold uppercase tracking-label text-white">Adjust</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => removeMedia(i)}
                  aria-label="Remove"
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-ink text-cream flex items-center justify-center"
                >
                  <X className="w-3 h-3" strokeWidth={3} />
                </button>
              </div>
            ))}

            <input
              ref={fileInputRef}
              type="file" accept="image/*,video/*" multiple
              className="hidden"
              onChange={handleMediaSelect}
            />
            {!mediaFull && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Add a photo or video"
                className="w-16 h-16 flex-shrink-0 rounded-card border-1.5 border-dashed border-ink/30 flex items-center justify-center text-ink-faint"
              >
                <Plus className="w-5 h-5" strokeWidth={2} />
              </button>
            )}
          </div>
          <p className="text-[11px] leading-snug text-ink-faint">
            Add up to {MAX_PHOTOS} photos and {MAX_VIDEOS} video. Videos can be {MAX_VIDEO_SECONDS} seconds at most.
          </p>
        </section>

        {framingItem && (
          <PhotoFramer
            key={framingItem.url}
            src={framingItem.url}
            initial={framingItem.framing ?? readFraming(framingItem.url)}
            aspect={cardAspect}
            onDone={framing => {
              setMedia(prev => prev.map(m => (m.url === framingItem.url ? { ...m, framing } : m)))
              setToFrame(prev => prev.slice(1))
            }}
            onClose={() => setToFrame(prev => prev.slice(1))}
          />
        )}

        {/* Who they went with is on the night's other log already. */}
        {(!carried || tagged.length > 0) && <div data-tour="went"><WentWithField tagged={tagged} suggested={suggested} graph={graph} onAdd={addWentWith} onRemove={untag} /></div>}

        <button
          type="button"
          data-tour="save"
          onClick={handleSave}
          disabled={!canSave || saving || mediaBusy || !!saveWhenReady || deleting}
          className={`${btnPrimary} w-full py-4 text-xs ${saving || mediaBusy ? 'opacity-70' : ''}`}
        >
          {saving ? 'Saving...' : mediaBusy ? mediaWait : 'Save log'}
        </button>
        {mediaBusy && (
          <p className="-mt-2 text-center text-[11px] text-ink-faint">
            {slowUpload
              ? `Slow connection. To ${saveWhenReady ? 'post' : 'save'} now, remove what’s still uploading and add it later.`
              : saveWhenReady ? 'Your log posts as soon as it’s ready.' : 'Save works as soon as it’s ready.'}
          </p>
        )}
        {!user && (
          <p className="-mt-2 text-center text-[11px] text-ink-faint">
            Posting asks you to make an account. What you&apos;ve written is kept.
          </p>
        )}

        {/* Only a log that's already saved can be deleted. Held back while a
            save or an upload is still going, which would put it back. */}
        {user && existingId && (
          confirmingDelete ? (
            <div className="-mt-1 space-y-2.5 text-center">
              <p className="text-[13px] font-semibold">Delete this show? Its ratings, review, photos and tags go with it.</p>
              {deleteError && <p className="text-[12px] text-danger">{deleteError}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={() => { setConfirmingDelete(false); setDeleteError(null) }} disabled={deleting} className={`${btnQuiet} flex-1 py-3 text-xs`}>
                  Keep it
                </button>
                <button type="button" onClick={handleDelete} disabled={deleting || saving || mediaBusy || !!saveWhenReady} className={`${btnDanger} flex-1 py-3 text-xs`}>
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={saving || mediaBusy || !!saveWhenReady}
              className="-mt-1 block w-full py-2 text-center text-[13px] font-semibold text-danger disabled:opacity-40"
            >
              Delete this show
            </button>
          )
        )}
      </div>

      {tourStep === 'perf' && <FirstRunGuide step="perf" guide={tour.guide} anchors={['perf']} tap="Tap a star" onSkipTour={tour.finish} />}
      {tourStep === 'venue' && <FirstRunGuide step="venue" guide={tour.guide} performance={performance} anchors={['venue']} tap="Tap a star" onSkipTour={tour.finish} />}
      {tourStep === 'notes' && (
        <FirstRunGuide
          step="notes" guide={tour.guide} anchors={['notes']} hidden={notesFocused}
          action={{ label: 'Skip step', quiet: true, onClick: () => setTourNotesDone(true) }}
          onSkipTour={tour.finish}
        />
      )}
      {tourStep === 'extras' && (
        <FirstRunGuide step="extras" guide={tour.guide} anchors={['photos', 'went']} action={{ label: 'Next', onClick: () => setTourExtrasDone(true) }} onSkipTour={tour.finish} />
      )}
      {tourStep === 'save' && <FirstRunGuide step="save" guide={tour.guide} anchors={['save']} tap="Tap Save log" onSkipTour={tour.finish} />}
      {tourStep === 'signup' && <FirstRunGuide step="signup" guide={tour.guide} onSkipTour={tour.finish} />}
      {tourDone && <FirstRunGuide step="done" guide={tour.guide} onSkipTour={tour.finish} />}

      {signUpOpen && (
        <SignUpSheet
          title="Post your log"
          blurb="It's saved on this phone. Make an account and it goes up on Discovery."
          signInLabel="Sign in & post"
          finishLabel="Post"
          onClose={() => setSignUpOpen(false)}
          onSignedIn={userId => {
            setSignUpOpen(false)
            setMedia(prev => prev.map(m => startUpload(m, userId)))
            setSaveWhenReady(userId)
          }}
        />
      )}

      {celebration && (
        <FirstShowCelebration
          username={celebration.username}
          onShareReview={celebration.username ? () => {
            setLogged({ username: celebration.username, score: computeShowScore(performance, venue) })
            setCelebration(null)
            setSharing(true)
          } : undefined}
        />
      )}

      {logged && !sharing && (
        <Sheet title="Logged" blurb={`${artistName} is on your profile and Discovery.`} onClose={leave}>
          <div className="space-y-2.5">
            {night && !night.festival && !stage && (
              <div className="pb-1.5">
                <NightActs
                  acts={night.acts.filter(act => act.id !== artistId && !night.mine.some(log => log.artist_id === act.id))}
                  onLog={logAct}
                />
              </div>
            )}
            {logged.username && (
              <button type="button" onClick={() => setSharing(true)} className={`${btnPrimary} w-full py-3.5 text-xs`}>
                Text to friends
              </button>
            )}
            <button type="button" onClick={logAnother} className={`${btnSecondary} w-full py-3 text-[11px]`}>
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} /> Log another show
            </button>
            <button type="button" onClick={leave} className={`${btnSecondary} w-full py-3 text-[11px]`}>Back to Discovery</button>
          </div>
        </Sheet>
      )}

      {logged?.username && sharing && (
        <ShareReviewSheet
          review={{
            username: logged.username, showId: artistId, artist: artistName,
            place: stage || showVenue || null, isoDate: showDate || null,
            imageUrl: imageParam || artistImage(artistName), score: logged.score, review: thoughts.trim() || null,
          }}
          onClose={leave}
        />
      )}
    </div>
  )
}

export default function LogShowPage() {
  return (
    <Suspense fallback={null}>
      <LogShowInner />
    </Suspense>
  )
}

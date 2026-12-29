'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/AuthProvider'
import { createClient } from '@/lib/supabase/client'
import { useArtistImages } from '@/lib/useArtistImages'
import { nameKey } from '@/lib/nameKey'
import type { NamedPlace } from '@/lib/geo'
import type { Nearby } from '@/lib/useNearby'
import { recordWrappedStep } from '@/lib/visitor'
import { fetchSavedShowIds, saveShow, unsaveShow, type SavableShow } from '@/lib/savedShows'
import { followName } from '@/lib/followedNames'
import { flushPendingLogs, type GuestDraft } from '@/lib/pendingLogs'
import { prepareScreenshot, type PreparedImage } from '@/lib/wrapped/image'
import { fetchWrappedPopup, markPopupDone, markShownThisVisit, popupDone, popupIsLive, seasonOf, shownThisVisit } from '@/lib/wrapped/settings'
import { readWrappedArtists, saveWrappedArtists } from '@/lib/wrapped/artists'
import type { WrappedPopupSetting } from '@/lib/wrapped/popup'
import { markStashDone, queueLog, readStash, stashFollows, stashLog, unstashLog, stashSave, stashUnsave } from '@/lib/wrapped/stash'
import { deleteLogForShow } from '@/lib/deleteLog'
import type { MatchResult, ReadResult, WrappedName, WrappedShow } from '@/lib/wrapped/types'
import { MAX_SCREENSHOTS, WrappedUpload } from './WrappedUpload'
import { WrappedLogSheet } from './WrappedLogSheet'
import { WrappedShare } from './WrappedShare'
import { MAX_REST, MAX_SHOWS, type ShareCardData } from '@/lib/wrapped/shareCard'
import { computeShowScore } from '@/lib/rating'
import { FlowScreen, ResultsFooter, WrappedResults, type PlaceFilter, type ResultsTab } from './WrappedScreens'

// "Your top artists, live": the Wrapped popup and everything behind it,
// mounted on the Feed (where gigl.space lands).
//
//   add screenshots (or type names) -> reading -> results -> Share or Done
//
// The first sheet is the popup: up to four screenshots read in one go, with
// faded examples of what to add. The results put the artists that were read
// on top as chips to drop or put back, over Coming up and Were you there?.
//
// While it's switched on in /admin it opens on every visit and after every
// sign-in until the person finishes it (lib/wrapped/settings.ts), for members
// and for people without an account. Someone
// without one goes all the way through: what they save, follow and log is
// kept on the phone (lib/wrapped/stash.ts), and Done takes them to phone
// sign-up, which writes it to the new account. A member's choices are
// written as they make them, and Done just closes it.
//
// ?wrapped=1 on the Feed opens it regardless of the switch, for trying it
// out on a preview before it's live.

type Stage = 'closed' | 'add' | 'results' | 'share'

export function WrappedFlow({ nearby }: { nearby: Nearby }) {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const signedIn = !!user

  const [stage, setStage] = useState<Stage>('closed')
  const [images, setImages] = useState<PreparedImage[]>([])
  // Names typed on the first sheet instead of (or as well as) screenshots.
  const [typedNames, setTypedNames] = useState<string[]>([])
  const [reading, setReading] = useState(false)
  const [readingLabel, setReadingLabel] = useState('Reading your Wrapped')
  // How many artists the reading found, shown while their shows are looked up.
  const [found, setFound] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [names, setNames] = useState<WrappedName[]>([])
  const [baseMatch, setMatch] = useState<MatchResult | null>(null)
  // Shows from earlier this year that the catalogue never captured, from
  // setlist.fm (/api/wrapped/earlier), laid over the catalogue's own.
  const [earlier, setEarlier] = useState<WrappedShow[]>([])
  const match = useMemo<MatchResult | null>(() => {
    if (!baseMatch || earlier.length === 0) return baseMatch
    const ids = new Set(baseMatch.past.map(s => s.id))
    const past = [...baseMatch.past, ...earlier.filter(s => !ids.has(s.id))]
      .sort((x, y) => (y.isoDate ?? '').localeCompare(x.isoDate ?? '') || x.id.localeCompare(y.id))
    return { ...baseMatch, past }
  }, [baseMatch, earlier])
  // Where the distances in `match` were measured from, as originKey() below.
  const [matchedFor, setMatchedFor] = useState('')
  // A city typed in instead of the phone's location: the show may have been
  // somewhere they aren't now.
  const [city, setCity] = useState<NamedPlace | null>(null)
  const [adding, setAdding] = useState(false)
  const [addNote, setAddNote] = useState<string | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [tab, setTab] = useState<ResultsTab>('upcoming')
  const [place, setPlace] = useState<PlaceFilter>('near')
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const [logs, setLogs] = useState<Record<string, GuestDraft>>({})
  const [following, setFollowing] = useState(false)
  const [logging, setLogging] = useState<WrappedShow | null>(null)

  // Open while it's live, once a visit and again after each sign-in, until
  // they've finished it this season (lib/wrapped/settings.ts). Waits for the
  // session, since a member's finish is kept on their account.
  const [setting, setSetting] = useState<WrappedPopupSetting | null>(null)
  const userId = user?.id ?? null
  useEffect(() => {
    if (authLoading) return
    const param = new URLSearchParams(window.location.search).get('wrapped')
    if (param === '1') {
      fetchWrappedPopup().then(setSetting)
      setStage(s => (s === 'closed' ? 'add' : s))
      return
    }
    // "Open" on the Your Wrapped card (You): straight back to the lists made
    // from the artists they kept, with no new screenshot.
    if (param === 'open') {
      fetchWrappedPopup().then(setSetting)
      void reopen()
      return
    }
    let live = true
    fetchWrappedPopup().then(next => {
      if (!live) return
      setSetting(next)
      if (!popupIsLive(next) || popupDone(next, user) || shownThisVisit(next, user)) return
      // Someone opening a texted review (/feed/<log id>) came to read it, so
      // the popup waits for their next visit rather than covering it.
      if (new URLSearchParams(window.location.search).has('review')) return
      markShownThisVisit(next, user)
      recordWrappedStep('seen')
      setStage(s => (s === 'closed' ? 'add' : s))
    })
    return () => { live = false }
  // Once per sign-in state, not on every change to the user object.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, userId])

  // Nothing behind the flow scrolls while it's open.
  useEffect(() => {
    if (stage === 'closed') return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [stage])

  const close = useCallback(() => setStage('closed'), [])

  // Each result step starts at the top of its list.
  useEffect(() => {
    document.querySelector('[data-wrapped-screen]')?.scrollTo(0, 0)
  }, [tab])

  // ── Screenshots ──────────────────────────────────────────────────────────

  async function pick(files: File[]) {
    setError(null)
    const room = MAX_SCREENSHOTS - images.length
    const taken = files.slice(0, Math.max(0, room))
    const prepared: PreparedImage[] = []
    for (const file of taken) {
      try {
        prepared.push(await prepareScreenshot(file))
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't open that picture.")
      }
    }
    if (files.length > room) setError(`Up to ${MAX_SCREENSHOTS} at a time, so we took the first ${room === 1 ? 'one' : room}.`)
    setImages(prev => [...prev, ...prepared].slice(0, MAX_SCREENSHOTS))
  }

  function removeImage(index: number) {
    setImages(prev => {
      const gone = prev[index]
      if (gone) URL.revokeObjectURL(gone.preview)
      return prev.filter((_, i) => i !== index)
    })
  }

  function clearImages() {
    setImages(prev => { prev.forEach(img => URL.revokeObjectURL(img.preview)); return [] })
  }

  function addTypedName(name: string) {
    setTypedNames(prev => (prev.some(n => nameKey(n) === nameKey(name)) || prev.length >= 30 ? prev : [...prev, name]))
  }

  // Distances are measured from the city they picked, else their location.
  const origin = city ? { lat: city.lat, lng: city.lng } : nearby.coords
  const originKey = origin ? `${origin.lat.toFixed(2)},${origin.lng.toFixed(2)}` : ''

  const postMatch = useCallback(async (list: WrappedName[], from: { lat: number; lng: number } | null): Promise<MatchResult> => {
    const res = await fetch('/api/wrapped/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ names: list, ...(from ? { lat: from.lat, lng: from.lng } : {}) }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.artists) throw new Error(body?.error ?? "Couldn't look up those artists. Try again.")
    return body as MatchResult
  }, [])

  // New artists (another screenshot, or typed) join the list already made:
  // their shows are added, nothing already there is looked up again.
  function mergeMatch(prev: MatchResult, add: MatchResult): MatchResult {
    const have = new Set(prev.artists.map(a => nameKey(a.name)))
    const fresh = add.artists.filter(a => !have.has(nameKey(a.name))).map((a, i) => ({ ...a, rank: prev.artists.length + i + 1 }))
    const merge = (a: WrappedShow[], b: WrappedShow[]) => {
      const ids = new Set(a.map(s => s.id))
      return [...a, ...b.filter(s => !ids.has(s.id))]
    }
    return {
      artists:  [...prev.artists, ...fresh],
      upcoming: merge(prev.upcoming, add.upcoming).sort((x, y) => (x.isoDate ?? '').localeCompare(y.isoDate ?? '') || x.id.localeCompare(y.id)),
      past:     merge(prev.past, add.past).sort((x, y) => (y.isoDate ?? '').localeCompare(x.isoDate ?? '') || x.id.localeCompare(y.id)),
    }
  }

  async function addNames(list: WrappedName[]) {
    const known = new Set((match?.artists ?? []).map(a => nameKey(a.name)))
    const fresh = list.filter(n => !known.has(nameKey(n.name)))
    if (fresh.length === 0) return
    const add = await postMatch(fresh, origin)
    setMatch(prev => (prev ? mergeMatch(prev, add) : add))
    setNames(prev => [...prev, ...fresh])
    setTicked(prev => new Set([...Array.from(prev), ...add.artists.map(a => a.name)]))
  }

  // An artist the reading missed, typed in by the person.
  async function addTyped(name: string) {
    setAdding(true)
    setAddNote(null)
    try {
      const add = await postMatch([{ name, from: 'typed' }], origin)
      const found = add.artists[0]
      if (!found?.matched) {
        setAddNote(`Couldn't find "${name}" in Gigl. Check the spelling?`)
        return
      }
      if ((match?.artists ?? []).some(a => nameKey(a.name) === nameKey(found.name))) {
        setTicked(prev => new Set(prev).add(found.name))
        setAddNote(`${found.name} is already on your list.`)
        return
      }
      setMatch(prev => (prev ? mergeMatch(prev, add) : add))
      setNames(prev => [...prev, { name, from: 'typed' }])
      setTicked(prev => new Set(prev).add(found.name))
      setAddNote(`Added ${found.name}${found.corrected ? ` (we read "${name}" as that)` : ''}.`)
    } catch (err) {
      setAddNote(err instanceof Error ? err.message : "Couldn't look that up. Try again.")
    } finally {
      setAdding(false)
    }
  }

  async function read() {
    if (images.length === 0 && typedNames.length === 0) return
    setReading(true)
    setFound(null)
    setError(null)
    setReadingLabel(images.length > 0
      ? `Reading ${images.length} screenshot${images.length === 1 ? '' : 's'}`
      : 'Looking for shows')
    try {
      const list: WrappedName[] = []
      let notWrapped = false
      if (images.length > 0) {
        const res = await fetch('/api/wrapped/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: images.map(img => ({ data: img.data })) }),
        })
        const body = await res.json().catch(() => null) as (ReadResult & { error?: string }) | null
        if (!res.ok || !body) {
          throw new Error(body?.error ?? (res.status === 413 ? 'Those screenshots are too big to send together. Try fewer.' : "Couldn't read those screenshots. Try again."))
        }
        list.push(
          ...body.artists.map(name => ({ name, from: 'artists' as const })),
          ...body.songArtists.map(name => ({ name, from: 'songs' as const })),
        )
        notWrapped = body.notWrapped
      }
      const have = new Set(list.map(n => nameKey(n.name)))
      for (const name of typedNames) {
        if (!have.has(nameKey(name))) list.push({ name, from: 'typed' })
      }
      if (list.length === 0) {
        throw new Error(notWrapped
          ? "That doesn't look like a Spotify Wrapped or Apple Music Replay screen. Screenshot your top artists, songs or albums, then add it here."
          : "Couldn't find any artists' names in those. Try a clearer screenshot.")
      }

      setFound(list.length)
      recordWrappedStep('added')
      if (match) {
        // Another screenshot, added to the list already made.
        await addNames(list)
        clearImages()
        setStage('results')
        return
      }
      const result = await postMatch(list, origin)
      setMatch(result)
      setMatchedFor(originKey)
      setNames(list)
      setTicked(new Set(result.artists.map(a => a.name)))
      setPlace(origin ? 'near' : 'anywhere')
      setTab('upcoming')
      clearImages()
      setTypedNames([])
      setStage('results')
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read those screenshots. Try again.")
    } finally {
      setReading(false)
    }
  }

  // The catalogue only reaches back to when it began capturing shows, so ask
  // for the rest of the year (the person's top artists) once the lists are
  // up, and again if the place distances are measured from changes.
  const earlierKey = baseMatch
    ? `${originKey}|${baseMatch.artists.filter(a => a.matched).slice(0, 8).map(a => a.name).join('|')}`
    : ''
  useEffect(() => {
    if (!baseMatch || !earlierKey) return
    let live = true
    const top = baseMatch.artists.filter(a => a.matched).slice(0, 8).map(a => ({ name: a.name, imageUrl: a.imageUrl }))
    fetch('/api/wrapped/earlier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ artists: top, ...(origin ? { lat: origin.lat, lng: origin.lng } : {}) }),
    })
      .then(res => (res.ok ? res.json() : null))
      .then(body => { if (live && body && Array.isArray(body.shows)) setEarlier(body.shows) })
      .catch(() => { /* the catalogue's lists stand */ })
    return () => { live = false }
  // The key is the whole input: the artists and the place.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [earlierKey])

  // The place the distances are measured from has changed since the lists
  // were made (a city picked, or the browser's location prompt answered):
  // look again, so Near me has distances to go on.
  useEffect(() => {
    if (!match || names.length === 0 || !origin || matchedFor === originKey) return
    let live = true
    postMatch(names, origin)
      .then(result => {
        if (!live) return
        setMatch(result)
        setMatchedFor(originKey)
        setPlace('near')
      })
      .catch(() => { /* keep the lists we have */ })
    return () => { live = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originKey, match, names, matchedFor])

  // ── What's shown ─────────────────────────────────────────────────────────

  const canFilterNearby = !!origin && matchedFor === originKey
  const inPlace = useCallback((show: WrappedShow) => (
    place === 'anywhere' || !canFilterNearby
    || (show.distanceMiles != null && show.distanceMiles <= nearby.radiusMiles)
  ), [place, canFilterNearby, nearby.radiusMiles])

  const upcoming = useMemo(() => (match?.upcoming ?? []).filter(s => ticked.has(s.wrappedArtist) && inPlace(s)), [match, ticked, inPlace])
  const past = useMemo(() => (match?.past ?? []).filter(s => ticked.has(s.wrappedArtist) && inPlace(s)), [match, ticked, inPlace])
  const tickedArtists = useMemo(() => (match?.artists ?? []).filter(a => a.matched && ticked.has(a.name)), [match, ticked])
  // What the story card and the You card list: every artist on their Wrapped
  // in its order, less any they dropped. One Gigl has no shows for (Steely
  // Dan, Grateful Dead) still belongs in their top five; it just shows as not
  // seen live.
  const wrappedArtists = useMemo(() => (match?.artists ?? []).filter(a => ticked.has(a.name)), [match, ticked])

  // The artists they kept, remembered whenever the lists are showing, for the
  // Your Wrapped card on You (lib/wrapped/artists.ts).
  useEffect(() => {
    if (stage !== 'results' || wrappedArtists.length === 0) return
    const season = setting ? seasonOf(setting) : String(new Date().getFullYear())
    saveWrappedArtists({ season, artists: wrappedArtists.map(a => ({ name: a.name, from: a.from })) }, user)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, wrappedArtists, setting, userId])

  // Back to the lists from the artists they kept last time, from "Open" on
  // the Your Wrapped card. With nothing kept on this phone or account, it's
  // the popup, to add a Wrapped.
  async function reopen() {
    window.history.replaceState(null, '', '/feed')
    // The account as it is now, not the session's copy, which can be an hour
    // old: reopening from a stale list showed it and then saved it back over
    // the newer one (the save below runs whenever the lists show).
    const fresh = user ? (await createClient().auth.getUser().catch(() => null))?.data.user ?? user : null
    const saved = readWrappedArtists(fresh)
    if (!saved) { setStage('add'); return }
    const list: WrappedName[] = saved.artists.map(a => ({ name: a.name, from: a.from }))
    setStage('add')
    setReadingLabel('Looking for your shows')
    setFound(null)
    setReading(true)
    setError(null)
    try {
      const result = await postMatch(list, origin)
      setMatch(result)
      setMatchedFor(originKey)
      setNames(list)
      setTicked(new Set(result.artists.map(a => a.name)))
      setPlace(origin ? 'near' : 'anywhere')
      setTab('upcoming')
      setStage('results')
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open your Wrapped. Try again.")
    } finally {
      setReading(false)
    }
  }

  const photo = useArtistImages(useMemo(() => [
    ...(match?.artists ?? []).map(a => a.name),
    ...(match?.past ?? []).map(s => s.artist),
  ], [match]))

  const rankOf = useCallback((name: string) => match?.artists.find(a => a.name === name)?.rank ?? null, [match])

  function toggleArtist(name: string) {
    setTicked(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  // ── Results: what's already saved and logged ─────────────────────────────

  useEffect(() => {
    if (stage !== 'results' || !match) return
    if (!user) {
      const stash = readStash()
      setSavedIds(new Set(stash.saves.map(s => s.id)))
      setLogs(Object.fromEntries(stash.logs.map(l => [l.artist_id, l])))
      return
    }
    fetchSavedShowIds(user.id).then(setSavedIds).catch(err => console.error('saved show ids failed:', err))
    const pastIds = match.past.map(s => s.id)
    if (pastIds.length === 0) return
    createClient()
      .from('logged_shows')
      .select('artist_id, artist_name, venue, show_date, performance_rating, venue_rating, review')
      .eq('user_id', user.id)
      .in('artist_id', pastIds)
      .then(({ data, error: readError }) => {
        if (readError) { console.error('logged shows failed:', readError.message); return }
        setLogs(prev => {
          const next = { ...prev }
          for (const row of data ?? []) {
            if (!row.performance_rating || !row.venue_rating) continue
            next[row.artist_id] = {
              artist_id: row.artist_id, artist_name: row.artist_name, stage: null, day: null,
              venue: row.venue, show_date: row.show_date,
              performance_rating: row.performance_rating, venue_rating: row.venue_rating,
              review: row.review, tags: null,
            }
          }
          return next
        })
      })
  }, [stage, match, user])

  // ── Saving, following, logging ───────────────────────────────────────────

  function toggleSave(show: WrappedShow) {
    const savable: SavableShow = {
      id: show.id, artist: show.artist, venue: show.venue, city: show.city, state: show.state,
      isoDate: show.isoDate, imageUrl: show.imageUrl,
    }
    const saved = savedIds.has(show.id)
    setSavedIds(prev => {
      const next = new Set(prev)
      if (saved) next.delete(show.id)
      else next.add(show.id)
      return next
    })
    if (!user) {
      if (saved) stashUnsave(show.id)
      else stashSave(savable)
      return
    }
    const write = saved ? unsaveShow(user.id, show.id) : saveShow(user.id, savable, false)
    write.catch(err => {
      console.error('saving a Wrapped show failed:', err)
      setSavedIds(prev => {
        const next = new Set(prev)
        if (saved) next.add(show.id)
        else next.delete(show.id)
        return next
      })
    })
  }

  function followAll() {
    const artistNames = tickedArtists.map(a => a.name)
    setFollowing(true)
    if (!user) { stashFollows(artistNames); return }
    Promise.all(artistNames.map(name => followName(user.id, { kind: 'artist', name, city: '', state: '' })))
      .catch(err => {
        console.error('following Wrapped artists failed:', err)
        setFollowing(false)
      })
  }

  // Delete a log from its sheet: from the account when there is one, or from
  // what's kept on this phone until sign-up.
  async function deleteLogged(artistId: string): Promise<string | null> {
    if (user) {
      const failure = await deleteLogForShow(user.id, artistId)
      if (failure) return failure
    } else {
      unstashLog(artistId)
    }
    setLogs(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== artistId)))
    setLogging(null)
    return null
  }

  function saveLog(draft: GuestDraft, removedReview: boolean) {
    setLogs(prev => ({ ...prev, [draft.artist_id]: draft }))
    setLogging(null)
    recordWrappedStep('logged')
    if (!user) { stashLog(draft); return }
    queueLog(user.id, draft, removedReview)
    void flushPendingLogs()
  }

  // What the story card prints: the shows they marked "I was there" here,
  // with the stars they gave each, and their other top artists.
  const shareData = useMemo<ShareCardData>(() => {
    const seenShows = (match?.past ?? []).filter(s => logs[s.id] && ticked.has(s.wrappedArtist))
    const seen = new Set(seenShows.map(s => s.wrappedArtist))
    return {
      shows: seenShows.slice(0, MAX_SHOWS).map(s => {
        const log = logs[s.id]
        return {
          date:   s.isoDate ?? '',
          artist: s.artist,
          venue:  [s.venue, s.city].filter(Boolean).join(', '),
          stars:  log.performance_rating && log.venue_rating ? computeShowScore(log.performance_rating, log.venue_rating) : null,
          image:  match?.artists.find(a => a.name === s.wrappedArtist)?.imageUrl ?? s.imageUrl ?? null,
        }
      }),
      rest: wrappedArtists.filter(a => !seen.has(a.name)).slice(0, MAX_REST).map(a => a.name),
    }
  }, [match, logs, ticked, wrappedArtists])

  // Finished, by Share or Done: it stops coming back this season (on this
  // phone, and on the account for a member; a guest's is copied on after
  // sign-up).
  function markFinished() {
    if (setting) markPopupDone(setting, user)
    if (!user) markStashDone()
  }

  function done() {
    markFinished()
    finish()
  }

  // The card to post to a story, when there's anything to put on it.
  function share() {
    markFinished()
    if (shareData.shows.length > 0 || shareData.rest.length > 0) { setStage('share'); return }
    finish()
  }

  // The share screen's way out, or Done when there's nothing to share.
  function finish() {
    if (user) { close(); return }
    setStage('closed')
    router.push('/auth')
  }

  // ── Screens ──────────────────────────────────────────────────────────────

  if (stage === 'closed') return null

  if (stage === 'add') {
    // With a list already made, this is "add another screenshot": closing it
    // goes back to the list rather than ending everything.
    return (
      <WrappedUpload
        images={images}
        another={!!match}
        signedIn={signedIn}
        reading={reading}
        readingLabel={readingLabel}
        found={found}
        error={error}
        typed={typedNames}
        onPick={pick}
        onRemove={removeImage}
        onType={addTypedName}
        onUntype={name => setTypedNames(prev => prev.filter(n => n !== name))}
        onRead={read}
        onClose={match ? () => { clearImages(); setError(null); setStage('results') } : close}
      />
    )
  }

  if (stage === 'share') {
    return <WrappedShare data={shareData} signedIn={signedIn} onFinish={finish} />
  }

  if (stage === 'results' && match) {
    return (
      <>
        <FlowScreen
          title="Your Wrapped"
          onClose={close}
          footer={
            <ResultsFooter
              tab={tab}
              signedIn={signedIn}
              onNext={() => setTab('past')}
              onShare={share}
              onDone={done}
            />
          }
        >
          <WrappedResults
            tab={tab}
            onTab={setTab}
            place={place}
            onPlace={setPlace}
            radiusMiles={nearby.radiusMiles}
            canFilterNearby={canFilterNearby}
            city={city}
            onPickCity={setCity}
            // Back to the phone's own location, asking for it if it's off.
            onClearCity={() => { setCity(null); if (!nearby.active) nearby.enable() }}
            hasDeviceLocation={!!nearby.coords}
            artists={match.artists}
            ticked={ticked}
            onToggle={toggleArtist}
            onAddTyped={addTyped}
            adding={adding}
            addNote={addNote}
            onAnother={() => { clearImages(); setError(null); setStage('add') }}
            artistCount={tickedArtists.length}
            upcoming={upcoming}
            past={past}
            rankOf={rankOf}
            photo={photo}
            savedIds={savedIds}
            onToggleSave={toggleSave}
            logs={logs}
            onLog={setLogging}
            following={following}
            onFollowAll={followAll}
          />
        </FlowScreen>
        {logging && (
          <WrappedLogSheet
            show={logging}
            photo={logging.imageUrl ?? photo(logging.artist)}
            signedIn={signedIn}
            existing={logs[logging.id] ?? null}
            onSave={saveLog}
            onDelete={() => deleteLogged(logging.id)}
            onClose={() => setLogging(null)}
          />
        )}
      </>
    )
  }

  return null
}

'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AtSign, Bell, CalendarDays, Heart, MessageCircle, UserPlus } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { CommentsModal } from '@/components/CommentsModal'
import { TicketPill } from '@/components/TicketPill'
import { ArtistPhoto, Label, PersonPhoto, btnPrimary, btnSecondary } from '@/components/ui'
import { createClient } from '@/lib/supabase/client'
import { loadNotifications, markNotificationsSeen, type Notification, type NotificationPerson } from '@/lib/notifications'
import { reviewPath } from '@/lib/share'
import { artistHref } from '@/lib/showLinks'

// Notifications on You (lib/notifications.ts works out the list). They live
// behind a bubble on the corner of your profile card: the faces of who it's
// from, a count of what is new, and a bell. Tapping it opens the list in a
// popover under it, and opening it marks everything seen, which clears the
// count on the dock's You tab too.

// Rows shown before "Show all". Everything else stays collapsed.
const PREVIEW = 3

// A notification older than this is tucked behind its own "older" toggle,
// closed until it's tapped, so the section is about what's recent.
const OLD_AFTER_MS = 3 * 24 * 60 * 60 * 1000

function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - Date.parse(iso)) / 60000)
  if (mins < 1)  return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

const KIND_ICONS: Record<Notification['kind'], LucideIcon> = {
  follow:  UserPlus,
  like:    Heart,
  commentLike: Heart,
  comment: MessageCircle,
  mention: AtSign,
  tag:     AtSign,
  show:    CalendarDays,
}

function Handle({ person }: { person: NotificationPerson }) {
  return <b className="font-semibold text-ink">@{person.username}</b>
}

// A photo in the bubble: a person, or the artist of a show you're going to.
interface Face { id: string; name: string; src: string | null; show: boolean }

function faceOf(item: Notification): Face {
  // By artist, so two nights of one run show their photo once.
  if (item.kind === 'show') return { id: 'show:' + item.show.artist.toLowerCase(), name: item.show.artist, src: item.show.image_url, show: true }
  const person = 'actors' in item ? item.actors[0] : item.actor
  return { id: person.id, name: person.display_name || person.username, src: person.avatar_url, show: false }
}

// The first `limit` different faces down the list, so one person with three
// things to say shows once.
function facesOf(items: Notification[], limit: number): Face[] {
  const found = new Map<string, Face>()
  for (const item of items) {
    const face = faceOf(item)
    if (!found.has(face.id)) found.set(face.id, face)
  }
  return Array.from(found.values()).slice(0, limit)
}

// The bubble on the corner of your profile card, and the popover it opens: the
// latest few, "Show all", and the older ones (NotificationsView draws the
// list). Render it last inside a card that is position: relative.
export function NotificationsBell({ username }: { username: string | null }) {
  const { user } = useAuth()
  const [items, setItems]       = useState<Notification[] | null>(null)
  const [failed, setFailed]     = useState(false)
  const [open, setOpen]         = useState(false)
  // Opened at least once this visit: the count goes.
  const [seen, setSeen]         = useState(false)
  // The log whose comments are open, from a comment row.
  const [comments, setComments] = useState<string | null>(null)
  // Follow back, keyed by person: true once followed from here.
  const [followed, setFollowed] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (!user) return
    let live = true
    loadNotifications(user.id)
      .then(list => {
        if (!live) return
        setItems(list)
      })
      .catch(err => {
        console.error('notifications failed:', err)
        if (live) setFailed(true)
      })
    return () => { live = false }
  }, [user?.id])

  // Seen once the list is actually opened. Until then nothing is marked, so
  // the dock's count on You still says something new came in.
  useEffect(() => {
    if (!open) return
    setSeen(true)
    if (user && items) markNotificationsSeen(user.id)
  }, [user?.id, items, open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  async function followBack(person: NotificationPerson) {
    if (!user) return
    setFollowed(prev => ({ ...prev, [person.id]: true }))
    const { error } = await createClient().from('follows').insert({ follower_id: user.id, following_id: person.id })
    if (error && error.code !== '23505') {
      console.error('follow back failed:', error.message)
      setFollowed(prev => ({ ...prev, [person.id]: false }))
    }
  }

  // Says nothing while loading, or if it couldn't load: the rest of You
  // doesn't depend on it.
  if (!user || failed || items == null) return null

  // With something new, up to three of the people (or shows) behind it. With
  // nothing new, the last two people, faded. Nobody yet: the bell alone.
  const fresh = seen ? [] : items.filter(item => item.unseen)
  const count = fresh.length
  const faces = count > 0 ? facesOf(fresh, 3) : facesOf(items.filter(item => item.kind !== 'show'), 2)

  // Borders are spelled out as colours here: border-ink/35 and the like don't
  // come out faint with this app's soft `border-ink`.
  const look = open
    ? 'bg-accent text-cream border-accent'
    : 'bg-cream text-ink ' + (
      count > 0 ? 'border-accent'
      : faces.length > 0 ? 'border-[rgb(var(--c-ink)/0.35)]'
      : 'border-[rgb(var(--c-ink)/0.7)]'
    )

  return (
    <div className="contents">
      {/* Flush with the card's right edge (-1px is the card's own border).
          Only above the sticky header while its list is open. */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-label={count > 0 ? 'Notifications, ' + count + ' new' : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={
          'absolute -top-[18px] -right-px h-[34px] rounded-full border-1.5 flex items-center justify-center transition-colors ' +
          (open ? 'z-[61] ' : 'z-10 ') +
          (faces.length > 0 ? 'gap-2 pl-[3px] pr-[9px] ' : 'w-[34px] ') +
          look
        }
      >
        {faces.length > 0 && (
          <span aria-hidden className={'flex ' + (count === 0 && !open ? 'opacity-60' : '')}>
            {faces.map((face, i) => {
              const size = count > 0 ? 'w-[26px] h-[26px]' : 'w-[22px] h-[22px]'
              return (
                <span key={face.id} className={'relative ' + (i > 0 ? '-ml-2' : '')} style={{ zIndex: faces.length - i }}>
                  {face.show ? (
                    // ArtistPhoto, for its placeholder when a linked photo has gone.
                    <ArtistPhoto
                      name={face.name}
                      src={face.src}
                      iconSize={12}
                      className={size + ' rounded-[7px] border-2 border-cream overflow-hidden [&>div]:rounded-[5px]'}
                    />
                  ) : (
                    <PersonPhoto
                      name={face.name}
                      src={face.src}
                      className={size + ' border-2 border-cream ' + (count > 0 ? 'text-[11px]' : 'text-[10px]')}
                    />
                  )}
                </span>
              )
            })}
          </span>
        )}
        {count > 0 && (
          <span className="font-mono text-[11px] font-bold uppercase text-accent-light whitespace-nowrap">
            {count > 9 ? '9+' : count} new
          </span>
        )}
        <Bell className="w-4 h-4 flex-shrink-0" strokeWidth={2} />
      </button>

      {open && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close notifications"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[60] cursor-default bg-paper/60"
          />
          <div role="dialog" aria-label="Notifications" className="absolute -right-px top-[26px] z-[61] w-[min(316px,calc(100%_-_16px))]">
            <div className="max-h-[70vh] overflow-y-auto rounded-card border-1.5 border-ink bg-cream p-3 shadow-riso-lg">
              <NotificationsView
                bare
                items={items}
                username={username}
                followed={followed}
                onFollowBack={followBack}
                onOpenComments={id => { setOpen(false); setComments(id) }}
              />
            </div>
            {/* The notch pointing at the bell. */}
            <span aria-hidden className="pointer-events-none absolute -top-2 right-[11px] h-3.5 w-3.5 rotate-45 border-l-[1.5px] border-t-[1.5px] border-ink bg-cream" />
          </div>
        </>
      )}

      {comments && (
        <CommentsModal loggedShowId={comments} onClose={() => setComments(null)} onCountChange={() => {}} />
      )}
    </div>
  )
}

// The section itself, without loading anything, so the style guide
// (/design) can show it with sample rows.
export function NotificationsView({ items, username, followed, onFollowBack, onOpenComments, hidden = false, onToggleHidden, bare = false }: {
  items:          Notification[]
  username:       string | null
  followed:       Record<string, boolean>
  onFollowBack:   (person: NotificationPerson) => void
  onOpenComments: (loggedShowId: string) => void
  // The list put away: only the heading (and its "N new") stays, with Show.
  hidden?:        boolean
  onToggleHidden?: () => void
  // Rows without their own heavy border and shadow, for inside the bell's popover.
  bare?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [showOlder, setShowOlder] = useState(false)
  const newCount = items.filter(item => item.unseen).length

  // Split once per render. The list is newest-first (reminders, then the
  // rest by time), but this doesn't depend on that order.
  const cutoff = Date.now() - OLD_AFTER_MS
  const recent = items.filter(item => Date.parse(item.at) >= cutoff)
  const older  = items.filter(item => Date.parse(item.at) < cutoff)
  const shown  = expanded ? recent : recent.slice(0, PREVIEW)
  // While "Show all" is closed it is the only control: the older toggle waits
  // for it. With nothing more to open, the older toggle is just there.
  const olderVisible = expanded || recent.length <= PREVIEW

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <Label>Notifications</Label>
        <div className="flex items-baseline gap-3">
          {newCount > 0 && <Label tone="accent">{newCount} new</Label>}
          {onToggleHidden && items.length > 0 && (
            <button
              type="button"
              onClick={onToggleHidden}
              aria-expanded={!hidden}
              className="text-[12px] font-semibold text-ink-muted underline underline-offset-[3px]"
            >
              {hidden ? 'Show' : 'Hide'}
            </button>
          )}
        </div>
      </div>

      {hidden ? null : items.length === 0 ? (
        <p className="text-[13px] leading-snug text-ink-faint">
          Nothing yet. New followers, likes and comments on your logs, and reminders for shows you&apos;ve saved show up here, unless you turn them off in{' '}
          <Link href="/settings" className="underline underline-offset-[3px]">Settings</Link>.
        </p>
      ) : recent.length > 0 && (
        <NotificationRows
          rows={shown}
          username={username}
          followed={followed}
          onFollowBack={onFollowBack}
          onOpenComments={onOpenComments}
          bare={bare}
        />
      )}

      {!hidden && recent.length > PREVIEW && (
        <button
          type="button"
          onClick={() => setExpanded(open => !open)}
          className={`${btnSecondary} w-full py-2.5 text-[11px]`}
        >
          {expanded ? 'Show fewer' : `Show all ${recent.length}`}
        </button>
      )}

      {!hidden && olderVisible && older.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setShowOlder(open => !open)}
            aria-expanded={showOlder}
            className={`${btnSecondary} w-full py-2.5 text-[11px]`}
          >
            {showOlder ? 'Hide older' : `${older.length} ${older.length === 1 ? 'notification' : 'notifications'} older than 3 days`}
          </button>
          {showOlder && (
            <NotificationRows
              rows={older}
              username={username}
              followed={followed}
              onFollowBack={onFollowBack}
              onOpenComments={onOpenComments}
              bare={bare}
            />
          )}
        </>
      )}
    </section>
  )
}

// One card of rows.
function NotificationRows({ rows, username, followed, onFollowBack, onOpenComments, bare = false }: {
  rows:           Notification[]
  username:       string | null
  followed:       Record<string, boolean>
  onFollowBack:   (person: NotificationPerson) => void
  onOpenComments: (loggedShowId: string) => void
  bare?:          boolean
}) {
  return (
    <div className={bare ? 'overflow-hidden rounded-card border border-ink' : 'rounded-card border-1.5 border-ink bg-cream shadow-riso overflow-hidden'}>
      {rows.map((item, i) => (
        <Row
          key={item.key}
          item={item}
          index={i}
          username={username}
          followed={item.kind === 'follow' ? (followed[item.actor.id] ?? item.followingBack) : false}
          onFollowBack={onFollowBack}
          onOpenComments={onOpenComments}
          bare={bare}
        />
      ))}
    </div>
  )
}

function Row({ item, index, username, followed, onFollowBack, onOpenComments, bare = false }: {
  item:           Notification
  index:          number
  username:       string | null
  followed:       boolean
  onFollowBack:   (person: NotificationPerson) => void
  onOpenComments: (loggedShowId: string) => void
  bare?:          boolean
}) {
  const KindIcon = KIND_ICONS[item.kind]
  const wrapClass = `${index % 2 ? 'bg-cream-alt' : ''} ${index > 0 ? (bare ? 'border-t border-ink' : 'border-t border-ink/10') : ''}`
  const rowClass = 'flex items-center gap-3 px-3 py-2.5'

  const photo = item.kind === 'show'
    ? <ArtistPhoto name={item.show.artist} src={item.show.image_url} className="w-10 h-10" iconSize={14} />
    : <PersonPhoto
        name={(person => person.display_name || person.username)('actors' in item ? item.actors[0] : item.actor)}
        src={('actors' in item ? item.actors[0] : item.actor).avatar_url}
        className="w-10 h-10 text-sm border-1.5 border-ink"
      />

  let text: React.ReactNode
  let when = timeAgo(item.at)
  switch (item.kind) {
    case 'follow':
      text = <><Handle person={item.actor} /> followed you</>
      break
    case 'like': {
      const others = item.total - 1
      text = (
        <>
          <Handle person={item.actors[0]} />
          {others === 1 && <> and <Handle person={item.actors[1]} /></>}
          {others > 1 && <> and {others} others</>}
          {' '}liked your <b className="font-semibold text-ink">{item.log.artistName}</b> review
        </>
      )
      break
    }
    case 'commentLike': {
      const others = item.total - 1
      text = (
        <>
          <Handle person={item.actors[0]} />
          {others === 1 && <> and <Handle person={item.actors[1]} /></>}
          {others > 1 && <> and {others} others</>}
          {' '}liked your comment on <b className="font-semibold text-ink">{item.log.artistName}</b>:{' '}
          <span className="text-ink-muted">&ldquo;{item.body}&rdquo;</span>
        </>
      )
      break
    }
    case 'comment':
      text = (
        <>
          <Handle person={item.actor} /> commented on <b className="font-semibold text-ink">{item.log.artistName}</b>:{' '}
          <span className="text-ink-muted">&ldquo;{item.body}&rdquo;</span>
        </>
      )
      break
    case 'mention':
      text = (
        <>
          <Handle person={item.actor} /> mentioned you on <b className="font-semibold text-ink">{item.log.artistName}</b>:{' '}
          <span className="text-ink-muted">&ldquo;{item.body}&rdquo;</span>
        </>
      )
      break
    case 'tag':
      text = <><Handle person={item.actor} /> tagged you at <b className="font-semibold text-ink">{item.log.artistName}</b></>
      break
    case 'show':
      text = <><b className="font-semibold text-ink">{item.show.artist}</b> is {item.when} at {item.show.venue}</>
      when = item.when === 'tonight' ? 'Tonight' : 'Tomorrow'
      break
  }

  const body = (
    <>
      <span className="relative flex-shrink-0">
        {photo}
        <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-accent text-cream border-1.5 border-ink flex items-center justify-center">
          <KindIcon className="w-2.5 h-2.5" strokeWidth={2.5} fill={item.kind === 'like' || item.kind === 'commentLike' ? 'currentColor' : 'none'} />
        </span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] leading-snug text-ink-muted line-clamp-2">{text}</span>
        <span className={`block mt-0.5 text-[10px] font-semibold uppercase tracking-label ${item.kind === 'show' ? 'text-accent' : 'text-ink-faint'}`}>{when}</span>
      </span>
    </>
  )

  const mainClass = 'flex-1 min-w-0 flex items-center gap-3 text-left'
  let main: React.ReactNode
  switch (item.kind) {
    case 'follow':
      main = <Link href={`/u/${item.actor.username}`} className={mainClass}>{body}</Link>
      break
    case 'like':
      main = <Link href={username ? reviewPath(username, item.log.artistId) : `/artist/${encodeURIComponent(item.log.artistId)}`} className={mainClass}>{body}</Link>
      break
    case 'commentLike':
    case 'comment':
    case 'mention':
      main = <button type="button" onClick={() => onOpenComments(item.log.id)} className={mainClass}>{body}</button>
      break
    case 'tag':
      main = <Link href={reviewPath(item.actor.username, item.log.artistId)} className={mainClass}>{body}</Link>
      break
    case 'show':
      main = <Link href={artistHref(item.show.artist)} className={mainClass}>{body}</Link>
      break
  }

  return (
    <div className={wrapClass}>
    <div className={rowClass}>
      {main}
      {item.kind === 'follow' ? (
        followed
          ? <span className={`${btnSecondary} flex-shrink-0 px-2.5 py-1.5 text-[10px]`}>Following</span>
          : (
            <button type="button" onClick={() => onFollowBack(item.actor)} className={`${btnPrimary} flex-shrink-0 px-2.5 py-1.5 text-[10px]`}>
              Follow back
            </button>
          )
      ) : item.unseen ? (
        <span className="flex-shrink-0 w-2 h-2 rounded-full bg-accent" aria-label="New" />
      ) : null}
    </div>
    {/* A show you're going to, tomorrow or tonight: a ticket, if you haven't one. */}
    {item.kind === 'show' && item.show.ticketUrl && (
      <div className="px-3 pb-2.5 pl-[64px] -mt-1">
        <TicketPill showId={item.show.show_id ?? item.show.id} artist={item.show.artist} url={item.show.ticketUrl} className="!mt-0" />
      </div>
    )}
    </div>
  )
}

'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import { ArrowUp, ImagePlus, Loader2, MessageCircle, X } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { Sheet } from '@/components/Sheet'
import { StarRatingRow } from '@/components/StarRatingRow'
import { createClient } from '@/lib/supabase/client'
import { useMyProfile } from '@/lib/useMyProfile'
import { RATING_WORDS } from '@/lib/rating'
import {
  FEEDBACK_MAX_LENGTH, feedbackShotUrl, isFeedbackNotSetUp, loadMyFeedback, rateFeedback, sendFeedback,
  sendFollowUp, threadActivity, type FeedbackKind, type FeedbackThread,
} from '@/lib/feedback'
import { markFeedbackSeen, newestTeamReplyAt, useFeedbackUnread } from '@/lib/feedbackUnread'

// "Talk to Gigl.": a small chat bubble above the dock on Feed, Upcoming,
// Rankings and You (mounted by components/BottomNav.tsx) that opens a
// scripted chat, not an AI one. People pick a bug, an idea or some love,
// write it with an optional screenshot, and can star Gigl afterwards. The
// team answers from /admin/feedback, the answer shows up in this same chat,
// and the bubble carries an amber dot until it has been read. The data is in
// lib/feedback.ts, the dot in lib/feedbackUnread.ts. Signed in only: signed
// out there's no bubble, since an answer would have nowhere to go.
//
// Closing the chat clears it: the next opening starts empty, and only brings
// back a thread that has moved since (a team reply, with what it answers).
// Nothing is deleted; the team still has it all in /admin/feedback.
//
// Borders are plain `border-ink`, the soft hairline: tailwind.config.js sets
// borderColor.ink to a bare CSS variable, so opacity forms (border-ink/30)
// are never generated and fall back to Tailwind's light grey. That includes
// btnSecondary's, so the quick-reply pills spell out ink at 30% themselves
// (`pillBtn`), the outline the approved mockup draws them with.
//
// Split in two so the style guide can draw it with sample data:
// FeedbackChatView only draws what it's given (lines, quick replies, the
// composer), and FeedbackBubble runs the script and the Supabase calls.

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

// ── The script ───────────────────────────────────────────────────────────

const KIND_LABELS: Record<FeedbackKind, string> = {
  bug:  "Something's broken",
  idea: 'I have an idea',
  love: 'I love something',
}

const KIND_PROMPTS: Record<FeedbackKind, string> = {
  bug:  'Sorry about that. What happened? A screenshot helps.',
  idea: 'Love that. What would you add or change?',
  love: 'That made our day. What do you love?',
}

const KIND_PLACEHOLDERS: Record<FeedbackKind, string> = {
  bug:  'What happened?',
  idea: 'Your idea…',
  love: 'Tell us…',
}

export const FEEDBACK_COPY = {
  title:         'Talk to Gigl',
  blurb:         'Bugs, ideas, love. It all goes to the team.',
  welcomeBack:   'Welcome back. Anything else?',
  sent:          "Got it, thanks. We'll reply right here.",
  askRating:     "How's Gigl so far?",
  rated:         'Thanks!',
  somethingElse: 'Something else?',
  notSetUp:      "Feedback isn't switched on yet.",
  idle:          'Pick one above',
  reply:         'Your reply…',
} as const

export function feedbackGreeting(firstName: string | null): string {
  return `Hi${firstName ? `, ${firstName}` : ''}. Found a bug, got an idea, or just want to say something?`
}

// ── What the view draws ──────────────────────────────────────────────────

// One line of the conversation. `at` (ISO) puts a quiet date between lines
// from different days; lines without one belong with the line before.
export type ChatLine =
  | { key: string; at?: string; from: 'bot'; text: string }
  | { key: string; at?: string; from: 'team'; text: string; author: string | null }
  // Your own message. `shot` is the screenshot's URL; `shotPending` holds
  // its place while a signed URL is on its way.
  | { key: string; at?: string; from: 'me'; text: string; shot?: string | null; shotPending?: boolean }
  // "How's Gigl so far?" with the stars, for one thread. `saved` once the
  // rating has been stored, which adds the bot's thanks.
  | { key: string; at?: string; from: 'rate'; threadId: string; value: number; saved: boolean }

// A quick-reply pill. Ids are a FeedbackKind, or `reply:<thread id>`.
export interface ChatChoice { id: string; label: string }

export const KIND_CHOICES: ChatChoice[] = (['bug', 'idea', 'love'] as const).map(kind => ({ id: kind, label: KIND_LABELS[kind] }))

// The bar at the foot of the chat. Leave it out (null) to hide it, which is
// what happens while feedback isn't set up.
export interface FeedbackComposer {
  // Off until a kind or a reply has been picked.
  enabled:      boolean
  placeholder:  string
  draft:        string
  onDraft:      (text: string) => void
  // A reply can't carry a screenshot.
  canAttach:    boolean
  // Preview URL of the attached screenshot.
  shot:         string | null
  onAttach:     (file: File) => void
  onRemoveShot: () => void
  sending:      boolean
  // One plain line, shown above the bar.
  error:        string | null
  onSend:       () => void
  // Bumped to put the cursor in the box (after a pick).
  focusKey?:    number
}

// Your threads as conversation lines, oldest first by when each line was
// sent: each first message (with its screenshot) and the replies either way.
// One timeline rather than thread by thread, so the dates between lines only
// ever move forward; a team reply to an older thread still lands at the
// bottom, in view, as the newest line. `shotUrls` maps a screenshot's path
// to its signed URL (null if it couldn't be signed); a path not in it yet
// draws a placeholder.
export function historyLines(threads: FeedbackThread[], shotUrls: Record<string, string | null> = {}): ChatLine[] {
  const lines: ChatLine[] = []
  for (const thread of threads) {
    const path = thread.shotPath
    lines.push({
      key: `t-${thread.id}`, at: thread.createdAt, from: 'me', text: thread.body,
      shot: path ? shotUrls[path] ?? null : null,
      shotPending: !!path && !(path in shotUrls),
    })
    for (const message of thread.messages) {
      lines.push(message.fromTeam
        ? { key: `m-${message.id}`, at: message.createdAt, from: 'team', text: message.body, author: message.authorName }
        : { key: `m-${message.id}`, at: message.createdAt, from: 'me', text: message.body })
    }
  }
  // A stable sort, so a first message stays ahead of anything stamped the
  // same instant.
  const time = (line: ChatLine) => Date.parse(line.at ?? '') || 0
  return lines.sort((a, b) => time(a) - time(b))
}

// ── Cleared on close ─────────────────────────────────────────────────────

// How far the chat had got when it was last closed on this phone
// (localStorage): the time of the newest line that was on screen. Always a
// server time off a message, never the phone's clock, which may run ahead
// of the server's and hide a reply that came in since.
const CLEARED_KEY = 'gigl_feedback_cleared_at:'

function readCleared(userId: string): string | null {
  try { return window.localStorage.getItem(CLEARED_KEY + userId) } catch { return null }
}

function writeCleared(userId: string, iso: string) {
  try { window.localStorage.setItem(CLEARED_KEY + userId, iso) } catch { /* private mode */ }
}

function laterOf(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return Date.parse(a) >= Date.parse(b) ? a : b
}

// The threads to draw after the chat was cleared at `clearedAt`: those with
// a message since, whole, so a team reply comes with what it answers.
export function threadsSince(threads: FeedbackThread[], clearedAt: string | null): FeedbackThread[] {
  const cleared = clearedAt ? Date.parse(clearedAt) : NaN
  if (isNaN(cleared)) return threads
  return threads.filter(thread => Date.parse(threadActivity(thread)) > cleared)
}

// "Reply to Alex", when the thread that moved last has heard back from the
// team: a reply to an older thread counts, a thread sent after the reply
// doesn't.
export function replyChoice(threads: FeedbackThread[]): ChatChoice | null {
  let newest: FeedbackThread | null = null
  for (const thread of threads) {
    if (!newest || Date.parse(threadActivity(thread)) >= Date.parse(threadActivity(newest))) newest = thread
  }
  if (!newest) return null
  const team = [...newest.messages].reverse().find(message => message.fromTeam)
  if (!team) return null
  return { id: `reply:${newest.id}`, label: `Reply to ${team.authorName?.trim() || 'Gigl'}` }
}

// ── Dates between lines ──────────────────────────────────────────────────

function dayKey(iso: string): string | null {
  const d = new Date(iso)
  return isNaN(d.getTime()) ? null : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function dayLabel(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const days = Math.round(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
     new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000,
  )
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return d.toLocaleDateString('en-US', d.getFullYear() === now.getFullYear()
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' })
}

type Block =
  | { type: 'day'; key: string; label: string }
  | { type: 'left' | 'right'; key: string; lines: ChatLine[] }

// Runs of lines from one side share a block (and one Gigl mark on the
// left). Dates only appear when the conversation spans more than one day.
function toBlocks(lines: ChatLine[]): Block[] {
  const days = new Set(lines.map(line => (line.at ? dayKey(line.at) : null)).filter(Boolean))
  const showDays = days.size > 1
  const blocks: Block[] = []
  let lastDay: string | null = null
  for (const line of lines) {
    const day = line.at ? dayKey(line.at) : null
    if (showDays && line.at && day && day !== lastDay) {
      blocks.push({ type: 'day', key: `d-${line.key}`, label: dayLabel(line.at) })
      lastDay = day
    }
    const side = line.from === 'me' ? 'right' : 'left'
    const last = blocks[blocks.length - 1]
    if (last && last.type !== 'day' && last.type === side) last.lines.push(line)
    else blocks.push({ type: side, key: line.key, lines: [line] })
  }
  return blocks
}

// ── The view ─────────────────────────────────────────────────────────────

const bubbleText = 'px-3 py-[9px] text-[14px] leading-[1.4] text-ink whitespace-pre-wrap break-words'
const leftBubble = `rounded-[12px_12px_12px_4px] border border-ink bg-cream ${bubbleText}`
const rightBubble = `rounded-[12px_12px_4px_12px] border border-accent bg-accent/15 ${bubbleText}`
// btnSecondary's shape with an outline that is generated (see the top).
const pillBtn =
  'inline-flex min-h-[36px] items-center justify-center rounded-full border border-[rgb(var(--c-ink)/0.3)] ' +
  'bg-transparent px-3.5 text-[13px] font-bold text-ink disabled:opacity-50'

// Four lines of the composer's 22px text, plus its padding.
const MAX_INPUT_PX = 4 * 22 + 14

// The conversation and the composer, filling the height given in
// `className` (a sensible sheet height by default): the conversation
// scrolls, newest at the bottom, and the composer stays pinned under it.
export function FeedbackChatView({
  lines, loading = false, choices, onChoose, onRate, composer,
  className = 'h-[min(520px,calc(85vh_-_170px))]',
}: {
  lines:      ChatLine[]
  // History on its way: a quiet line at the bottom.
  loading?:   boolean
  // Quick replies under the last bot line.
  choices?:   ChatChoice[] | null
  onChoose?:  (id: string) => void
  onRate?:    (threadId: string, stars: number) => void
  composer:   FeedbackComposer | null
  className?: string
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)

  const blocks = useMemo(() => toBlocks(lines), [lines])
  const pills = choices && choices.length > 0 ? choices : null
  const last = blocks[blocks.length - 1]
  const pillsOwnBlock = !!pills && (!last || last.type !== 'left')

  // Newest line in view whenever something is added: at once until the
  // history is in, smoothly after that.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: scrolled.current ? 'smooth' : 'auto' })
    if (lines.length > 0 && !loading) scrolled.current = true
  }, [lines, choices, loading, composer?.error, composer?.shot])

  // A thumbnail that arrives late pushes the newest line down; follow it,
  // unless they've scrolled up to read.
  const onImage = useCallback(() => {
    const el = scrollRef.current
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTo({ top: el.scrollHeight })
  }, [])

  const pillRow = pills && (
    <div className="flex flex-wrap gap-1.5 pt-0.5">
      {pills.map(choice => (
        <button
          key={choice.id}
          type="button"
          onClick={() => onChoose?.(choice.id)}
          className={pillBtn}
        >
          {choice.label}
        </button>
      ))}
    </div>
  )

  return (
    <div className={`flex flex-col ${className}`}>
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div role="log" aria-label="Conversation" className="min-h-full flex flex-col justify-end gap-3 pb-3">
          {blocks.map((block, i) => {
            if (block.type === 'day') {
              return (
                <p key={block.key} suppressHydrationWarning className="self-center pt-1 font-mono text-[12px] font-bold uppercase text-ink-muted">
                  {block.label}
                </p>
              )
            }
            if (block.type === 'right') {
              return (
                <div key={block.key} className="self-end max-w-[80%] flex flex-col items-end gap-1.5">
                  {block.lines.map(line => line.from === 'me' && (
                    <Fragment key={line.key}>
                      <div className={rightBubble}>{line.text}</div>
                      {line.shot ? (
                        <a href={line.shot} target="_blank" rel="noopener noreferrer" aria-label="Open the screenshot">
                          <img
                            src={line.shot}
                            alt="Your screenshot"
                            onLoad={onImage}
                            className="h-24 w-auto max-w-[120px] rounded-[8px] border border-ink bg-cream object-cover"
                          />
                        </a>
                      ) : line.shotPending ? (
                        <div aria-hidden="true" className="h-24 w-14 rounded-[8px] border border-ink bg-cream" />
                      ) : null}
                    </Fragment>
                  ))}
                </div>
              )
            }
            const withPills = !pillsOwnBlock && i === blocks.length - 1
            return (
              <LeftBlock key={block.key}>
                {block.lines.map(line => {
                  if (line.from === 'rate') {
                    return (
                      <Fragment key={line.key}>
                        <div className={leftBubble}>{FEEDBACK_COPY.askRating}</div>
                        <div className="pl-0.5">
                          <StarRatingRow
                            label={FEEDBACK_COPY.askRating}
                            value={line.value}
                            onChange={stars => onRate?.(line.threadId, stars)}
                            words={RATING_WORDS.performance}
                            size={26}
                            hideLabel
                          />
                        </div>
                        {line.saved && <div className={leftBubble}>{FEEDBACK_COPY.rated}</div>}
                      </Fragment>
                    )
                  }
                  if (line.from === 'team') {
                    return (
                      <div key={line.key} className={leftBubble}>
                        {line.text}
                        <span className="mt-1 block text-[12.5px] text-ink-muted">&mdash; {line.author?.trim() || 'Gigl'}</span>
                      </div>
                    )
                  }
                  return line.from === 'bot' && <div key={line.key} className={leftBubble}>{line.text}</div>
                })}
                {withPills && pillRow}
              </LeftBlock>
            )
          })}
          {pillsOwnBlock && <LeftBlock>{pillRow}</LeftBlock>}
          {loading && (
            <p className="self-center py-1 font-mono text-[11px] font-bold uppercase text-ink-faint">Loading…</p>
          )}
        </div>
      </div>
      {composer && <Composer {...composer} />}
    </div>
  )
}

// Gigl's side: a Fraunces G in a small round mark beside the run of lines.
function LeftBlock({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-end gap-2 pr-6">
      <span
        aria-hidden="true"
        className="flex h-[26px] w-[26px] flex-shrink-0 items-center justify-center rounded-full border border-ink bg-cream font-display text-[13px] font-bold text-accent-light"
      >
        G
      </span>
      <div className="min-w-0 flex flex-col items-start gap-1.5">{children}</div>
    </div>
  )
}

function Composer({
  enabled, placeholder, draft, onDraft, canAttach, shot, onAttach, onRemoveShot, sending, error, onSend, focusKey,
}: FeedbackComposer) {
  const textRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const canSend = enabled && !sending && draft.trim().length > 0

  // One line to four, then it scrolls.
  useIsoLayoutEffect(() => {
    const el = textRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_PX)}px`
  }, [draft])

  useEffect(() => {
    if (focusKey && enabled) textRef.current?.focus()
  }, [focusKey, enabled])

  return (
    <div className="pt-1">
      {error && <p role="alert" className="mb-1.5 text-[12.5px] leading-snug text-danger">{error}</p>}
      {shot && (
        <div className="mb-1.5 inline-flex items-center gap-2 rounded-card border border-ink bg-cream py-1.5 pl-1.5 pr-1">
          <img src={shot} alt="" className="h-11 w-7 rounded-[4px] border border-ink object-cover" />
          <span className="text-[12px] text-ink-muted">Screenshot</span>
          <button type="button" onClick={onRemoveShot} disabled={sending} aria-label="Remove screenshot" className="p-1 text-ink-muted disabled:opacity-40">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}
      <div className="flex items-end gap-1 rounded-card border border-ink bg-cream p-1">
        {canAttach && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={!enabled || sending}
            aria-label="Add a screenshot"
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-ink-muted disabled:opacity-40"
          >
            <ImagePlus className="h-5 w-5" strokeWidth={1.75} />
          </button>
        )}
        <textarea
          ref={textRef}
          rows={1}
          value={draft}
          onChange={e => onDraft(e.target.value)}
          onKeyDown={e => {
            // Cmd/Ctrl+Enter sends on a keyboard; plain Enter is a new line.
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              if (canSend) onSend()
            }
          }}
          disabled={!enabled || sending}
          maxLength={FEEDBACK_MAX_LENGTH}
          placeholder={placeholder}
          aria-label="Message"
          className={`block min-w-0 flex-1 resize-none bg-transparent py-[7px] text-base leading-[22px] text-ink placeholder:text-ink-faint focus:outline-none disabled:opacity-60 ${canAttach ? '' : 'pl-2.5'}`}
        />
        <button
          type="button"
          onClick={onSend}
          disabled={!canSend}
          aria-label="Send"
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-accent text-cream disabled:bg-accent/35"
        >
          {sending
            ? <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={2.5} />
            : <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.5} />}
        </button>
      </div>
      {canAttach && (
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0]
            // So picking the same picture again still fires.
            e.target.value = ''
            if (file) onAttach(file)
          }}
        />
      )}
    </div>
  )
}

// ── The bubble ───────────────────────────────────────────────────────────

// The 40px chat bubble, with the amber dot while a team reply is unread.
// `floating` pins it 14px above the dock at the right edge of the app
// column (not the viewport's), under the dock and its sheets.
export function FeedbackBubbleButton({ unread = false, onClick, floating = false }: {
  unread?:   boolean
  onClick:   () => void
  floating?: boolean
}) {
  const button = (
    <button
      type="button"
      onClick={onClick}
      aria-label={unread ? 'Talk to Gigl: new reply' : 'Talk to Gigl'}
      className={`pointer-events-auto relative flex h-10 w-10 items-center justify-center rounded-full border border-ink bg-cream text-ink-muted shadow-riso ${
        unread ? '' : 'opacity-[.85]'
      }`}
    >
      <MessageCircle className="h-[18px] w-[18px]" strokeWidth={2} />
      {unread && (
        <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-[13px] w-[13px] rounded-full border-2 border-paper bg-accent" />
      )}
    </button>
  )
  if (!floating) return button
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--dock-h,64px)_+_14px)] z-30">
      <div className="mx-auto flex max-w-md justify-end pr-[14px]">{button}</div>
    </div>
  )
}

// ── The container ────────────────────────────────────────────────────────

type Mode =
  | { type: 'kind'; kind: FeedbackKind }
  | { type: 'reply'; threadId: string }

interface RatingSave { want: number; stored: number; busy: boolean }

// Every error lib/feedback.ts throws on purpose is a plain sentence ending in
// a full stop; anything else (a dropped connection's "Load failed") gets
// the fallback.
function plainError(error: unknown, fallback: string): string {
  const message = (error as Error)?.message
  return typeof message === 'string' && /\.$/.test(message.trim()) ? message.trim() : fallback
}

// The message being written and a send on its way. Kept on globalThis, not
// in FeedbackBubble's state: each tab renders its own BottomNav, so moving
// between Feed, Upcoming, Rankings and You unmounts the chat, and Next gives
// each route its own copy of this module. So a draft, its screenshot and its
// pick come back on the next tab, and a send started on one tab is waited
// for on the next, its failure shown there with the draft still in the box.
interface HeldChat {
  // Whose it is (null until a signed-in chat has mounted). Dropped when
  // someone else signs in on this phone.
  userId:  string | null
  mode:    Mode | null
  draft:   string
  file:    File | null
  // `file`'s object URL: revoked when the file is removed, replaced or sent,
  // not when a tab unmounts.
  preview: string | null
  // The send on its way, if any. Opening the chat waits for it before
  // reading the history, so the message is in it and nothing can be picked
  // that its landing would then undo.
  sending: Promise<void> | null
  // Why the last send failed: one plain line over the composer. (A star
  // rating's failure is only its opening's: FeedbackBubble's rateError.)
  error:   string | null
}

declare global {
  // eslint-disable-next-line no-var
  var __giglFeedbackChat: { state: HeldChat; listeners: Set<() => void> } | undefined
}

const EMPTY_CHAT: HeldChat = { userId: null, mode: null, draft: '', file: null, preview: null, sending: null, error: null }

function chatStore() {
  if (!globalThis.__giglFeedbackChat) globalThis.__giglFeedbackChat = { state: EMPTY_CHAT, listeners: new Set() }
  return globalThis.__giglFeedbackChat
}

const readChat = (): HeldChat => chatStore().state
const serverChat = (): HeldChat => EMPTY_CHAT

function writeChat(patch: Partial<HeldChat>) {
  const store = chatStore()
  store.state = { ...store.state, ...patch }
  store.listeners.forEach(listener => listener())
}

function subscribeChat(listener: () => void): () => void {
  const { listeners } = chatStore()
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// The bubble and the chat it opens, as mounted from BottomNav. Each opening
// starts the script afresh, and empty: closing clears what was on screen
// (threadsSince), so only a thread that has moved since is drawn. An
// unsent draft and its screenshot are kept until sent or removed, on this
// tab or the next (HeldChat), and come back with the pick they were written
// for. A send still on its way when the chat is opened again is waited for
// before the history is read.
//
// Signed in only: nothing at all while auth is loading or signed out, and
// signing out closes an open chat.
//
// `hidden` takes only the button away (BottomNav, while the Feed's Log tip
// is up) and keeps an open chat mounted, so a tip that comes up once the
// Feed has loaded doesn't close a chat opened before it.
export function FeedbackBubble({ hidden = false }: { hidden?: boolean }) {
  const { user, loading: authLoading } = useAuth()
  const userId = user?.id ?? null
  const unread = useFeedbackUnread(userId)
  const profile = useMyProfile()
  const pathname = usePathname()
  const held = useSyncExternalStore(subscribeChat, readChat, serverChat)
  const { mode, draft, preview, error } = held
  const sending = !!held.sending

  const firstName = profile?.display_name?.trim().split(/\s+/)[0] || null
  const firstNameRef = useRef(firstName)
  firstNameRef.current = firstName

  const [open, setOpen]               = useState(false)
  const [threads, setThreads]         = useState<FeedbackThread[]>([])
  const [shotUrls, setShotUrls]       = useState<Record<string, string | null>>({})
  const [loading, setLoading]         = useState(false)
  // What has happened since the chat was opened, after the history.
  const [session, setSession]         = useState<ChatLine[]>([])
  const [choices, setChoices]         = useState<ChatChoice[] | null>(null)
  const [notSetUp, setNotSetUp]       = useState(false)
  const [focusKey, setFocusKey]       = useState(0)
  // A failed star rating's line. Not held with the draft: the next opening
  // has no stars to try again.
  const [rateError, setRateError]     = useState<string | null>(null)

  // Bumped on each opening, close and unmount, so an answer from an earlier
  // opening, or one no longer on screen, is dropped.
  const sessionId = useRef(0)
  const keySeq = useRef(0)
  // Object URLs of screenshots sent this session, drawn in its lines.
  const lineUrls = useRef<string[]>([])
  const mounted = useRef(false)
  // The newest message this opening has had on screen, for closeChat().
  const shownThrough = useRef<string | null>(null)
  // Each thread's stars: the last tapped and the last stored (saveRating).
  const ratings = useRef(new Map<string, RatingSave>())

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      // A history still loading never reaches the screen, so it mustn't
      // clear the dot (or greet into the held draft, after a sign-out).
      sessionId.current++
      // This opening's thumbnails. The draft's screenshot is held for the
      // next tab.
      lineUrls.current.forEach(url => URL.revokeObjectURL(url))
      lineUrls.current = []
    }
  }, [])

  // Signing out (or in as someone else) closes the chat and drops whatever
  // was on its way to it.
  useEffect(() => {
    sessionId.current++
    setOpen(false)
    setLoading(false)
  }, [userId])

  // A draft held for someone else, signed out on this phone since, isn't
  // the next person's.
  useEffect(() => {
    if (authLoading) return
    const current = readChat()
    if (current.userId === userId) return
    if (current.preview) URL.revokeObjectURL(current.preview)
    writeChat({ ...EMPTY_CHAT, userId })
  }, [authLoading, userId])

  const nextKey = () => `s${++keySeq.current}`
  const now = () => new Date().toISOString()
  const bot = (text: string): ChatLine => ({ key: nextKey(), at: now(), from: 'bot', text })
  const mine = (text: string, shot: string | null = null): ChatLine => ({ key: nextKey(), at: now(), from: 'me', text, shot })

  // The greeting and the pills. A draft kept from before the chat was closed
  // goes back to what it was being written for instead: the pick and its
  // prompt again, or the reply. "Reply to …" isn't offered beside a kept
  // pick, since a reply can't carry its screenshot and its text would go out
  // on the wrong thread; an opening with the box empty offers it again.
  //
  // `list` is everything they've sent, `visible` what this opening draws of
  // it (threadsSince): "Reply to …" is only offered for a reply on screen.
  function greet(list: FeedbackThread[], visible: FeedbackThread[] = list) {
    const hello = bot(list.length ? FEEDBACK_COPY.welcomeBack : feedbackGreeting(firstNameRef.current))
    const kept = readChat().mode
    if (kept?.type === 'kind') {
      setSession(lines => [...lines, hello, mine(KIND_LABELS[kept.kind]), bot(KIND_PROMPTS[kept.kind])])
      setChoices(null)
      return
    }
    setSession(lines => [...lines, hello])
    if (kept?.type === 'reply' && list.some(thread => thread.id === kept.threadId)) {
      setChoices(null)
      return
    }
    writeChat({ mode: null })
    const reply = replyChoice(visible)
    setChoices(reply ? [reply, ...KIND_CHOICES] : KIND_CHOICES)
  }

  function openChat() {
    if (!userId) return
    const id = ++sessionId.current
    lineUrls.current.forEach(url => URL.revokeObjectURL(url))
    lineUrls.current = []
    shownThrough.current = null
    setSession([])
    setChoices(null)
    setRateError(null)
    const current = readChat()
    // Kept for a draft or screenshot still waiting (greet() puts its pick
    // back), with the line saying why its send failed if it did, and for a
    // send still on its way, from this tab or the last.
    const keep = !!current.sending || !!current.draft.trim() || !!current.file
    writeChat(keep ? { error: current.sending ? null : current.error } : { mode: null, error: null })
    setNotSetUp(false)
    setThreads([])
    setShotUrls({})
    setOpen(true)

    const sent = current.sending ?? Promise.resolve()
    setLoading(true)
    const client = createClient()
    sent
      .then(() => loadMyFeedback(client, userId))
      .then(list => {
        if (sessionId.current !== id) return
        if (list === null) {
          setNotSetUp(true)
          setSession([bot(FEEDBACK_COPY.notSetUp)])
          return
        }
        // Only what has moved since the chat was last closed.
        const visible = threadsSince(list, readCleared(userId))
        setThreads(visible)
        for (const thread of list) shownThrough.current = laterOf(shownThrough.current, threadActivity(thread))
        // The dot goes only once the replies are on screen: a history that
        // fails to load leaves it on for them.
        markFeedbackSeen(userId, newestTeamReplyAt(list))
        greet(list, visible)

        const paths = visible.map(thread => thread.shotPath).filter((path): path is string => !!path)
        if (paths.length) {
          Promise.all(paths.map(async path => [path, await feedbackShotUrl(client, path).catch(() => null)] as const))
            .then(pairs => {
              if (sessionId.current === id) setShotUrls(urls => ({ ...urls, ...Object.fromEntries(pairs) }))
            })
        }
      })
      .catch(err => {
        if (sessionId.current !== id) return
        setSession([bot(plainError(err, "Couldn't load your messages."))])
        greet([])
      })
      .finally(() => {
        if (sessionId.current === id) setLoading(false)
      })
  }

  // Ends the opening: a history still loading is dropped, so the dot stays
  // for replies that never reached the screen. Whatever did reach it is
  // cleared: the next opening starts after the newest line shown here. (A
  // draft not yet sent is kept, as before.)
  const closeChat = useCallback(() => {
    sessionId.current++
    setLoading(false)
    setOpen(false)
    if (userId && shownThrough.current) {
      writeCleared(userId, laterOf(readCleared(userId), shownThrough.current) as string)
    }
  }, [userId])

  function choose(id: string) {
    writeChat({ error: null })
    setRateError(null)
    if (id.startsWith('reply:')) {
      // A reply can't carry a screenshot. (Not offered while a new thread's
      // draft is kept, so this drops nothing written.)
      removeShot()
      writeChat({ mode: { type: 'reply', threadId: id.slice('reply:'.length) } })
      setChoices(null)
      setFocusKey(k => k + 1)
      return
    }
    const kind = id as FeedbackKind
    if (!(kind in KIND_LABELS)) return
    setSession(lines => [...lines, mine(KIND_LABELS[kind]), bot(KIND_PROMPTS[kind])])
    writeChat({ mode: { type: 'kind', kind } })
    setChoices(null)
    setFocusKey(k => k + 1)
  }

  function attach(next: File) {
    const current = readChat().preview
    if (current) URL.revokeObjectURL(current)
    writeChat({ file: next, preview: URL.createObjectURL(next), error: null })
    setRateError(null)
  }

  function removeShot() {
    const current = readChat().preview
    if (current) URL.revokeObjectURL(current)
    writeChat({ file: null, preview: null })
  }

  async function send() {
    const start = readChat()
    const { mode: sendMode, draft: body, file: shotFile, preview: shotPreview } = start
    if (!userId || !sendMode || start.sending || !body.trim()) return
    const uid = userId
    const id = sessionId.current
    const client = createClient()
    let landed = () => {}
    const flight = new Promise<void>(resolve => { landed = resolve })
    writeChat({ sending: flight, error: null })
    setRateError(null)
    // Still this send's draft: not dropped meanwhile by someone else signing
    // in on this phone.
    const ours = () => readChat().sending === flight
    // The opening it was sent from is still on screen: the confirmation and
    // the stars go there. Otherwise the next opening's history has it.
    const shown = () => mounted.current && sessionId.current === id
    try {
      if (sendMode.type === 'kind') {
        const thread = await sendFeedback(client, uid, { kind: sendMode.kind, body, file: shotFile, page: pathname })
        // The preview becomes the sent message's thumbnail.
        const shot = shotFile ? shotPreview : null
        if (ours()) writeChat({ mode: null, draft: '', file: null, preview: null })
        if (shown()) {
          shownThrough.current = laterOf(shownThrough.current, thread.createdAt)
          if (shot) lineUrls.current.push(shot)
          setSession(lines => [
            ...lines,
            mine(thread.body, shot),
            bot(FEEDBACK_COPY.sent),
            { key: nextKey(), at: now(), from: 'rate', threadId: thread.id, value: 0, saved: false },
            bot(FEEDBACK_COPY.somethingElse),
          ])
          setChoices(KIND_CHOICES)
        } else if (shot) {
          URL.revokeObjectURL(shot)
        }
      } else {
        const message = await sendFollowUp(client, sendMode.threadId, body)
        if (ours()) writeChat({ mode: null, draft: '' })
        if (shown()) {
          shownThrough.current = laterOf(shownThrough.current, message.createdAt)
          setSession(lines => [...lines, mine(message.body), bot(FEEDBACK_COPY.sent), bot(FEEDBACK_COPY.somethingElse)])
          setChoices(KIND_CHOICES)
        }
      }
    } catch (err) {
      if (isFeedbackNotSetUp(err)) {
        if (ours()) writeChat({ mode: null })
        setNotSetUp(true)
        setChoices(null)
        if (shown()) setSession(lines => [...lines, bot(FEEDBACK_COPY.notSetUp)])
      } else if (ours()) {
        // The draft stays put to try again, on whichever tab has the chat.
        writeChat({ error: plainError(err, "Couldn't send that. Try again.") })
      }
    } finally {
      if (ours()) writeChat({ sending: null })
      landed()
    }
  }

  function updateRating(threadId: string, patch: { value?: number; saved?: boolean }) {
    setSession(lines => lines.map(line => (line.from === 'rate' && line.threadId === threadId ? { ...line, ...patch } : line)))
  }

  function rate(threadId: string, stars: number) {
    const entry = ratings.current.get(threadId) ?? { want: 0, stored: 0, busy: false }
    ratings.current.set(threadId, entry)
    entry.want = stars
    updateRating(threadId, { value: stars })
    writeChat({ error: null })
    setRateError(null)
    if (!entry.busy) void saveRating(threadId, entry)
  }

  // One save per thread at a time: stars tapped while one is on its way go
  // out after it, so the last tap is the one stored and the row never jumps
  // back to an earlier one. Only the end of the run touches the row:
  // "Thanks!", or back to what is stored with a line saying it failed.
  async function saveRating(threadId: string, entry: RatingSave) {
    const id = sessionId.current
    const client = createClient()
    entry.busy = true
    try {
      while (entry.want !== entry.stored) {
        const stars = entry.want
        try {
          await rateFeedback(client, threadId, stars)
          entry.stored = stars
        } catch (err) {
          entry.want = entry.stored
          if (sessionId.current === id) {
            updateRating(threadId, { value: entry.stored, saved: entry.stored > 0 })
            setRateError(plainError(err, "Couldn't save that. Try again."))
          }
          return
        }
      }
      if (sessionId.current === id) updateRating(threadId, { saved: true })
    } finally {
      entry.busy = false
    }
  }

  const lines = useMemo(() => [...historyLines(threads, shotUrls), ...session], [threads, shotUrls, session])

  const composer: FeedbackComposer | null = notSetUp ? null : {
    // A kept draft's pick is back, but the history and greeting come first.
    enabled:      !!mode && !loading,
    // Nothing to point at while the pills are still on their way.
    placeholder:  !mode
      ? (choices ? FEEDBACK_COPY.idle : '')
      : mode.type === 'reply' ? FEEDBACK_COPY.reply : KIND_PLACEHOLDERS[mode.kind],
    draft,
    onDraft:      text => writeChat({ draft: text }),
    canAttach:    mode?.type !== 'reply',
    shot:         mode?.type === 'reply' ? null : preview,
    onAttach:     attach,
    onRemoveShot: removeShot,
    sending,
    // A failed send matters more: its draft is still in the box.
    error:        error ?? rateError,
    onSend:       () => { void send() },
    focusKey,
  }

  if (authLoading || !userId) return null

  return (
    <>
      {!hidden && <FeedbackBubbleButton unread={unread} onClick={openChat} floating />}

      {open && (
        <Sheet title={FEEDBACK_COPY.title} blurb={FEEDBACK_COPY.blurb} onClose={closeChat}>
          <FeedbackChatView
            lines={lines}
            loading={loading}
            choices={choices}
            onChoose={choose}
            onRate={rate}
            composer={composer}
          />
        </Sheet>
      )}
    </>
  )
}

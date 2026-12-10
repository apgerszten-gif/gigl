'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { RefreshCw } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { FEEDBACK_MAX_LENGTH, type FeedbackStatus } from '@/lib/feedback'
import {
  KIND_LABEL, deviceOf, pageName, type AdminFeedbackCounts, type AdminFeedbackThread,
} from '@/lib/feedbackAdmin'
import {
  BackHeader, Card, Chip, EmptyState, ErrorNote, LoadingLabel, PersonPhoto, Segmented, Stars,
  btnPrimary, btnSecondary, inputBox,
} from '@/components/ui'

// The team's inbox for "Talk to Gigl" (components/FeedbackChat.tsx): every
// bug, idea and bit of love people sent from the chat bubble, with a reply
// box. A reply lands in that person's chat and puts a dot on their bubble.
// New is waiting on us, Replied is waiting on them, Done is put away.

// The API signs screenshot links for an hour, so a list older than this is
// reloaded while the page is on screen, and when it comes back to the front.
const STALE_MS = 50 * 60_000

type Status = 'loading' | 'ready' | 'signed-out' | 'not-admin' | 'error'
type Call = (path: string, init?: RequestInit) => Promise<Response>

function ago(iso: string, now: number): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000))
  if (m < 1) return 'Just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'Yesterday' : `${d}d ago`
}

function ThreadCard({ thread, call, now, onChanged }: {
  thread: AdminFeedbackThread; call: Call; now: number; onChanged: () => Promise<void>
}) {
  const [replying, setReplying] = useState(false)
  const [draft, setDraft]       = useState('')
  const [busy, setBusy]         = useState<'reply' | 'status' | null>(null)
  const [error, setError]       = useState<string | null>(null)

  const person = thread.person
  const name = person?.displayName || person?.username || '?'
  const context = [pageName(thread.page), deviceOf(thread.userAgent)].filter(Boolean).join(' · ')

  async function sendReply() {
    const body = draft.trim()
    if (!body || busy) return
    setBusy('reply')
    setError(null)
    try {
      const res = await call('/api/admin/feedback', { method: 'POST', body: JSON.stringify({ id: thread.id, body }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      setDraft('')
      setReplying(false)
      await onChanged()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't send the reply. Try again.")
    } finally {
      setBusy(null)
    }
  }

  async function setStatus(status: 'done' | 'new') {
    if (busy) return
    setBusy('status')
    setError(null)
    try {
      const res = await call('/api/admin/feedback', {
        method: 'PATCH',
        // As this card shows it: a message that came in since makes it 409.
        body: JSON.stringify({ id: thread.id, status, updatedAt: thread.updatedAt }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409) {
        // Show what came in (the thread may move to New) before it's closed.
        setError(data.error || 'Something new came in. Have a look first.')
        await onChanged()
        return
      }
      if (!res.ok) throw new Error(data.error)
      await onChanged()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't save that. Try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="px-3.5 py-3 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <PersonPhoto name={name} src={person?.avatarUrl} className="w-7 h-7 text-[12px] border border-ink" />
        {person?.username
          ? <Link href={`/u/${person.username}`} className="min-w-0 truncate text-[13px] font-semibold">@{person.username}</Link>
          : <span className="text-[13px] text-ink-muted">Account gone</span>}
        <span className="flex-1 whitespace-nowrap text-[11px] text-ink-muted">{ago(thread.createdAt, now)}</span>
        <Chip compact active>{KIND_LABEL[thread.kind]}</Chip>
        {thread.status === 'new' && <span role="img" aria-label="Waiting on a reply" className="w-2 h-2 flex-shrink-0 rounded-full bg-accent" />}
      </div>

      <p className="text-[13.5px] leading-snug whitespace-pre-wrap break-words">{thread.body}</p>

      {(context || thread.rating) && (
        <div className="flex items-center gap-2 text-[11px] text-ink-faint">
          {context && <span>From {context}</span>}
          {thread.rating ? <Stars score={thread.rating} size={11} /> : null}
        </div>
      )}

      {thread.shotUrl && (
        <a href={thread.shotUrl} target="_blank" rel="noreferrer" className="block w-fit" aria-label="Open the screenshot">
          <img
            src={thread.shotUrl}
            alt="Screenshot"
            loading="lazy"
            className="w-16 max-h-32 rounded-[8px] border border-ink object-cover object-top"
          />
        </a>
      )}

      {thread.messages.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {thread.messages.map(m => m.fromTeam ? (
            <p
              key={m.id}
              className="self-end max-w-[85%] rounded-[12px] rounded-br-[4px] border border-accent/40 bg-accent/15 px-3 py-2 text-[13px] leading-snug whitespace-pre-wrap break-words"
            >
              {m.body}
              {m.authorName && <span className="text-ink-muted"> &mdash; {m.authorName}</span>}
            </p>
          ) : (
            <p
              key={m.id}
              className="self-start max-w-[85%] rounded-[12px] rounded-bl-[4px] border border-ink bg-paper px-3 py-2 text-[13px] leading-snug whitespace-pre-wrap break-words"
            >
              {m.body}
            </p>
          ))}
        </div>
      )}

      {replying && (
        <textarea
          value={draft}
          onChange={e => setDraft(e.target.value)}
          rows={3}
          maxLength={FEEDBACK_MAX_LENGTH}
          autoFocus
          placeholder={person?.username ? `Reply to @${person.username}` : 'Your reply'}
          className={`${inputBox} w-full resize-none px-3 py-2 text-base leading-snug text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent/40`}
        />
      )}

      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="flex gap-2">
        {replying ? (
          <>
            <button
              type="button"
              onClick={sendReply}
              disabled={!draft.trim() || busy !== null}
              className={`${btnPrimary} flex-1 min-h-9 px-3 text-[12px]`}
            >
              {busy === 'reply' ? 'Sending…' : 'Send reply'}
            </button>
            <button
              type="button"
              onClick={() => { setReplying(false); setError(null) }}
              disabled={busy !== null}
              className={`${btnSecondary} flex-1 min-h-9 px-3 text-[12px]`}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => { setReplying(true); setError(null) }}
              disabled={busy !== null}
              className={`${btnPrimary} flex-1 min-h-9 px-3 text-[12px]`}
            >
              Reply
            </button>
            <button
              type="button"
              onClick={() => setStatus(thread.status === 'done' ? 'new' : 'done')}
              disabled={busy !== null}
              className={`${btnSecondary} flex-1 min-h-9 px-3 text-[12px]`}
            >
              {busy === 'status' ? 'Saving…' : thread.status === 'done' ? 'Reopen' : 'Mark done'}
            </button>
          </>
        )}
      </div>
    </Card>
  )
}

export default function AdminFeedbackPage() {
  const supabase = createClient()
  const [status, setStatus]         = useState<Status>('loading')
  const [tab, setTab]               = useState<FeedbackStatus>('new')
  // undefined while loading, null while the feedback SQL hasn't run.
  const [threads, setThreads]       = useState<AdminFeedbackThread[] | null | undefined>(undefined)
  const [counts, setCounts]         = useState<AdminFeedbackCounts | null>(null)
  const [error, setError]           = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [now, setNow]               = useState(() => Date.now())
  // Only the latest load's answer counts, so a slow one for the tab just
  // left can't overwrite the one now showing.
  const latest = useRef(0)
  // When the list showing was loaded (0 until one has).
  const loadedAt = useRef(0)

  const call = useCallback<Call>(async (path, init) => {
    const { data: { session } } = await supabase.auth.getSession()
    return fetch(path, {
      ...init,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
    })
  }, [supabase])

  const load = useCallback(async () => {
    const mine = ++latest.current
    setRefreshing(true)
    try {
      const res = await call(`/api/admin/feedback?status=${tab}`)
      if (mine !== latest.current) return
      if (res.status === 401) { setStatus('signed-out'); return }
      if (res.status === 403) { setStatus('not-admin'); return }
      const data = await res.json()
      if (mine !== latest.current) return
      if (!res.ok) throw new Error(data.error)
      setThreads(data.feedback)
      setCounts(data.counts)
      setError(null)
      setNow(Date.now())
      loadedAt.current = Date.now()
      setStatus('ready')
    } catch (err) {
      if (mine !== latest.current) return
      setError(err instanceof Error && err.message ? err.message : "Couldn't reach the server.")
      setStatus(s => (s === 'ready' ? s : 'error'))
    } finally {
      if (mine === latest.current) setRefreshing(false)
    }
  }, [call, tab])

  useEffect(() => { load() }, [load])

  // What a card calls once its reply or Mark done has gone through: the
  // latest load, so an answer that lands after a tab switch reloads the tab
  // now showing, not the one the button was on.
  const loadRef = useRef(load)
  loadRef.current = load
  const reload = useCallback(() => loadRef.current(), [])

  // Before the screenshot links run out: checked each minute while the page
  // is on screen and straight away when it comes back to the front (a phone
  // pulled out of a pocket). A card keeps its unsent reply through it.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible' || !loadedAt.current) return
      if (Date.now() - loadedAt.current > STALE_MS) loadRef.current()
    }
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  function switchTab(next: FeedbackStatus) {
    if (next === tab) return
    setThreads(undefined)
    setError(null)
    setTab(next)
  }

  const label = (value: FeedbackStatus, text: string) => {
    const n = counts?.[value] ?? 0
    return { value, label: n > 0 ? `${text} ${n}` : text }
  }

  return (
    <div className="min-h-screen bg-paper text-ink pb-16">
      <BackHeader
        title="Feedback"
        href="/admin"
        right={status === 'ready' && (
          <button type="button" onClick={load} disabled={refreshing} aria-label="Refresh" className="p-1 text-ink-muted">
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={2} />
          </button>
        )}
      />
      <main className="px-4 pt-3 max-w-md mx-auto space-y-3">
        {status === 'loading' && <LoadingLabel />}
        {status === 'signed-out' && (
          <EmptyState>
            Sign in with an admin account to see this page.
            <div className="mt-4">
              <Link href="/auth" className={`${btnPrimary} px-4 py-2.5 text-[11px]`}>Sign in</Link>
            </div>
          </EmptyState>
        )}
        {status === 'not-admin' && <EmptyState>This page is only for Gigl&apos;s admin accounts.</EmptyState>}
        {status === 'error' && <ErrorNote>{error}</ErrorNote>}

        {status === 'ready' && threads === null && (
          <EmptyState>
            Feedback needs its tables. Run the feedback SQL at the end of supabase-schema.sql in Supabase, then refresh.
          </EmptyState>
        )}

        {status === 'ready' && threads !== null && (
          <>
            {error && <ErrorNote>{error}</ErrorNote>}
            <Segmented<FeedbackStatus>
              options={[label('new', 'New'), label('replied', 'Replied'), label('done', 'Done')]}
              value={tab}
              onChange={switchTab}
            />
            {threads === undefined ? (
              !error && <LoadingLabel />
            ) : threads.length === 0 ? (
              <EmptyState>
                {tab === 'new' ? 'Nothing waiting on a reply.' : tab === 'replied' ? 'No open replies.' : 'Nothing marked done yet.'}
              </EmptyState>
            ) : (
              threads.map(thread => <ThreadCard key={thread.id} thread={thread} call={call} now={now} onChanged={reload} />)
            )}
          </>
        )}
      </main>
    </div>
  )
}

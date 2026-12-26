'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Check, MoreHorizontal } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { openMessages } from '@/lib/share'
import type { DueText, ReviewTexts, SentText } from '@/lib/reviewTexts'
import { Sheet } from '@/components/Sheet'
import {
  BackHeader, Card, EmptyState, ErrorNote, Label, LoadingLabel, PersonPhoto, btnDanger, btnPrimary, btnSecondary,
} from '@/components/ui'

// The morning-after review texts, sent by hand: who to text today, each with a
// Text button that opens this phone's Messages with their number and the
// message filled in (lib/reviewTexts.ts writes it). The page can't see whether
// it was then sent, so the tap is what marks them texted, and Undo puts them
// back.

const REFRESH_MS = 60_000
// Older than this, the list is hidden until it reloads: its messages say "last
// night", and people on it may have rated the show or said STOP since.
const STALE_MS = 10 * 60_000
// A second tap this soon is a double tap, and by then the next person's button
// has moved up under the finger.
const DOUBLE_TAP_MS = 1000
// Who has been texted but isn't saved as texted yet, kept on the phone in case
// iOS throws the page away while Messages is open. Ids only, no numbers.
const UNSAVED_KEY = 'gigl_texts_unsaved'
const SAVE_TIMEOUT_MS = 15_000
const SAVE_TRIES = 3

type Status = 'loading' | 'ready' | 'signed-out' | 'not-admin' | 'error'
type Change = { action: 'texted' | 'undo' | 'skip'; showIds: string[] } | { action: 'stop'; userId: string }

// Someone just texted, shown under Texted before the server has it, so a list
// reloaded on the way back from Messages can't offer them again.
interface Mark { text: DueText; showIds: string[]; failed: boolean }

type Unsaved = Record<string, string[]> // user id -> the saved shows their text covered

function readUnsaved(): Unsaved {
  try { return JSON.parse(localStorage.getItem(UNSAVED_KEY) ?? '{}') ?? {} } catch { return {} }
}
function writeUnsaved(change: (unsaved: Unsaved) => void) {
  const unsaved = readUnsaved()
  change(unsaved)
  try { localStorage.setItem(UNSAVED_KEY, JSON.stringify(unsaved)) } catch { /* the save itself still goes out */ }
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback)

function PersonCard({ person, sent, onMore, children }: {
  person: DueText | SentText; sent?: boolean; onMore: () => void; children: React.ReactNode
}) {
  return (
    <Card className="flex items-center gap-3 py-3 pl-3 pr-1.5">
      {sent ? (
        <div className="w-[42px] h-[42px] flex-shrink-0 rounded-full border border-ink flex items-center justify-center text-accent">
          <Check className="w-5 h-5" strokeWidth={2.4} />
        </div>
      ) : (
        <PersonPhoto name={person.name.replace('@', '')} src={person.avatarUrl} className="w-[42px] h-[42px] text-[17px] border border-ink" />
      )}
      <div className="flex-1 min-w-0">
        <p className="truncate text-[15px] font-semibold leading-snug">{person.name}</p>
        <p className="truncate text-[13px] leading-snug text-ink-muted">
          {person.more > 0 ? `${person.artist} +${person.more} more` : `${person.artist}, ${person.venue}`}
        </p>
      </div>
      {children}
      <button type="button" onClick={onMore} aria-label={`More for ${person.name}`} className="-ml-2 w-9 h-11 flex-shrink-0 flex items-center justify-center text-ink-faint">
        <MoreHorizontal className="w-5 h-5" strokeWidth={2} />
      </button>
    </Card>
  )
}

export default function AdminTextsPage() {
  const supabase = createClient()
  const [status, setStatus] = useState<Status>('loading')
  const [list, setList]     = useState<ReviewTexts>({ due: [], texted: [] })
  const [marks, setMarks]   = useState<Record<string, Mark>>({}) // by user id
  const [menu, setMenu]     = useState<{ person: DueText | SentText; sent: boolean } | null>(null)
  const [busy, setBusy]     = useState(false)
  const [error, setError]   = useState<string | null>(null)
  // Only the newest load counts, and a save makes any load already on its way
  // out of date.
  const latest = useRef(0)
  // Kept to hand because Text has to send its save in the tap itself, before
  // Messages takes over and the page is put to sleep.
  const token = useRef('')
  const loadedAt = useRef(0)
  const lastTap = useRef(0)

  const freshToken = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession()
    token.current = session?.access_token ?? ''
    return token.current
  }, [supabase])

  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const res = await fetch('/api/admin/review-texts', { cache: 'no-store', headers: { Authorization: `Bearer ${await freshToken()}` } })
      const data = await res.json().catch(() => ({}))
      if (mine !== latest.current) return
      if (res.status === 401) { setStatus('signed-out'); return }
      if (res.status === 403) { setStatus('not-admin'); return }
      if (!res.ok) throw new Error(data.error)
      loadedAt.current = Date.now()
      setList(data)
      setError(null)
      setStatus('ready')
    } catch (err) {
      if (mine !== latest.current) return
      setError(messageOf(err, "Couldn't reach the server."))
      setStatus(s => (s === 'ready' && Date.now() - loadedAt.current < STALE_MS ? s : 'error'))
    }
  }, [freshToken])

  // Every minute while the page is on screen, and straight away on the way
  // back from Messages.
  useEffect(() => {
    load()
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - loadedAt.current > STALE_MS) setStatus(s => (s === 'ready' ? 'loading' : s))
      load()
    }
    const timer = setInterval(onVisible, REFRESH_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  // Every change is safe to repeat. The first try goes out before anything is
  // awaited, and `keepalive` lets it finish with the page in the background.
  async function save(change: Change) {
    for (let attempt = 1; ; attempt++) {
      const bearer = attempt === 1 && token.current ? token.current : await freshToken()
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), SAVE_TIMEOUT_MS)
      let answer: { status: number; error?: string } = { status: 0 }
      try {
        const res = await fetch('/api/admin/review-texts', {
          method: 'POST',
          keepalive: true,
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
          body: JSON.stringify(change),
        })
        if (res.ok) { latest.current++; return }
        answer = { status: res.status, error: (await res.json().catch(() => ({}))).error }
      } catch { /* no answer; tried again below */ } finally {
        clearTimeout(timer)
      }
      const worthRepeating = answer.status === 0 || answer.status === 401 || answer.status >= 500
      if (!worthRepeating || attempt === SAVE_TRIES) throw new Error(answer.error || "Couldn't save that. Try again.")
      await wait(attempt * 1000)
    }
  }

  async function markTexted(text: DueText, showIds = text.showIds) {
    writeUnsaved(u => { u[text.userId] = showIds })
    setMarks(m => ({ ...m, [text.userId]: { text, showIds, failed: false } }))
    try {
      await save({ action: 'texted', showIds })
      writeUnsaved(u => { delete u[text.userId] })
      setList(l => ({
        due:    l.due.filter(d => d.userId !== text.userId),
        texted: [{ ...text, canUndo: true }, ...l.texted.filter(t => t.userId !== text.userId)],
      }))
      setMarks(({ [text.userId]: _done, ...rest }) => rest)
      load()
    } catch {
      setMarks(m => ({ ...m, [text.userId]: { text, showIds, failed: true } }))
    }
  }

  // Someone the list still offers but this phone remembers texting: the page
  // was reloaded before that was saved, so save it now.
  useEffect(() => {
    const unsaved = readUnsaved()
    for (const text of list.due) {
      if (unsaved[text.userId] && !marks[text.userId]) markTexted(text, unsaved[text.userId])
    }
    // Only a new list can bring one back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list])

  function textThem(text: DueText) {
    if (Date.now() - lastTap.current < DOUBLE_TAP_MS) return
    lastTap.current = Date.now()
    markTexted(text)
    openMessages(text.message, text.phone)
  }

  async function change(next: Change) {
    if (busy) return
    setBusy(true)
    try {
      await save(next)
      if (next.action === 'stop') {
        // Nothing left to save for them, texted or not.
        writeUnsaved(u => { delete u[next.userId] })
        setMarks(({ [next.userId]: _gone, ...rest }) => rest)
      }
      setMenu(null)
      await load()
    } catch (err) {
      setMenu(null)
      setError(messageOf(err, "Couldn't save that. Try again."))
    } finally {
      setBusy(false)
    }
  }

  function stop(person: DueText | SentText) {
    if (!window.confirm(`Never text ${person.name} about a show again?`)) return
    change({ action: 'stop', userId: person.userId })
  }

  const closeMenu = useCallback(() => setMenu(null), [])

  const due = list.due.filter(d => !marks[d.userId])
  const marked = Object.values(marks).reverse()
  const unsaved = marked.filter(m => m.failed)
  const texted = list.texted.filter(t => !marks[t.userId])
  const nights = Array.from(new Set(due.map(d => d.night)))
  const anyTexted = marked.length + texted.length > 0

  return (
    <div className="min-h-screen bg-paper text-ink pb-16">
      <BackHeader title="Texts to send" href="/admin" />
      <main className="px-4 pt-4 max-w-md mx-auto space-y-5">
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

        {status === 'ready' && (
          <>
            <h1 className="px-0.5 font-display text-[32px] font-bold leading-none tracking-tight">
              {due.length > 0 ? `${due.length} ${due.length === 1 ? 'person' : 'people'} to text` : anyTexted ? 'All done' : 'Nobody to text'}
            </h1>
            {error && <ErrorNote>{error}</ErrorNote>}
            {unsaved.length > 0 && (
              <ErrorNote>
                Couldn&apos;t save that you texted {unsaved.map(m => m.text.name).join(', ')}. Tap Save again, or they&apos;ll be back on the list.
              </ErrorNote>
            )}

            {nights.map(night => {
              const people = due.filter(d => d.night === night)
              return (
                <section key={night} className="space-y-2">
                  <Label className="px-0.5">{people[0].label}</Label>
                  {people.map(text => (
                    <PersonCard key={text.userId} person={text} onMore={() => setMenu({ person: text, sent: false })}>
                      <button type="button" onClick={() => textThem(text)} className={`${btnPrimary} min-h-11 px-5 text-[15px]`}>Text</button>
                    </PersonCard>
                  ))}
                </section>
              )
            })}

            {anyTexted && (
              <section className="space-y-2">
                <Label className="px-0.5">Texted</Label>
                {marked.map(({ text, showIds, failed }) => (
                  <PersonCard key={text.userId} person={text} sent onMore={() => setMenu({ person: text, sent: true })}>
                    {failed && (
                      <button type="button" onClick={() => markTexted(text, showIds)} className="min-h-11 px-2 text-[14px] font-semibold text-danger">
                        Save again
                      </button>
                    )}
                  </PersonCard>
                ))}
                {texted.map(text => (
                  <PersonCard key={text.userId} person={text} sent onMore={() => setMenu({ person: text, sent: true })}>
                    {text.canUndo && (
                      <button
                        type="button"
                        onClick={() => change({ action: 'undo', showIds: text.showIds })}
                        disabled={busy}
                        className="min-h-11 px-2 text-[14px] font-semibold text-accent disabled:opacity-50"
                      >
                        Undo
                      </button>
                    )}
                  </PersonCard>
                ))}
              </section>
            )}
          </>
        )}
      </main>

      {menu && (
        // Sheet adds its own full stop, so "Priya N." gives up hers.
        <Sheet title={menu.person.name.replace(/\.+$/, '')} onClose={closeMenu}>
          <div className="flex flex-col gap-2.5">
            {!menu.sent && (
              <button
                type="button"
                onClick={() => change({ action: 'skip', showIds: menu.person.showIds.slice(0, 1) })}
                disabled={busy}
                className={`${btnSecondary} w-full min-h-12 text-[14px]`}
              >
                Skip this show
              </button>
            )}
            <button type="button" onClick={() => stop(menu.person)} disabled={busy} className={`${btnDanger} w-full min-h-12 text-[14px]`}>
              Don&apos;t text again
            </button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

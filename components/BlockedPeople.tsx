'use client'

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useAuth } from '@/components/AuthProvider'
import { LoadFailed } from '@/components/LoadFailed'
import { Sheet } from '@/components/Sheet'
import { Card, EmptyState, ErrorNote, LoadingLabel, PersonPhoto, btnSecondary } from '@/components/ui'
import { createClient } from '@/lib/supabase/client'

interface BlockedPerson { id: string; username: string; display_name: string | null; avatar_url: string | null }

// "Blocked people" on /settings: everyone you've blocked, each with
// Unblock. Once someone is blocked their posts are gone from most of Gigl, so
// the ••• menu that blocked them is hard to find again.
export function BlockedPeople({ className, children = 'Blocked people' }: { className: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>{children}</button>
      {open && createPortal(<BlockedPeopleSheet onClose={close} />, document.body)}
    </>
  )
}

function BlockedPeopleSheet({ onClose }: { onClose: () => void }) {
  const supabase = createClient()
  const { user } = useAuth()
  const [people, setPeople]   = useState<BlockedPerson[] | null>(null)
  const [failed, setFailed]   = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busyId, setBusyId]   = useState<string | null>(null)
  const [error, setError]     = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    let cancelled = false
    setFailed(false)
    async function load(userId: string) {
      const { data: rows, error: blocksError } = await supabase
        .from('blocks').select('blocked_id').eq('blocker_id', userId).order('created_at', { ascending: false })
      const ids = (rows ?? []).map(row => row.blocked_id as string)
      const { data: profiles, error: peopleError } = blocksError || ids.length === 0
        ? { data: [], error: null }
        : await supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', ids)
      if (cancelled) return
      if (blocksError || peopleError) {
        console.error('blocked people failed:', (blocksError ?? peopleError)?.message)
        setFailed(true)
        return
      }
      const byId = new Map((profiles ?? []).map(p => [p.id as string, p as BlockedPerson]))
      setPeople(ids.flatMap(id => byId.get(id) ?? []))
    }
    load(user.id)
    return () => { cancelled = true }
  }, [user?.id, attempt])

  async function unblock(person: BlockedPerson) {
    if (!user || busyId) return
    setBusyId(person.id)
    setError(null)
    const { error: deleteError } = await supabase.from('blocks').delete().eq('blocker_id', user.id).eq('blocked_id', person.id)
    setBusyId(null)
    if (deleteError) {
      console.error('unblocking failed:', deleteError.message)
      setError(`Couldn't unblock @${person.username}. Try again.`)
      return
    }
    setPeople(prev => prev && prev.filter(p => p.id !== person.id))
  }

  return (
    <Sheet title="Blocked people" onClose={onClose}>
      {failed ? (
        <LoadFailed what="who you've blocked" onRetry={() => setAttempt(n => n + 1)} />
      ) : people === null ? (
        <LoadingLabel />
      ) : people.length === 0 ? (
        <EmptyState>You haven&apos;t blocked anyone.</EmptyState>
      ) : (
        <div className="flex flex-col gap-2">
          {error && <ErrorNote>{error}</ErrorNote>}
          {people.map(person => (
            <Card key={person.id} flat className="flex items-center gap-3 px-3 py-2.5">
              <Link href={`/u/${person.username}`} className="flex items-center gap-3 flex-1 min-w-0">
                <PersonPhoto name={person.display_name || person.username} src={person.avatar_url} className="w-10 h-10 text-base border border-ink/15" />
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold truncate">{person.display_name || person.username}</p>
                  <p className="text-[11px] text-ink-muted truncate">@{person.username}</p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => unblock(person)}
                disabled={busyId !== null}
                aria-label={`Unblock @${person.username}`}
                className={`${btnSecondary} flex-shrink-0 px-3 py-1.5 text-[10px]`}
              >
                {busyId === person.id ? 'Unblocking…' : 'Unblock'}
              </button>
            </Card>
          ))}
        </div>
      )}
    </Sheet>
  )
}

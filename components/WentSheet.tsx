'use client'

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sheet } from '@/components/Sheet'
import { PersonRow, type Person } from '@/components/PeopleList'
import { LoadingLabel } from '@/components/ui'
import { createClient } from '@/lib/supabase/client'

// "and 3 others" on a card's "with" line, as a button: opens everyone who
// went to the show, the person who logged it first and then each person
// they tagged. Read fresh on open, like the likes list.
export function OthersButton({ loggedShowId, count }: { loggedShowId: string; count: number }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button
        type="button"
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(true) }}
        className="font-semibold text-ink underline decoration-ink/30 underline-offset-2"
      >
        {count} other{count === 1 ? '' : 's'}
      </button>
      {open && <WentSheet loggedShowId={loggedShowId} onClose={close} />}
    </>
  )
}

function WentSheet({ loggedShowId, onClose }: { loggedShowId: string; onClose: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null)

  useEffect(() => {
    let cancelled = false
    const supabase = createClient()
    ;(async () => {
      const [{ data: log }, { data: tags }] = await Promise.all([
        supabase.from('logged_shows').select('user_id').eq('id', loggedShowId).maybeSingle(),
        supabase.from('show_tags').select('tagged_user_id').eq('logged_show_id', loggedShowId).not('tagged_user_id', 'is', null),
      ])
      const ids = Array.from(new Set([
        ...(log?.user_id ? [log.user_id as string] : []),
        ...(tags ?? []).map(t => t.tagged_user_id as string),
      ]))
      const { data: profiles } = ids.length > 0
        ? await supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', ids)
        : { data: [] }
      if (cancelled) return
      const byId = new Map((profiles ?? []).map(p => [p.id as string, p]))
      setPeople(ids.flatMap(id => {
        const p = byId.get(id)
        if (!p?.username) return []
        return [{ id, username: p.username, display_name: p.display_name || p.username, avatar_url: p.avatar_url }]
      }))
    })()
    return () => { cancelled = true }
  }, [loggedShowId])

  return createPortal(
    <Sheet title="Who went" onClose={onClose}>
      {people === null ? (
        <LoadingLabel />
      ) : (
        <div className="flex flex-col gap-2">
          {people.map(p => <PersonRow key={p.id} person={p} />)}
        </div>
      )}
    </Sheet>,
    document.body,
  )
}

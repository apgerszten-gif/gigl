'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { LoadFailedLine } from '@/components/LoadFailed'
import { Sheet } from '@/components/Sheet'
import { PersonRow, type Person } from '@/components/PeopleList'
import { EmptyState, LoadingLabel } from '@/components/ui'
import { createClient } from '@/lib/supabase/client'

// Who liked a log, or one comment on it: opened by tapping the number beside
// a heart. Read fresh on open, so a like made this visit is in it.
export function LikersSheet({ loggedShowId, commentId, onClose }: {
  loggedShowId?: string
  commentId?:    string
  onClose:       () => void
}) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setFailed(false)
    const supabase = createClient()
    ;(async () => {
      const { data: likes, error: likesError } = commentId
        ? await supabase.from('comment_likes').select('user_id').eq('comment_id', commentId)
        : await supabase.from('show_likes').select('user_id').eq('logged_show_id', loggedShowId ?? '')
      const ids = (likes ?? []).map(l => l.user_id as string)
      const { data: profiles, error: peopleError } = ids.length > 0
        ? await supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', ids)
        : { data: [], error: null }
      if (cancelled) return
      if (likesError || peopleError) { setFailed(true); return }
      const byId = new Map((profiles ?? []).map(p => [p.id as string, p]))
      setPeople(ids.flatMap(id => {
        const p = byId.get(id)
        if (!p?.username) return []
        return [{ id, username: p.username, display_name: p.display_name || p.username, avatar_url: p.avatar_url }]
      }))
    })()
    return () => { cancelled = true }
  }, [loggedShowId, commentId, attempt])

  return createPortal(
    <Sheet title="Liked by" onClose={onClose}>
      {failed ? (
        <LoadFailedLine what="likes" onRetry={() => setAttempt(n => n + 1)} className="py-2 text-center" />
      ) : people === null ? (
        <LoadingLabel />
      ) : people.length === 0 ? (
        <EmptyState>No likes yet.</EmptyState>
      ) : (
        <div className="flex flex-col gap-2">
          {people.map(p => <PersonRow key={p.id} person={p} />)}
        </div>
      )}
    </Sheet>,
    document.body,
  )
}

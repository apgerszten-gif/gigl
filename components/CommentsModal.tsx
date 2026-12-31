'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Heart, Send } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { useMyProfile } from '@/lib/useMyProfile'
import { ContentMenu } from '@/components/ContentMenu'
import { LoadFailedLine } from '@/components/LoadFailed'
import { LikersSheet } from '@/components/LikersSheet'
import { PeopleResults, usePeopleGraph } from '@/components/TagPeople'
import { starOut } from '@/lib/blockedWords'
import { createClient } from '@/lib/supabase/client'
import { SEND_ONCE_HEADER } from '@/lib/supabaseFetch'
import { activeMention, mentionedUsernames, splitMentions, type TaggedPerson } from '@/lib/tags'
import { BackHeader, ErrorNote, LoadingLabel, PersonPhoto, btnSecondary } from '@/components/ui'

interface CommentRow {
  id:           string
  body:         string
  created_at:   string
  user_id:      string
  username:     string | null
  display_name: string | null
  avatar_url:   string | null
}

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

// Slide-up sheet mirroring TagFriendsModal's animation/layout conventions.
// Flat comment list (no threading) scoped to one logged_shows row.
export function CommentsModal({
  loggedShowId, onClose, onCountChange, onNeedAccount,
}: {
  loggedShowId: string
  onClose: () => void
  onCountChange: (delta: number) => void
  // Signed-out visitors can read comments; the reply box becomes a button
  // that calls this to ask for an account.
  onNeedAccount?: () => void
}) {
  const supabase = createClient()
  const { user } = useAuth()
  // Your own name and photo, so a comment you've just posted shows them
  // straight away instead of "someone" and a placeholder.
  const me = useMyProfile()

  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 10)
    return () => clearTimeout(t)
  }, [])

  const [comments, setComments] = useState<CommentRow[]>([])
  const [loading, setLoading]   = useState(true)
  const [failed, setFailed]     = useState(false)
  const [attempt, setAttempt]   = useState(0)
  const [body, setBody]         = useState('')
  const [posting, setPosting]   = useState(false)
  // Your own comments can be edited or deleted. editingId is the one open
  // for editing; deleteId the one waiting on a second tap to confirm.
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText]   = useState('')
  const [saving, setSaving]       = useState(false)
  const [deleteId, setDeleteId]   = useState<string | null>(null)
  // An edit or a delete that didn't go through, shown on that comment.
  const [changeError, setChangeError] = useState<{ id: string; text: string } | null>(null)

  // Likes on each comment: who liked it, by comment id (comment_likes, end of
  // supabase-schema.sql, run by hand). Until that table exists the read fails
  // and the hearts stay out of sight rather than offering a tap that can't
  // work. The heart flips at once; a failed write puts it back.
  const [likes, setLikes]               = useState<Record<string, string[]>>({})
  const [likesAvailable, setLikesAvailable] = useState(false)
  const [likersOf, setLikersOf]         = useState<string | null>(null)

  // Typing @ opens a list of people to mention, as in the review box
  // (components/TagPeople.tsx). A mention is only text: the @username stays
  // in the comment, shows as a link, and notifies that person (lib/notifications.ts).
  const graph = usePeopleGraph()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const nextCaret = useRef<number | null>(null)
  const [caret, setCaret]     = useState(0)
  const [focused, setFocused] = useState(false)
  const mention = focused ? activeMention(body, caret) : null
  // Usernames in the comments that belong to a real account, so only those
  // are drawn as links.
  const [known, setKnown] = useState<Set<string>>(new Set())

  // The box grows with what's typed, up to about five lines, then scrolls.
  function fit(el: HTMLTextAreaElement | null) {
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }
  useEffect(() => { fit(inputRef.current) }, [body])

  useEffect(() => {
    if (nextCaret.current === null) return
    inputRef.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    setCaret(nextCaret.current)
    nextCaret.current = null
  }, [body])

  function pickPerson(person: TaggedPerson, follow: boolean) {
    if (!mention) return
    const end = mention.start + 1 + mention.query.length
    const after = body.slice(end)
    const insert = `@${person.username}${after.startsWith(' ') ? '' : ' '}`
    nextCaret.current = mention.start + insert.length + (after.startsWith(' ') ? 1 : 0)
    setKnown(prev => new Set(prev).add(person.username.toLowerCase()))
    if (follow) void graph.follow(person.id)
    setBody(body.slice(0, mention.start) + insert + after)
    inputRef.current?.focus()
  }

  // Which of the @names in a list of comments are real people.
  async function learnNames(texts: string[]) {
    const names = Array.from(new Set(texts.flatMap(t => mentionedUsernames(t))))
    if (names.length === 0) return
    const { data } = await supabase.from('profiles').select('username').in('username', names)
    if (data && data.length > 0) setKnown(prev => new Set([...Array.from(prev), ...data.map(p => (p.username as string).toLowerCase())]))
  }

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setFailed(false)
    async function load() {
      const { data: rows, error: rowsError } = await supabase
        .from('show_comments')
        .select('id, body, created_at, user_id')
        .eq('logged_show_id', loggedShowId)
        .order('created_at', { ascending: true })

      if (cancelled) return
      if (rowsError || !rows) { setFailed(true); setLoading(false); return }

      const userIds = rows.map(r => r.user_id).filter((id, i, arr) => arr.indexOf(id) === i)
      const { data: profiles, error: peopleError } = userIds.length
        ? await supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', userIds)
        : { data: [], error: null }
      if (cancelled) return
      if (peopleError) { setFailed(true); setLoading(false); return }

      const profileMap: Record<string, { username: string; display_name: string | null; avatar_url: string | null }> = {}
      profiles?.forEach(p => { profileMap[p.id] = p })

      setComments(rows.map(r => ({
        ...r,
        username:     profileMap[r.user_id]?.username ?? null,
        display_name: profileMap[r.user_id]?.display_name ?? null,
        avatar_url:   profileMap[r.user_id]?.avatar_url ?? null,
      })))
      setLoading(false)
      void learnNames(rows.map(r => r.body))

      if (rows.length === 0) return
      const { data: likeRows, error: likesError } = await supabase
        .from('comment_likes')
        .select('comment_id, user_id')
        .in('comment_id', rows.map(r => r.id))
      if (cancelled) return
      if (likesError) { console.warn('comment_likes not read (has its SQL been run?):', likesError.message); return }
      const byComment: Record<string, string[]> = {}
      likeRows?.forEach(l => { (byComment[l.comment_id as string] ??= []).push(l.user_id as string) })
      setLikes(byComment)
      setLikesAvailable(true)
    }
    load()
    return () => { cancelled = true }
  }, [loggedShowId, attempt])

  async function post() {
    const text = starOut(body.trim())
    if (!text || !user || posting) return
    setPosting(true)
    const { data, error } = await supabase
      .from('show_comments')
      .insert({ logged_show_id: loggedShowId, user_id: user.id, body: text })
      .select('id, created_at')
      .single()
      // Sent once: a retried insert whose first answer was only slow would
      // post the comment twice.
      .setHeader(SEND_ONCE_HEADER, '20000')
    setPosting(false)
    if (error || !data) {
      console.error('show_comments insert failed:', error?.message)
      // One try, so say so. "May": a slow one can be stored all the same.
      alert('That may not have posted. Check your connection and try again.')
      return
    }

    setBody('')
    void learnNames([text])
    setComments(prev => [...prev, {
      id: data.id, body: text, created_at: data.created_at, user_id: user.id,
      username: me?.username ?? null, display_name: me?.display_name ?? null, avatar_url: me?.avatar_url ?? null,
    }])
    onCountChange(1)
  }

  async function saveEdit() {
    const text = starOut(editText.trim())
    if (!editingId || !text || saving) return
    const target = comments.find(c => c.id === editingId)
    if (!target || text === target.body) { setEditingId(null); return }
    setSaving(true)
    setChangeError(null)
    const { error } = await supabase.from('show_comments').update({ body: text }).eq('id', editingId)
    setSaving(false)
    if (error) {
      console.error('show_comments update failed:', error.message)
      setChangeError({ id: editingId, text: "Couldn't save that. Try again." })
      return
    }
    setComments(prev => prev.map(c => c.id === editingId ? { ...c, body: text } : c))
    void learnNames([text])
    setEditingId(null)
  }

  async function toggleLike(commentId: string) {
    if (!user) { onNeedAccount?.(); return }
    const wasLiked = (likes[commentId] ?? []).includes(user.id)
    const apply = (liked: boolean) => setLikes(prev => {
      const others = (prev[commentId] ?? []).filter(id => id !== user.id)
      return { ...prev, [commentId]: liked ? [...others, user.id] : others }
    })
    apply(!wasLiked)

    // upsert and an exact delete, as for a review's like, so a double tap or
    // a retried request can't trip over the one-like-per-person rule.
    const { error } = wasLiked
      ? await supabase.from('comment_likes').delete().eq('comment_id', commentId).eq('user_id', user.id)
      : await supabase.from('comment_likes').upsert({ comment_id: commentId, user_id: user.id }, { onConflict: 'comment_id,user_id', ignoreDuplicates: true })
    if (error) {
      console.error('comment_likes toggle failed:', error.message)
      apply(wasLiked)
    }
  }

  async function remove(id: string) {
    setDeleteId(null)
    setChangeError(null)
    const { error } = await supabase.from('show_comments').delete().eq('id', id)
    if (error) {
      console.error('show_comments delete failed:', error.message)
      setChangeError({ id, text: "Couldn't delete that. Try again." })
      return
    }
    setComments(prev => prev.filter(c => c.id !== id))
    onCountChange(-1)
  }

  // After a block, their comments go from this sheet and from the count on
  // the card behind it.
  function hidePerson(userId: string) {
    const theirs = comments.filter(c => c.user_id === userId).length
    setComments(prev => prev.filter(c => c.user_id !== userId))
    setLikes(prev => Object.fromEntries(Object.entries(prev).map(([id, who]) => [id, who.filter(u => u !== userId)])))
    if (theirs > 0) onCountChange(-theirs)
  }

  return (
    <div className={`fixed inset-0 z-[100] mx-auto max-w-md bg-paper text-ink flex flex-col transition-transform duration-[280ms] ease-out ${
      shown ? 'translate-y-0' : 'translate-y-full'
    }`}>
      <BackHeader title="Comments" onBack={onClose} />

      <div className="flex-1 overflow-y-auto px-5 pt-4 pb-6">
        {loading && <LoadingLabel />}
        {!loading && failed && <LoadFailedLine what="comments" onRetry={() => setAttempt(n => n + 1)} className="py-2 text-center" />}
        {!loading && !failed && comments.length === 0 && (
          <p className="py-2 text-center text-xs text-ink-faint">No comments yet. Be the first.</p>
        )}
        <div className="flex flex-col gap-3.5">
          {comments.map(own => own.user_id === user?.id && !own.username && me ? { ...own, ...me } : own).map(c => (
            <div key={c.id} className="flex gap-2.5 items-start">
              {c.username ? (
                <Link href={`/u/${c.username}`} aria-label={`@${c.username}'s profile`} className="flex-shrink-0">
                  <PersonPhoto name={c.display_name || c.username} src={c.avatar_url} className="w-8 h-8 text-xs border border-ink/15" />
                </Link>
              ) : (
                <PersonPhoto name={c.display_name || '?'} src={c.avatar_url} className="w-8 h-8 text-xs border border-ink/15" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-1.5">
                  {c.username ? (
                    <Link href={`/u/${c.username}`} className="font-display text-xs font-bold">
                      {c.display_name || `@${c.username}`}
                    </Link>
                  ) : (
                    <span className="font-display text-xs font-bold">{c.display_name || 'someone'}</span>
                  )}
                  <span className="text-[10px] text-ink-faint">{timeAgo(c.created_at)}</span>
                  <ContentMenu
                    kind="comment"
                    targetId={c.id}
                    ownerId={c.user_id}
                    ownerName={c.username}
                    onBlocked={hidePerson}
                    className="ml-auto self-center"
                  />
                </div>
                {editingId === c.id ? (
                  <div className="mt-1 flex flex-col gap-1.5">
                    <textarea
                      value={editText}
                      rows={1}
                      ref={fit}
                      onChange={e => { setEditText(e.target.value); fit(e.target) }}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void saveEdit() } if (e.key === 'Escape') setEditingId(null) }}
                      autoFocus
                      className="w-full resize-none rounded-[18px] border-1.5 border-ink bg-cream px-3 py-2 text-base text-ink focus:outline-none focus:ring-2 focus:ring-accent/40"
                    />
                    <div className="flex gap-3 text-[11px] font-semibold">
                      <button type="button" onClick={() => void saveEdit()} disabled={!editText.trim() || saving} className="text-accent disabled:opacity-50">Save</button>
                      <button type="button" onClick={() => { setEditingId(null); setChangeError(null) }} className="text-ink-muted">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[13px] leading-normal mt-0.5 break-words whitespace-pre-wrap">
                    {splitMentions(c.body).map((part, i) => part.username && known.has(part.username)
                      ? <Link key={i} href={`/u/${part.username}`} className="font-semibold text-accent">{part.text}</Link>
                      : <span key={i}>{part.text}</span>)}
                  </p>
                )}
                {changeError?.id === c.id && <div className="mt-1.5"><ErrorNote>{changeError.text}</ErrorNote></div>}
                {editingId !== c.id && (likesAvailable || user?.id === c.user_id) && (
                  <div className="mt-1 flex items-center gap-3 text-[11px] font-semibold text-ink-muted">
                    {likesAvailable && (() => {
                      const likers = likes[c.id] ?? []
                      const liked = !!user && likers.includes(user.id)
                      return (
                        // The heart likes; the number beside it lists who did,
                        // as under a Feed card (components/ReactionBar.tsx).
                        <span className={`-ml-1.5 flex items-center ${liked ? 'text-accent' : ''}`}>
                          <button
                            type="button"
                            onClick={() => void toggleLike(c.id)}
                            aria-label={liked ? 'Unlike comment' : 'Like comment'}
                            aria-pressed={liked}
                            className={`rounded-full py-1 pl-1.5 ${likers.length > 0 ? 'pr-1' : 'pr-1.5'}`}
                          >
                            <Heart className="w-[14px] h-[14px]" strokeWidth={2} fill={liked ? 'currentColor' : 'none'} />
                          </button>
                          {likers.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setLikersOf(c.id)}
                              aria-label={`See who liked this comment (${likers.length})`}
                              className="rounded-full py-1 pl-1 pr-1.5"
                            >
                              {likers.length}
                            </button>
                          )}
                        </span>
                      )
                    })()}
                    {user?.id === c.user_id && (
                      <>
                        <button type="button" onClick={() => { setEditingId(c.id); setEditText(c.body); setDeleteId(null); setChangeError(null) }}>Edit</button>
                        {deleteId === c.id ? (
                          <>
                            <button type="button" onClick={() => void remove(c.id)} className="text-danger">Delete comment?</button>
                            <button type="button" onClick={() => setDeleteId(null)}>Keep</button>
                          </>
                        ) : (
                          <button type="button" onClick={() => setDeleteId(c.id)}>Delete</button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {mention && (
        <div className="flex-shrink-0 max-h-[40vh] overflow-y-auto px-4 pb-2">
          <PeopleResults query={mention.query} graph={graph} exclude={new Set(user ? [user.id] : [])} onPick={pickPerson} />
        </div>
      )}
      <div className="flex-shrink-0 border-t border-ink/10 px-4 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom))] flex gap-2 items-end">
        {!user && onNeedAccount ? (
          <button type="button" onClick={onNeedAccount} className={`${btnSecondary} w-full py-3 text-xs`}>
            Sign up to comment
          </button>
        ) : (
          <>
            <textarea
              ref={inputRef}
              rows={1}
              value={body}
              onChange={e => { setBody(e.target.value); setCaret(e.target.selectionStart ?? 0) }}
              onSelect={() => setCaret(inputRef.current?.selectionStart ?? 0)}
              onKeyUp={() => setCaret(inputRef.current?.selectionStart ?? 0)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !mention) { e.preventDefault(); post() } }}
              placeholder="Add a comment... use @ to tag someone"
              autoCapitalize="sentences"
              className="flex-1 min-w-0 resize-none rounded-[22px] border-1.5 border-ink bg-cream px-4 py-2.5 text-base leading-snug text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
            <button
              type="button"
              onClick={post}
              disabled={!body.trim() || posting}
              aria-label="Post comment"
              className="w-10 h-10 flex-shrink-0 rounded-full bg-accent text-cream border-1.5 border-ink shadow-riso flex items-center justify-center disabled:opacity-50"
            >
              <Send className="w-4 h-4" strokeWidth={2.25} />
            </button>
          </>
        )}
      </div>
      {likersOf && <LikersSheet commentId={likersOf} onClose={() => setLikersOf(null)} />}
    </div>
  )
}

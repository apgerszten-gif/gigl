'use client'

import { Heart, MessageCircle } from 'lucide-react'

// The row under each Feed card: a heart (show_likes) and a comment button,
// side by side on the left, each with its count once there is one, and
// `action` on the right ("+ Log this show" on other people's logs). The
// fire / laugh / wow reactions that used to sit beside the heart are gone
// from the app; rows already in show_reactions are kept, just not shown.

export interface ReactionBarProps {
  likeCount:      number
  likedByMe:      boolean
  commentCount:   number
  onToggleLike:   () => void
  onOpenLikers:   () => void
  onOpenComments: () => void
  action?:        React.ReactNode
}

export function ReactionBar({ likeCount, likedByMe, commentCount, onToggleLike, onOpenLikers, onOpenComments, action }: ReactionBarProps) {
  return (
    <div className="px-2.5 py-1.5 flex items-center gap-1 border-t border-ink/10">
      {/* The heart likes; the number beside it lists who did. */}
      <div className={`flex items-center ${likedByMe ? 'text-accent' : 'text-ink-muted'}`}>
        <button
          type="button"
          onClick={onToggleLike}
          aria-label={likedByMe ? 'Unlike' : 'Like'}
          aria-pressed={likedByMe}
          className={`rounded-full py-1 pl-2 ${likeCount > 0 ? 'pr-1' : 'pr-2'}`}
        >
          <Heart className="w-[18px] h-[18px]" strokeWidth={2} fill={likedByMe ? 'currentColor' : 'none'} />
        </button>
        {likeCount > 0 && (
          <button
            type="button"
            onClick={onOpenLikers}
            aria-label={`See who liked this (${likeCount})`}
            className="rounded-full py-1 pl-1 pr-2 text-[11px] font-semibold"
          >
            {likeCount}
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenComments}
        aria-label="Comments"
        className="flex items-center gap-1.5 rounded-full px-2 py-1 text-ink-muted"
      >
        <MessageCircle className="w-[18px] h-[18px]" strokeWidth={2} />
        {commentCount > 0 && <span className="text-[11px] font-semibold">{commentCount}</span>}
      </button>

      {action && <div className="ml-auto flex flex-shrink-0">{action}</div>}
    </div>
  )
}

'use client'

import { Check } from 'lucide-react'
import { Sheet } from '@/components/Sheet'

// The Feed's one Sort button opens this: six ways to order the stream, pick
// one. It replaced the Near me row under the search box, so nearness is now
// a sort ("Closest to me") rather than a filter.

export type FeedSortId = 'post' | 'show' | 'closest' | 'high' | 'low' | 'tagged'

export const DEFAULT_SORT: FeedSortId = 'post'

export const FEED_SORTS: { id: FeedSortId; label: string; hint: string; applied: string }[] = [
  { id: 'post',    label: 'Most recent post',     hint: 'Newest logs first',                          applied: 'most recent post' },
  { id: 'show',    label: 'Most recent show',     hint: 'By the night of the show, newest first',     applied: 'most recent show' },
  { id: 'closest', label: 'Closest to me',        hint: 'Nearest venue first. Uses your location',    applied: 'closest to me' },
  { id: 'high',    label: 'Highest rated',        hint: 'Most stars first',                           applied: 'highest rated' },
  { id: 'low',     label: 'Lowest rated',         hint: 'Fewest stars first',                         applied: 'lowest rated' },
  { id: 'tagged',  label: 'Shows I’m tagged in',  hint: 'Only logs where someone tagged you',         applied: 'shows you’re tagged in' },
]

export function FeedSortSheet({ sort, onPick, onClose }: {
  sort:    FeedSortId
  onPick:  (id: FeedSortId) => void
  onClose: () => void
}) {
  return (
    <Sheet title="Sort the feed" onClose={onClose}>
      <div role="radiogroup" aria-label="Sort the feed" className="rounded-card border-1.5 border-ink bg-cream shadow-riso overflow-hidden">
        {FEED_SORTS.map((s, i) => {
          const on = s.id === sort
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(s.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left ${i > 0 ? 'border-t border-ink/10' : ''} ${i % 2 ? 'bg-cream-alt' : ''}`}
            >
              <span className={`flex-shrink-0 w-[18px] h-[18px] rounded-full border flex items-center justify-center ${on ? 'border-accent bg-accent text-cream' : 'border-ink/40'}`}>
                {on && <Check className="w-3 h-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0">
                <span className={`block text-[13.5px] font-semibold leading-tight ${on ? 'text-accent-light' : 'text-ink'}`}>{s.label}</span>
                <span className="block text-[11px] leading-snug text-ink-faint">{s.hint}</span>
              </span>
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}

'use client'

import { Segmented } from '@/components/ui'

// The bar under the Feed's header: whose logs count, everyone's ("All
// activity") or yours and the people you follow ("Following").
//
// Leaders' Artists & venues lists rank on everyone's ratings, with no such choice
// (components/RatedBoard.tsx).
export type FeedFilter = 'all' | 'following'

const FILTERS: { value: FeedFilter; label: string }[] = [
  { value: 'all',       label: 'All activity' },
  { value: 'following', label: 'Following' },
]

export function FeedTabs({ filter, onFilterChange }: {
  filter:         FeedFilter
  onFilterChange: (value: FeedFilter) => void
}) {
  return <Segmented options={FILTERS} value={filter} onChange={onFilterChange} />
}


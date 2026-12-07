'use client'

import { Segmented } from '@/components/ui'

// The bar under the Feed's header: whose logs count, everyone's ("All
// activity") or yours and the people you follow ("Following").
//
// Rankings had this bar too, and a second one, Artist rankings / Venue
// rankings. Both came off Rankings to simplify it (Dec 2026): it's now
// artists ranked on everyone's ratings (components/RankingsClient.tsx).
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


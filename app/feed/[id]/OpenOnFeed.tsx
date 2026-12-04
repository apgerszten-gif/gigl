'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { feedReviewPath } from '@/lib/share'

// Swaps /feed/<log id> for the Feed with that review open over it, in place,
// so Back doesn't land on this empty stop.
export function OpenOnFeed({ id }: { id: string }) {
  const router = useRouter()
  useEffect(() => { router.replace(feedReviewPath(id)) }, [router, id])
  return null
}

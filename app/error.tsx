'use client'

import { useEffect } from 'react'
import { LoadFailedPage } from '@/components/LoadFailed'

// A page that threw while it was being drawn, such as an artist's or venue's
// when the catalogue can't be read.
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error('page failed:', error) }, [error])
  return <LoadFailedPage what="this page" />
}

'use client'

import { MessageSquare } from 'lucide-react'
import { btnSecondary } from '@/components/ui'

// "Text this show": opens the phone's Messages with a link to this show's page
// of reviews, to tell someone it happened, ask if they were there, or bring
// someone not on Gigl yet to a page they can read without an account. The
// page is public, so the link works for anyone.
export function TextShowLink({ artistId, artist, place }: { artistId: string; artist: string; place: string | null }) {
  function open() {
    const url  = `${window.location.origin}/artist/${encodeURIComponent(artistId)}`
    const body = `${artist}${place ? ` at ${place}` : ''}: see what people are saying on Gigl ${url}`
    // "sms:?&body=" is the form both iOS and Android accept with no number,
    // so the person picks who to send it to.
    window.location.href = `sms:?&body=${encodeURIComponent(body)}`
  }

  return (
    <button type="button" onClick={open} className={`${btnSecondary} w-full py-3 text-[11px]`}>
      <MessageSquare className="w-4 h-4" strokeWidth={2.25} /> Text this show to someone
    </button>
  )
}

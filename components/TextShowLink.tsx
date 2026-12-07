'use client'

import { TextBubble } from '@/components/icons/TextBubble'
import { btnSecondary } from '@/components/ui'
import { textShow } from '@/lib/share'

// "Text this show": opens the phone's Messages with a link to this show's page
// of reviews, to tell someone it happened, ask if they were there, or bring
// someone not on Gigl yet to a page they can read without an account. The
// page is public, so the link works for anyone.
export function TextShowLink({ artistId, artist, place }: { artistId: string; artist: string; place: string | null }) {
  return (
    <button type="button" onClick={() => textShow({ artistId, artist, place })} className={`${btnSecondary} w-full py-3 text-[11px]`}>
      <TextBubble className="w-4 h-4" strokeWidth={2.25} /> Text this show to someone
    </button>
  )
}

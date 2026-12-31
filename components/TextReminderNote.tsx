'use client'

import { useAuth } from '@/components/AuthProvider'
import { useMyProfile } from '@/lib/useMyProfile'

// The consent line wherever a show can be saved. Saving with a phone account
// means a text after the show asking how it was (lib/reviewTexts.ts), and
// this is what tells people before they tap. Hidden for older email accounts,
// which have no number to text, and for anyone who has turned the texts off.
export function TextReminderNote({ className = '' }: { className?: string }) {
  const { user, loading } = useAuth()
  const me = useMyProfile()
  if (loading || (user && !user.phone) || me?.review_texts_off_at) return null
  return (
    <p className={`text-[11px] leading-snug text-ink-faint ${className}`}>
      Saving a show means we&apos;ll text you afterwards to review it. Message and data rates may apply. Reply STOP to opt out.
    </p>
  )
}

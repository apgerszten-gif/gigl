'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { useAuth } from '@/components/AuthProvider'
import { BlockedPeople } from '@/components/BlockedPeople'
import BottomNav from '@/components/BottomNav'
import { LoadFailed } from '@/components/LoadFailed'
import { Switch } from '@/components/Sheet'
import { BackHeader, Card, ErrorNote, Label, LoadingLabel } from '@/components/ui'
import { SUPPORT_MAILTO } from '@/lib/contact'
import { LOCAL_STORAGE_KEY } from '@/lib/festivals'
import { recountNotifications } from '@/lib/notifications'
import { loadNotificationSettings, saveNotificationSetting, type NotificationSettings } from '@/lib/notificationSettings'
import { createClient } from '@/lib/supabase/client'
import { updateMyProfile } from '@/lib/useMyProfile'

// Settings, from the gear on You: what Gigl tells you about, and the account
// links that used to sit at the foot of You under every show you'd logged.
//
// Only switches for things Gigl really sends. The iOS design also has
// "Playing near you" and "News from Gigl"; they join when those exist.

type SwitchKey = keyof NotificationSettings | 'texts'

const SWITCHES: { key: SwitchKey; title: string; note: string }[] = [
  { key: 'people',    title: 'Follows and tags',   note: 'When someone follows or tags you' },
  { key: 'reactions', title: 'Likes and comments', note: 'On your logs, or when you’re mentioned' },
  { key: 'shows',     title: 'Show day',           note: 'Saved shows, the day before and day of' },
  // Turning this on is agreeing to be texted, so the rates line stays.
  { key: 'texts',     title: 'How was it?',        note: 'A text after a saved show. Message and data rates may apply' },
]

const row = 'w-full flex items-center justify-between gap-4 px-4 py-3 text-left text-[15px] font-semibold'

export default function SettingsPage() {
  const supabase = createClient()
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const [on, setOn]           = useState<Record<SwitchKey, boolean> | null>(null)
  const [failed, setFailed]   = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError]     = useState<string | null>(null)
  const [busy, setBusy]       = useState<SwitchKey | null>(null)

  useEffect(() => {
    if (authLoading) return
    if (!user) { router.push('/auth'); return }
    let cancelled = false
    setFailed(false)
    async function load(userId: string) {
      const [settings, texts] = await Promise.all([
        loadNotificationSettings(userId),
        supabase.from('profiles').select('review_texts_off_at').eq('id', userId).single(),
      ])
      if (texts.error) throw new Error(texts.error.message)
      if (!cancelled) setOn({ ...settings, texts: !texts.data.review_texts_off_at })
    }
    load(user.id).catch(err => {
      console.error('settings failed:', err)
      if (!cancelled) setFailed(true)
    })
    return () => { cancelled = true }
  }, [authLoading, user?.id, router, attempt])

  async function flip(key: SwitchKey, next: boolean) {
    if (!user || busy) return
    setBusy(key)
    setError(null)
    setOn(prev => prev && { ...prev, [key]: next })
    try {
      if (key === 'texts') {
        const offAt = next ? null : new Date().toISOString()
        const { error: saveError } = await supabase.from('profiles').update({ review_texts_off_at: offAt }).eq('id', user.id)
        if (saveError) throw new Error(saveError.message)
        updateMyProfile(user.id, { review_texts_off_at: offAt })
      } else {
        await saveNotificationSetting(user.id, key, next)
        recountNotifications(user.id)
      }
    } catch (err) {
      console.error('saving a setting failed:', err)
      setOn(prev => prev && { ...prev, [key]: !next })
      setError("Couldn't save that. Try again.")
    }
    setBusy(null)
  }

  async function signOut() {
    await supabase.auth.signOut()
    localStorage.removeItem(LOCAL_STORAGE_KEY)
    router.push('/')
  }

  const signedInWith = user?.phone ? `Number ending ${user.phone.slice(-4)}` : user?.email

  return (
    <div className="min-h-full bg-paper text-ink pb-6">
      <BackHeader title="Settings" href="/profile" />

      <main className="px-5 pt-5 space-y-6">
        <section className="space-y-3">
          <Label>Notifications</Label>
          {failed ? (
            <LoadFailed what="your notification settings" onRetry={() => setAttempt(n => n + 1)} />
          ) : !on ? (
            <LoadingLabel />
          ) : (
            <Card className="py-1">
              {/* Accounts with no phone number are never texted. */}
              {SWITCHES.filter(s => s.key !== 'texts' || user?.phone).map(s => (
                <SwitchRow key={s.key} title={s.title} note={s.note} checked={on[s.key]} onChange={next => flip(s.key, next)} />
              ))}
            </Card>
          )}
          {error && <ErrorNote>{error}</ErrorNote>}
        </section>

        <section className="space-y-3">
          <Label>Account</Label>
          <Card className="py-1">
            <BlockedPeople className={row}>Blocked people<Chevron /></BlockedPeople>
            <button type="button" onClick={signOut} className={row}>
              Sign out
              {signedInWith && <span className="min-w-0 truncate text-[13px] font-normal text-ink-muted">{signedInWith}</span>}
            </button>
            <Link href="/delete-account" className={`${row} text-danger`}>Delete account<Chevron /></Link>
          </Card>
        </section>

        <section className="space-y-3">
          <Label>About</Label>
          <Card className="py-1">
            <a href={SUPPORT_MAILTO} className={row}>Contact us<Chevron /></a>
            <Link href="/privacy" className={row}>Privacy Policy<Chevron /></Link>
            <Link href="/terms" className={row}>Terms of Service<Chevron /></Link>
          </Card>
        </section>
      </main>

      <BottomNav />
    </div>
  )
}

const Chevron = () => <ChevronRight aria-hidden className="w-4 h-4 flex-shrink-0 text-ink-faint" strokeWidth={2} />

// The whole row flips the switch, not only the switch itself.
function SwitchRow({ title, note, checked, onChange }: {
  title: string; note: string; checked: boolean; onChange: (next: boolean) => void
}) {
  const id = useId()
  return (
    <label className="flex items-center gap-4 px-4 py-3 cursor-pointer">
      <span className="flex-1 min-w-0">
        <span id={`${id}-title`} className="block text-[15px] font-semibold">{title}</span>
        <span id={`${id}-note`} className="block mt-0.5 text-[13px] leading-snug text-ink-muted">{note}</span>
      </span>
      <Switch checked={checked} onChange={onChange} aria-labelledby={`${id}-title`} aria-describedby={`${id}-note`} />
    </label>
  )
}

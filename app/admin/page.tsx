'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { AdminLog, AdminStats } from '@/lib/adminStats'
import type { VenueSyncMode } from '@/lib/venues/report'
import { applyTheme, type Theme } from '@/lib/theme-setting'
import { AdminReports } from '@/components/AdminReports'
import {
  BackHeader, Card, Chip, EmptyState, ErrorNote, Field, Label, LoadingLabel, Place, Segmented, Stars, Stat,
  btnPrimary, btnQuiet, btnSecondary, fieldInput, placeOf,
} from '@/components/ui'

// The owner's control room: reports waiting on a decision, today's QR
// funnel, whether texts are getting through, the sign-up switch, the
// venue-website sync, and the latest logs with a way to take one down. The /api/admin routes decide who gets in
// (lib/adminAuth.ts); this page only shows what they return.

const REFRESH_MS = 30_000

type Status = 'loading' | 'ready' | 'signed-out' | 'not-admin' | 'error'
type Method = 'phone' | 'email'

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

const euro = (n: number) => `€${n.toFixed(2)}`
// "Dec 2, 9:04am" for the Wrapped switch's dates.
const shortDate = (iso: string | null) => iso
  ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(' AM', 'am').replace(' PM', 'pm')
  : ''
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export default function AdminPage() {
  const supabase = createClient()

  const [status, setStatus]         = useState<Status>('loading')
  const [stats, setStats]           = useState<AdminStats | null>(null)
  const [error, setError]           = useState<string | null>(null)
  const [now, setNow]               = useState(() => Date.now())
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving]         = useState(false)
  const [themeSaving, setThemeSaving] = useState(false)
  const [removing, setRemoving]     = useState<string | null>(null)
  const [venueSaving, setVenueSaving] = useState(false)
  const [venueRunning, setVenueRunning] = useState(false)
  const [wrappedSaving, setWrappedSaving] = useState(false)
  const [battleSaving, setBattleSaving] = useState(false)
  const [textsSaving, setTextsSaving]   = useState(false)
  const [textsChecking, setTextsChecking] = useState(false)

  const call = useCallback(async (path: string, init?: RequestInit) => {
    const { data: { session } } = await supabase.auth.getSession()
    return fetch(path, {
      ...init,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
    })
  }, [supabase])

  // Sign-in on this page itself, so a phone whose texted codes aren't
  // arriving can still get in with the owner's email account, and lands back
  // here rather than on the Feed.
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setRefreshing(true)
    try {
      const res = await call('/api/admin/stats')
      if (res.status === 401) { setStatus('signed-out'); return }
      if (res.status === 403) { setStatus('not-admin'); return }
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setStats(data)
      setError(null)
      setStatus('ready')
    } catch (err) {
      // Keep showing the last numbers; say they're stale.
      setError(err instanceof Error && err.message ? err.message : "Couldn't reach the server. Trying again shortly.")
      setStatus(s => (s === 'ready' ? s : 'error'))
    } finally {
      setRefreshing(false)
    }
  }, [call])

  // Every 30 seconds while the page is on screen, and straight away when
  // it comes back to the front (a phone pulled out of a pocket).
  useEffect(() => {
    load()
    const refresh = setInterval(() => { if (document.visibilityState === 'visible') load() }, REFRESH_MS)
    const tick = setInterval(() => setNow(Date.now()), 5_000)
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(refresh)
      clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  async function signIn(e: React.FormEvent) {
    e.preventDefault()
    if (signingIn) return
    setSigningIn(true)
    setSignInError(null)
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (signInErr) {
      setSignInError(signInErr.message)
      setSigningIn(false)
      return
    }
    setStatus('loading')
    await load()
    setSigningIn(false)
  }

  async function switchSignup(next: Method) {
    if (!stats || saving || next === stats.signupMethod) return
    const question = next === 'email'
      ? 'Switch sign-up to email and password? New visitors get it within seconds.'
      : 'Switch sign-up back to phone numbers?'
    if (!window.confirm(question)) return

    setSaving(true)
    const res = await call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ signupMethod: next }) })
    const data = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) { setError(data.error ?? "Couldn't save the switch."); return }
    setError(null)
    setStats(s => s && { ...s, signupMethod: data.signupMethod })
  }

  async function switchTheme(next: Theme) {
    if (!stats || themeSaving || next === stats.theme) return
    if (!window.confirm(next === 'dark'
      ? 'Switch the whole app to the dark look? Everyone sees it on their next visit.'
      : 'Switch the whole app to the light look? Everyone sees it on their next visit.')) return

    setThemeSaving(true)
    const res = await call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ theme: next }) })
    const data = await res.json().catch(() => ({}))
    setThemeSaving(false)
    if (!res.ok) { setError(data.error ?? "Couldn't save the switch."); return }
    setError(null)
    setStats(s => s && { ...s, theme: data.theme })
    applyTheme(data.theme)
  }

  async function switchWrapped(next: 'off' | 'on') {
    if (!stats || wrappedSaving) return
    const question = next === 'on'
      ? 'Switch the Wrapped popup on? It opens on the Feed every visit until each person finishes it, until the end of December.'
      : 'Switch the Wrapped popup off? Nobody else will see it.'
    if (!window.confirm(question)) return

    setWrappedSaving(true)
    const res = await call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ wrappedPopup: next === 'on' }) })
    const data = await res.json().catch(() => ({}))
    setWrappedSaving(false)
    if (!res.ok) { setError(data.error ?? "Couldn't save the switch."); return }
    setError(null)
    load()
  }

  async function switchBattle(next: 'off' | 'on') {
    if (!stats || battleSaving || (next === 'on') === stats.battleMode) return
    const question = next === 'on'
      ? 'Switch Battle Mode on? Its card, win-loss badges and battles come back for everyone within seconds.'
      : 'Switch Battle Mode off? It disappears for everyone. Nothing is deleted.'
    if (!window.confirm(question)) return

    setBattleSaving(true)
    const res = await call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ battleMode: next === 'on' }) })
    const data = await res.json().catch(() => ({}))
    setBattleSaving(false)
    if (!res.ok) { setError(data.error ?? "Couldn't save the switch."); return }
    setError(null)
    setStats(s => s && { ...s, battleMode: data.battleMode })
  }

  async function switchVenueSync(next: VenueSyncMode) {
    if (!stats || venueSaving || next === stats.venueSync.mode) return
    const question = next === 'live'
      ? 'Let the venue sync add shows to search? It writes on the next run.'
      : 'Stop the venue sync writing? Shows it already added stay.'
    if (!window.confirm(question)) return

    setVenueSaving(true)
    const res = await call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ venueSyncMode: next }) })
    const data = await res.json().catch(() => ({}))
    setVenueSaving(false)
    if (!res.ok) { setError(data.error ?? "Couldn't save the switch."); return }
    setError(null)
    setStats(s => s && { ...s, venueSync: { ...s.venueSync, mode: data.venueSyncMode } })
  }

  // Takes a few minutes. The run carries on if this page is closed; the
  // card picks up the new report on its next refresh either way.
  async function runVenueSync() {
    if (!stats || venueRunning) return
    const live = stats.venueSync.mode === 'live'
    if (!window.confirm(live
      ? 'Run the venue sync now? It is live, so it will add shows to search. Takes up to 5 minutes.'
      : 'Run a dry venue sync now? Nothing is written. Takes up to 5 minutes.')) return

    setVenueRunning(true)
    try {
      const res = await call('/api/cron/sync-venues')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data.error ?? 'The venue sync failed.')
      else load()
    } catch {
      // A phone that slept mid-run drops the connection, not the run.
    } finally {
      setVenueRunning(false)
    }
  }

  async function switchReviewTexts(next: 'off' | 'live') {
    if (!stats?.reviewTexts || textsSaving || next === stats.reviewTexts.mode) return
    const question = next === 'live'
      ? 'Start texting people the morning after a saved show? The next run is at 17:00 UTC.'
      : 'Stop the review texts? Nothing else changes.'
    if (!window.confirm(question)) return

    setTextsSaving(true)
    const res = await call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ reviewTextsMode: next }) })
    const data = await res.json().catch(() => ({}))
    setTextsSaving(false)
    if (!res.ok) { setError(data.error ?? "Couldn't save the switch."); return }
    setError(null)
    setStats(s => s?.reviewTexts ? { ...s, reviewTexts: { ...s.reviewTexts, mode: data.reviewTextsMode } } : s)
  }

  // Works out who would get a text today without sending any.
  async function checkReviewTexts() {
    if (!stats || textsChecking) return
    setTextsChecking(true)
    try {
      const res = await call('/api/cron/review-texts?dry=1')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data.error ?? "Couldn't check the review texts.")
      else load()
    } finally {
      setTextsChecking(false)
    }
  }

  async function removeLog(log: AdminLog) {
    const whose = log.username ? `@${log.username}'s` : 'this'
    if (!window.confirm(`Remove ${whose} log of ${log.artistName}? This can't be undone.`)) return

    setRemoving(log.id)
    const res = await call(`/api/admin/logs/${log.id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    setRemoving(null)
    // 404 means someone else already removed it; either way it's gone.
    if (!res.ok && res.status !== 404) { setError(data.error ?? "Couldn't remove the log."); return }
    setStats(s => s && { ...s, latestLogs: s.latestLogs.filter(l => l.id !== log.id) })
  }

  const header = (
    <BackHeader
      title="Admin"
      href="/feed"
      right={stats && (
        <button
          type="button"
          onClick={load}
          disabled={refreshing}
          aria-label="Refresh"
          className="flex items-center gap-1.5 text-[11px] text-ink-muted"
        >
          {ago(stats.generatedAt, now)}
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={2} />
        </button>
      )}
    />
  )

  if (status !== 'ready' || !stats) {
    return (
      <div className="min-h-screen bg-paper text-ink">
        {header}
        <div className="px-4 pt-6 max-w-md mx-auto">
          {status === 'loading' && <LoadingLabel />}
          {status === 'signed-out' && (
            <Card className="p-3.5">
              <form onSubmit={signIn} className="flex flex-col gap-2.5">
                <p className="text-[12px] leading-snug text-ink-muted">Sign in with an admin account.</p>
                <Field label="Email">
                  <input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
                    placeholder="your@email.com" className={fieldInput} />
                </Field>
                <Field label="Password">
                  <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••" className={fieldInput} />
                </Field>
                {signInError && <ErrorNote>{signInError}</ErrorNote>}
                <button type="submit" disabled={signingIn} className={`${btnPrimary} w-full mt-1 py-4 text-xs`}>
                  {signingIn ? 'Please wait…' : 'Sign in'}
                </button>
              </form>
            </Card>
          )}
          {status === 'not-admin' && <EmptyState>This page is only for Gigl&apos;s admin accounts.</EmptyState>}
          {status === 'error' && <ErrorNote>{error}</ErrorNote>}
        </div>
      </div>
    )
  }

  const t = stats.today
  const venueRun = stats.venueSync.lastRun
  // Still marked on, but past the end of its December.
  const wrappedOver = !!stats.wrapped.endsAt && now > Date.parse(stats.wrapped.endsAt)
  // Many numbers asking for a code and few typing one in is what texts not
  // arriving looks like from here.
  const textsLookStuck = t.unfinishedNumbers >= 3 && t.unfinishedNumbers >= t.newNumbers / 2

  return (
    <div className="min-h-screen bg-paper text-ink pb-28">
      {header}
      <main className="px-4 pt-4 max-w-md mx-auto space-y-4">
        {error && <ErrorNote>{error}</ErrorNote>}
        {stats.usersError && (
          <ErrorNote>Couldn&apos;t read the account list ({stats.usersError}), so sign-up and texting numbers below are missing, not zero.</ErrorNote>
        )}

        <AdminReports call={call} now={now} refreshKey={stats.generatedAt} />

        <Card className="p-4 space-y-3">
          <Label>Today, Pacific time</Label>
          <div className="flex">
            <Stat value={t.scans} label="QR scans" />
            <Stat value={t.visitors} label="Visitors" />
            <Stat value={t.signups} label="Sign-ups" />
            <Stat value={t.logs} label="Logs" />
          </div>
          <p className="text-[12px] leading-snug text-ink-muted">
            {plural(t.phonesScanned, 'phone')} scanned, {t.visitorsFromQr} visitors came from a QR code.
            {' '}Sign-ups: {t.signupsByPhone} by phone, {t.signupsByEmail} by email, {t.signupsFromQr} from a QR code.
            {' '}T-shirt code: {plural(t.teeScans ?? 0, 'scan')}, {plural(t.teeVisitors ?? 0, 'visitor')}, {plural(t.teeSignups ?? 0, 'sign-up')}.
            {' '}Parking-lot cards: {plural(t.carScans ?? 0, 'scan')}, {plural(t.carVisitors ?? 0, 'visitor')}, {plural(t.carSignups ?? 0, 'sign-up')}.
            {' '}{plural(t.ticketTaps ?? 0, 'tap')} on Get tickets from {plural(t.ticketPhones ?? 0, 'phone')}.
          </p>
          <p className="text-[12px] text-ink-muted">
            All time: {plural(stats.totals.accounts, 'phone account')}, {plural(stats.totals.logs, 'log')}.
          </p>
        </Card>

        <Card className="p-4 space-y-3">
          <Label>Texting</Label>
          <div className="flex">
            <Stat value={t.newNumbers} label="New numbers" />
            <Stat value={t.newNumbers - t.unfinishedNumbers} label="Entered code" />
            <Stat value={t.unfinishedNumbers} label="Didn't" />
          </div>
          {textsLookStuck && (
            <div className="rounded-card bg-accent/10 border-1.5 border-accent/30 px-3.5 py-2.5 text-[12px] leading-snug">
              Most new numbers today never entered their code. If people say texts aren&apos;t arriving, switch sign-up to
              email below.
            </div>
          )}
          <p className="text-[12px] leading-snug text-ink-muted">
            About {euro(t.preludeEur)} of Prelude credit used today, including{' '}
            {plural(t.returningPhoneSignIns, 'returning sign-in')}. At least {euro(stats.totals.preludeEurAtLeast)} in total.
          </p>
          <a
            href="https://app.prelude.so"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-accent"
          >
            Check the balance on Prelude <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} />
          </a>
        </Card>

        <Card className="p-4 space-y-3">
          <Label>Wrapped popup</Label>
          <Segmented<'off' | 'on'>
            options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]}
            value={stats.wrapped.on && !wrappedOver ? 'on' : 'off'}
            onChange={switchWrapped}
          />
          <p className="text-[12px] leading-snug text-ink-muted">
            {wrappedSaving ? 'Saving…' : stats.wrapped.on && !wrappedOver
              ? `On since ${shortDate(stats.wrapped.since)}. It opens on the Feed every visit and after every sign-in until each person finishes it, new visitors and members. It turns itself off after ${shortDate(stats.wrapped.endsAt)}.`
              : 'Switch it on the day Spotify releases Wrapped. It then opens on the Feed every visit until each person finishes it, until the end of December. Add ?wrapped=1 to the Feed’s address to try it any time.'}
          </p>
          {stats.wrapped.since && (
            <div className="flex">
              <Stat value={stats.wrapped.seen} label="Saw it" />
              <Stat value={stats.wrapped.added} label="Added" />
              <Stat value={stats.wrapped.logged} label="Logged" />
              <Stat value={stats.wrapped.signedUp} label="Signed up" />
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <Label>Look of the app</Label>
          <Segmented<Theme>
            options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]}
            value={stats.theme}
            onChange={switchTheme}
          />
          <p className="text-[12px] leading-snug text-ink-muted">
            {themeSaving ? 'Saving…' : stats.theme === 'light'
              ? 'Everyone sees the light, tan look. Dark is the same design in a brown-black palette.'
              : 'Everyone sees the dark, brown-black look. Switch back to Light any time.'}
            {' '}It takes effect on each person&apos;s next visit, with no deploy.
          </p>
        </Card>

        <Card className="p-4 space-y-3">
          <Label>Battle Mode</Label>
          <Segmented<'off' | 'on'>
            options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]}
            value={stats.battleMode ? 'on' : 'off'}
            onChange={switchBattle}
          />
          <p className="text-[12px] leading-snug text-ink-muted">
            {battleSaving ? 'Saving…' : stats.battleMode
              ? 'On. People who have logged 10 shows get the Battle Mode card on Feed and Rankings, and win-loss records show on Rankings and You.'
              : 'Off. Nobody sees Battle Mode: no card, no win-loss records, and /battle goes back to the Feed. Past battles are kept, so switching it on brings everything back.'}
          </p>
        </Card>

        <Card className="p-4 space-y-3">
          <Label>Sign-up method</Label>
          {stats.signupMethod === null ? (
            <ErrorNote>The switch needs its settings table. Run the app_settings SQL in Supabase, then refresh.</ErrorNote>
          ) : (
            <>
              <Segmented<Method>
                options={[{ value: 'phone', label: 'Phone' }, { value: 'email', label: 'Email' }]}
                value={stats.signupMethod}
                onChange={switchSignup}
              />
              <p className="text-[12px] leading-snug text-ink-muted">
                {saving ? 'Saving…' : stats.signupMethod === 'phone'
                  ? 'New people sign up with a texted code. If texts stop arriving, switch to email. It takes effect in seconds, with no deploy.'
                  : 'New people sign up with email and a password, the way it worked before phone sign-up. Switch back once texts are arriving again.'}
              </p>
            </>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <Label>Venue websites</Label>
          <Segmented<VenueSyncMode>
            options={[{ value: 'dry', label: 'Dry run' }, { value: 'live', label: 'Live' }]}
            value={stats.venueSync.mode}
            onChange={switchVenueSync}
          />
          <p className="text-[12px] leading-snug text-ink-muted">
            {venueSaving ? 'Saving…' : stats.venueSync.mode === 'dry'
              ? 'Every night the sync reads independent venues’ own sites and reports what it would add, without adding it. Check the report, then switch to Live.'
              : 'Every night the sync adds shows from independent venues’ own sites to search, leaving out any Ticketmaster already has.'}
          </p>
          {venueRun ? (
            <>
              <div className="flex">
                <Stat value={venueRun.totals.ok} label="Venues read" />
                <Stat value={venueRun.totals.shows} label="New shows" />
                <Stat value={venueRun.totals.onCatalogue} label="Already had" />
              </div>
              <p className="text-[12px] leading-snug text-ink-muted">
                Last run {ago(venueRun.ranAt, now)}, {venueRun.mode === 'dry' ? 'dry' : 'live'}:{' '}
                {venueRun.totals.ok} of {plural(venueRun.totals.venues, 'venue')} had readable shows,{' '}
                {venueRun.totals.noEvents} had none, {venueRun.totals.failed} refused or failed
                {venueRun.totals.notReached > 0 && `, ${venueRun.totals.notReached} not reached in time`}.{' '}
                {plural(venueRun.totals.shows, 'show')}, {venueRun.totals.past} already past.
                {venueRun.mode === 'live' && ` ${venueRun.totals.written} written.`}
              </p>
            </>
          ) : (
            <p className="text-[12px] leading-snug text-ink-muted">No run yet. The first one is tonight, or run one now.</p>
          )}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={runVenueSync}
              disabled={venueRunning}
              className={`${btnSecondary} px-3 py-2 text-[11px]`}
            >
              {venueRunning ? 'Running… up to 5 min' : 'Run now'}
            </button>
            <Link href="/admin/venues" className="text-[12px] font-semibold text-accent">
              Every venue &rarr;
            </Link>
          </div>
        </Card>

        {stats.reviewTexts && (
        <Card className="p-4 space-y-3">
          <Label>Review texts</Label>
          <Segmented<'off' | 'live'>
            options={[{ value: 'off', label: 'Off' }, { value: 'live', label: 'Live' }]}
            value={stats.reviewTexts.mode}
            onChange={switchReviewTexts}
          />
          <p className="text-[12px] leading-snug text-ink-muted">
            {textsSaving ? 'Saving…' : stats.reviewTexts.mode === 'off'
              ? 'Nobody is texted. Each day at 17:00 UTC the job still works out who would be: anyone whose saved show was yesterday and who hasn’t logged it.'
              : 'Each day at 17:00 UTC, everyone whose saved show was yesterday, and who hasn’t logged it, gets one text through Prelude asking how it was.'}
          </p>
          {!stats.reviewTexts.configured && (
            <ErrorNote>Prelude isn&apos;t set up for these yet. Add PRELUDE_API_KEY and PRELUDE_REVIEW_TEMPLATE_ID in Vercel; until then nothing sends, even on Live.</ErrorNote>
          )}
          {stats.reviewTexts.lastRun ? (
            <>
              <div className="flex">
                <Stat value={stats.reviewTexts.lastRun.people} label="Due" />
                <Stat value={stats.reviewTexts.lastRun.sent} label="Sent" />
                <Stat value={stats.reviewTexts.lastRun.failed} label="Failed" />
              </div>
              <p className="text-[12px] leading-snug text-ink-muted">
                Last run {ago(stats.reviewTexts.lastRun.ranAt, now)}{stats.reviewTexts.lastRun.mode === 'off' ? ', nothing sent' : ''}:{' '}
                {plural(stats.reviewTexts.lastRun.people, 'person', 'people')} with {plural(stats.reviewTexts.lastRun.shows, 'show')} to review
                {stats.reviewTexts.lastRun.turnedOff > 0 && `, ${stats.reviewTexts.lastRun.turnedOff} had replied STOP`}
                {stats.reviewTexts.lastRun.noPhone > 0 && `, ${stats.reviewTexts.lastRun.noPhone} with no number`}.
                {stats.reviewTexts.lastRun.errors.length > 0 && ` First error: ${stats.reviewTexts.lastRun.errors[0]}`}
              </p>
            </>
          ) : (
            <p className="text-[12px] leading-snug text-ink-muted">No run yet.</p>
          )}
          <button type="button" onClick={checkReviewTexts} disabled={textsChecking} className={`${btnSecondary} px-3 py-2 text-[11px]`}>
            {textsChecking ? 'Checking…' : 'Check now (sends nothing)'}
          </button>
        </Card>
        )}

        <Link href="/admin/history" className="flex items-center justify-between px-1 text-[12px] font-semibold text-accent">
          <span>Earlier days, as this page looked at the end of each</span>
          <span>&rarr;</span>
        </Link>

        <section className="space-y-2">
          <Label className="px-1">Latest sign-ups</Label>
          <Card flat className="divide-y divide-ink/10">
            {stats.latestSignups.map(s => (
              <div key={s.id} className="px-3 py-2.5 flex items-center gap-1.5">
                <p className="flex-1 min-w-0 text-[13px] truncate">
                  {s.username
                    ? <Link href={`/u/${s.username}`} className="font-semibold">@{s.username}</Link>
                    : <span className="text-ink-muted">No username yet</span>}
                </p>
                <Chip compact>{s.method}</Chip>
                {s.fromQr && <Chip compact active>QR</Chip>}
                {s.unfinished && <Chip compact>No code</Chip>}
                <span className="w-14 text-right text-[11px] text-ink-faint">{ago(s.createdAt, now)}</span>
              </div>
            ))}
          </Card>
        </section>

        <section className="space-y-2">
          <Label className="px-1">Latest logs</Label>
          {stats.latestLogs.length === 0 ? (
            <EmptyState>No logs yet.</EmptyState>
          ) : stats.latestLogs.map(log => {
            const place = placeOf(log)
            return (
              <Card key={log.id} flat className="p-3 flex gap-3">
                <div className="flex-1 min-w-0 space-y-1">
                  <p className="text-[11px] text-ink-muted truncate">
                    {log.username
                      ? <Link href={`/u/${log.username}`} className="font-semibold text-ink">@{log.username}</Link>
                      : 'No username'}
                    {' · '}{ago(log.createdAt, now)}
                    {log.photos > 0 && ` · ${plural(log.photos, 'photo')}`}
                  </p>
                  <p className="font-display text-[15px] font-bold leading-tight truncate">{log.artistName}</p>
                  {place && <Place>{place}</Place>}
                  {log.score > 0 && <Stars score={log.score} size={12} />}
                  {log.review && <p className="text-[13px] leading-snug line-clamp-3">{log.review}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => removeLog(log)}
                  disabled={removing === log.id}
                  className={`${btnQuiet} self-start px-2.5 py-1.5 text-[10px]`}
                >
                  {removing === log.id ? 'Removing…' : 'Remove'}
                </button>
              </Card>
            )
          })}
        </section>
      </main>
    </div>
  )
}

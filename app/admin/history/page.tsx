'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { AdminQrCodes } from '@/components/AdminQrCodes'
import type { AdminSnapshot, AdminSnapshotDay } from '@/lib/adminStats'
import {
  BackHeader, Card, Chip, EmptyState, ErrorNote, Label, LoadingLabel, Place, Stars, Stat, placeOf,
} from '@/components/ui'

// /admin as it stood at the end of each Pacific day (lib/adminSnapshots.ts,
// saved nightly by /api/cron/admin-snapshot). With no ?day= it lists the
// days; ?day=YYYY-MM-DD shows that one, read-only, so it can be linked to.

type Status = 'loading' | 'ready' | 'signed-out' | 'not-admin' | 'no-table' | 'error'

const TIME_ZONE = 'America/Los_Angeles'
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const euro = (n: number) => `€${n.toFixed(2)}`

// "Sat, Dec 5, 2026" for a YYYY-MM-DD day (noon UTC is that day everywhere
// in the Americas).
const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})
// "Dec 5, 9:04pm", Pacific.
const at = (iso: string) => new Date(iso).toLocaleString('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE,
}).replace(' AM', 'am').replace(' PM', 'pm')

export default function AdminHistoryPage() {
  return (
    <Suspense fallback={null}>
      <History />
    </Suspense>
  )
}

function History() {
  const supabase = createClient()
  const router = useRouter()
  const day = useSearchParams().get('day')

  const [status, setStatus]     = useState<Status>('loading')
  const [days, setDays]         = useState<AdminSnapshotDay[]>([])
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null)
  const [error, setError]       = useState<string | null>(null)

  const call = useCallback(async (path: string) => {
    const { data: { session } } = await supabase.auth.getSession()
    return fetch(path, { cache: 'no-store', headers: { Authorization: `Bearer ${session?.access_token ?? ''}` } })
  }, [supabase])

  // The list of days, once: it's what ‹ and › step through.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const res = await call('/api/admin/snapshots')
      if (cancelled) return
      if (res.status === 401) { setStatus('signed-out'); return }
      if (res.status === 403) { setStatus('not-admin'); return }
      const data = await res.json().catch(() => ({}))
      if (cancelled) return
      if (!res.ok) { setError(data.error ?? "Couldn't load the days."); setStatus('error'); return }
      if (data.days === null) { setStatus('no-table'); return }
      setDays(data.days)
      setStatus('ready')
    })()
    return () => { cancelled = true }
  }, [call])

  // The day picked, whenever it changes.
  useEffect(() => {
    setSnapshot(null)
    setError(null)
    if (!day) return
    let cancelled = false
    ;(async () => {
      const res = await call(`/api/admin/snapshots?day=${encodeURIComponent(day)}`)
      const data = await res.json().catch(() => ({}))
      if (cancelled) return
      if (!res.ok) { setError(data.error ?? "Couldn't load that day."); return }
      setSnapshot(data.snapshot)
    })()
    return () => { cancelled = true }
  }, [call, day])

  const index = day ? days.findIndex(d => d.day === day) : -1
  const newer = index > 0 ? days[index - 1].day : null
  const older = index >= 0 && index < days.length - 1 ? days[index + 1].day : null
  const go = (next: string | null) => router.replace(next ? `/admin/history?day=${next}` : '/admin/history')

  const stepper = day && (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => go(older)} disabled={!older} aria-label="Day before"
        className="p-1.5 text-ink-muted disabled:opacity-30">
        <ChevronLeft className="w-5 h-5" strokeWidth={2} />
      </button>
      <button type="button" onClick={() => go(newer)} disabled={!newer} aria-label="Day after"
        className="p-1.5 text-ink-muted disabled:opacity-30">
        <ChevronRight className="w-5 h-5" strokeWidth={2} />
      </button>
    </div>
  )

  return (
    <div className="min-h-screen bg-paper text-ink pb-28">
      {day
        ? <BackHeader title={longDay(day)} onBack={() => go(null)} right={stepper} />
        : <BackHeader title="Admin history" href="/admin" />}
      <main className="px-4 pt-4 max-w-md mx-auto space-y-4">
        {status === 'loading' && <LoadingLabel />}
        {status === 'signed-out' && (
          <EmptyState>Sign in on <Link href="/admin" className="font-semibold text-accent">the admin page</Link> first.</EmptyState>
        )}
        {status === 'not-admin' && <EmptyState>This page is only for Gigl&apos;s admin accounts.</EmptyState>}
        {status === 'no-table' && (
          <ErrorNote>The history needs its table. Run the admin_snapshots SQL at the end of supabase-schema.sql in Supabase.</ErrorNote>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}

        {status === 'ready' && !day && (
          days.length === 0 ? (
            <EmptyState>No days saved yet. Each day is saved just after midnight Pacific, so the first appears tomorrow.</EmptyState>
          ) : (
            <Card flat className="divide-y divide-ink/10">
              {days.map(d => (
                <button key={d.day} type="button" onClick={() => go(d.day)}
                  className="w-full px-3 py-2.5 flex items-center gap-2 text-left">
                  <span className="flex-1 min-w-0 font-display text-[14px] font-bold truncate">{longDay(d.day)}</span>
                  <span className="text-[11px] text-ink-muted whitespace-nowrap">
                    {d.scans} scans · {d.visitors} visitors · {d.signups} sign-ups · {d.logs} logs
                  </span>
                  <ChevronRight className="w-4 h-4 text-ink-faint flex-shrink-0" strokeWidth={2} />
                </button>
              ))}
            </Card>
          )
        )}

        {day && !snapshot && !error && status !== 'signed-out' && status !== 'not-admin' && <LoadingLabel />}
        {snapshot && <SnapshotView snapshot={snapshot} />}
      </main>
    </div>
  )
}

function SnapshotView({ snapshot }: { snapshot: AdminSnapshot }) {
  const stats = snapshot.stats
  const t = stats.today
  const venueRun = stats.venueSync.lastRun

  return (
    <>
      <p className="px-1 text-[11px] text-ink-muted">
        Saved {at(snapshot.takenAt)}. The day&apos;s numbers cover the whole day, Pacific time; the totals and lists
        below are as they stood when it was saved.
      </p>
      {stats.usersError && (
        <ErrorNote>The account list couldn&apos;t be read that night ({stats.usersError}), so sign-up and texting numbers are missing, not zero.</ErrorNote>
      )}

      <Card className="p-4 space-y-3">
        <Label>The day</Label>
        <div className="flex">
          <Stat value={t.scans} label="QR scans" />
          <Stat value={t.visitors} label="Visitors" />
          <Stat value={t.signups} label="Sign-ups" />
          <Stat value={t.logs} label="Logs" />
        </div>
        {/* Days saved with the QR section get it as its own card below; older
            ones keep their QR numbers in this line, as they were shown then. */}
        <p className="text-[12px] leading-snug text-ink-muted">
          {stats.qrCodes ? (
            <>Sign-ups: {t.signupsByPhone} by phone, {t.signupsByEmail} by email.</>
          ) : (
            <>
              {plural(t.phonesScanned, 'phone')} scanned, {t.visitorsFromQr} visitors came from a QR code.
              {' '}Sign-ups: {t.signupsByPhone} by phone, {t.signupsByEmail} by email, {t.signupsFromQr} from a QR code.
              {t.teeScans !== undefined && <>{' '}T-shirt code: {plural(t.teeScans, 'scan')}, {plural(t.teeVisitors ?? 0, 'visitor')}, {plural(t.teeSignups ?? 0, 'sign-up')}.</>}
              {t.carScans !== undefined && <>{' '}Parking-lot cards: {plural(t.carScans, 'scan')}, {plural(t.carVisitors ?? 0, 'visitor')}, {plural(t.carSignups ?? 0, 'sign-up')}.</>}
            </>
          )}
          {' '}{plural(t.ticketTaps ?? 0, 'tap')} on Get tickets from {plural(t.ticketPhones ?? 0, 'phone')}.
        </p>
        <p className="text-[12px] text-ink-muted">
          All time: {plural(stats.totals.accounts, 'account')}, {plural(stats.totals.logs, 'log')}.
          {snapshot.openReports !== null && ` ${plural(snapshot.openReports, 'report')} waiting.`}
        </p>
      </Card>

      {stats.qrCodes && <AdminQrCodes codes={stats.qrCodes} allTime={false} />}

      <Card className="p-4 space-y-3">
        <Label>Texting</Label>
        <div className="flex">
          <Stat value={t.newNumbers} label="New numbers" />
          <Stat value={t.newNumbers - t.unfinishedNumbers} label="Entered code" />
          <Stat value={t.unfinishedNumbers} label="Didn't" />
        </div>
        <p className="text-[12px] leading-snug text-ink-muted">
          About {euro(t.preludeEur)} of Prelude credit used, including{' '}
          {plural(t.returningPhoneSignIns, 'returning sign-in')}. At least {euro(stats.totals.preludeEurAtLeast)} in total.
        </p>
      </Card>

      <Card className="p-4 space-y-2">
        <Label>Switches</Label>
        <p className="text-[12px] leading-snug">
          Sign-up by {stats.signupMethod ?? 'phone'} · {stats.theme === 'dark' ? 'Dark' : 'Light'} look ·
          Battle Mode {stats.battleMode ? 'on' : 'off'} · Wrapped popup {stats.wrapped.on ? 'on' : 'off'} ·
          Venue sync {stats.venueSync.mode === 'live' ? 'live' : 'dry'}
        </p>
        {stats.wrapped.since && (
          <p className="text-[12px] leading-snug text-ink-muted">
            Wrapped since {at(stats.wrapped.since)}: {stats.wrapped.seen} saw it, {stats.wrapped.added} added,{' '}
            {stats.wrapped.logged} logged, {stats.wrapped.signedUp} signed up.
          </p>
        )}
        {venueRun && (
          <p className="text-[12px] leading-snug text-ink-muted">
            Venue sync, last run {at(venueRun.ranAt)} ({venueRun.mode}): {venueRun.totals.ok} of{' '}
            {plural(venueRun.totals.venues, 'venue')} read, {plural(venueRun.totals.shows, 'new show')},{' '}
            {venueRun.totals.onCatalogue} already had.
          </p>
        )}
      </Card>

      <section className="space-y-2">
        <Label className="px-1">Latest sign-ups</Label>
        <Card flat className="divide-y divide-ink/10">
          {stats.latestSignups.map(s => (
            <div key={s.id} className="px-3 py-2.5 flex items-center gap-1.5">
              <p className="flex-1 min-w-0 text-[13px] truncate">
                {s.username
                  ? <Link href={`/u/${s.username}`} className="font-semibold">@{s.username}</Link>
                  : <span className="text-ink-muted">{s.deleted ? 'Deleted account' : 'No username yet'}</span>}
              </p>
              <Chip compact>{s.method}</Chip>
              {s.fromQr && <Chip compact active>QR</Chip>}
              {s.unfinished && <Chip compact>No code</Chip>}
              <span className="text-right text-[11px] text-ink-faint whitespace-nowrap">{at(s.createdAt)}</span>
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
            <Card key={log.id} flat className="p-3 space-y-1">
              <p className="text-[11px] text-ink-muted truncate">
                {log.username
                  ? <Link href={`/u/${log.username}`} className="font-semibold text-ink">@{log.username}</Link>
                  : log.deleted ? 'Deleted' : 'No username'}
                {' · '}{at(log.createdAt)}
                {log.photos > 0 && ` · ${plural(log.photos, 'photo')}`}
              </p>
              <p className="font-display text-[15px] font-bold leading-tight truncate">{log.artistName}</p>
              {place && <Place>{place}</Place>}
              {log.score > 0 && <Stars score={log.score} size={12} />}
              {log.review && <p className="text-[13px] leading-snug line-clamp-3">{log.review}</p>}
            </Card>
          )
        })}
      </section>
    </>
  )
}

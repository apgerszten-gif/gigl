'use client'

import { useState } from 'react'
import { QR_CODE_NAMES, QR_SOURCES, type QrSource } from '@/lib/visitor'
import type { AdminQrBreakdown, QrCounts } from '@/lib/adminStats'
import { ChevronDown } from 'lucide-react'
import { Card, Chip, Label } from '@/components/ui'

// The admin page's QR section: each printed code on its own (lib/visitor.ts),
// then all of them together, for the day, since the codes went up, or day by
// day (one code or all of them). /admin/history shows a saved day's, without
// the all-time or by-day views.

const ZERO: QrCounts = { scans: 0, phones: 0, visitors: 0, signups: 0 }

const COLUMNS = [
  { key: 'scans', label: 'Scans' },
  { key: 'phones', label: 'Phones' },
  { key: 'visitors', label: 'Visitors' },
  { key: 'signups', label: 'Sign-ups' },
] as const

type View = 'day' | 'allTime' | 'byDay'
type Code = QrSource | 'all'

const CODE_CHOICES: { value: Code; label: string }[] = [
  { value: 'all', label: 'All codes' },
  ...QR_SOURCES.map(code => ({ value: code as Code, label: QR_CODE_NAMES[code] })),
]

// "Thu Dec 17" for a YYYY-MM-DD Pacific day.
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
  weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
})

export function AdminQrCodes({ codes, dayLabel = 'Today', allTime = true }: {
  codes: AdminQrBreakdown
  dayLabel?: string
  // Offer the all-time view (when it could be read).
  allTime?: boolean
}) {
  const [view, setView] = useState<View>('day')
  // Collapsed until opened: the section is long and rarely the first thing needed.
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState<Code>('all')
  const byDay = allTime ? codes.byDay : null
  const views: { value: View; label: string }[] = allTime && codes.allTime
    ? [
        { value: 'day', label: dayLabel },
        ...(byDay ? [{ value: 'byDay' as const, label: 'By day' }] : []),
        { value: 'allTime', label: 'All time' },
      ]
    : []
  const showByDay = view === 'byDay' && !!byDay
  const counts = (view === 'allTime' && codes.allTime) || codes.day

  // A code that didn't exist yet on a saved day has no entry: nothing then.
  const rows = [
    ...QR_SOURCES.map(code => ({ key: code, name: QR_CODE_NAMES[code], counts: counts[code] ?? ZERO })),
    { key: 'all', name: 'All codes', counts: counts.all ?? ZERO },
  ]

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex items-center gap-1.5">
          <Label>QR codes</Label>
          <ChevronDown className={`w-4 h-4 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && views.length > 0 && (
          <div className="flex gap-1.5">
            {views.map(v => (
              <button key={v.value} type="button" aria-pressed={view === v.value} onClick={() => setView(v.value)}>
                <Chip compact active={view === v.value}>{v.label}</Chip>
              </button>
            ))}
          </div>
        )}
      </div>
      {open && showByDay && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {CODE_CHOICES.map(c => (
              <button key={c.value} type="button" aria-pressed={code === c.value} onClick={() => setCode(c.value)}>
                <Chip compact active={code === c.value}>{c.label}</Chip>
              </button>
            ))}
          </div>
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="font-mono text-[10.5px] uppercase text-ink-muted">
                  <th scope="col" className="pb-1.5 text-left font-bold">Day</th>
                  {COLUMNS.map(c => (
                    <th key={c.key} scope="col" className="pb-1.5 pl-1.5 text-right font-bold whitespace-nowrap">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byDay.map(({ day, counts: dayCounts }) => {
                  const row = dayCounts[code] ?? ZERO
                  return (
                    <tr key={day}>
                      <th scope="row" className="py-1 pr-2 text-left font-normal whitespace-nowrap">{shortDay(day)}</th>
                      {COLUMNS.map(c => (
                        <td key={c.key} className="py-1 pl-1.5 text-right">{row[c.key] ?? '–'}</td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {open && !showByDay && <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="font-mono text-[10.5px] uppercase text-ink-muted">
            <th scope="col" className="pb-1.5 text-left font-bold"><span className="sr-only">Code</span></th>
            {COLUMNS.map(c => (
              <th key={c.key} scope="col" className="pb-1.5 pl-1.5 text-right font-bold whitespace-nowrap">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.key} className={row.key === 'all' ? 'border-t border-ink font-semibold' : ''}>
              <th scope="row" className={`py-1 pr-2 text-left ${row.key === 'all' ? 'font-semibold' : 'font-normal'}`}>{row.name}</th>
              {COLUMNS.map(c => (
                <td key={c.key} className="py-1 pl-1.5 text-right">{row.counts[c.key] ?? '–'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>}
    </Card>
  )
}

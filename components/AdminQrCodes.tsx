'use client'

import { useState } from 'react'
import { QR_CODE_NAMES, QR_SOURCES } from '@/lib/visitor'
import type { AdminQrBreakdown, QrCounts } from '@/lib/adminStats'
import { ChevronDown } from 'lucide-react'
import { Card, Chip, Label } from '@/components/ui'

// The admin page's QR section: each printed code on its own (lib/visitor.ts),
// then all of them together, for the day or since the codes went up.
// /admin/history shows a saved day's, without the all-time view.

const ZERO: QrCounts = { scans: 0, phones: 0, visitors: 0, signups: 0 }

const COLUMNS = [
  { key: 'scans', label: 'Scans' },
  { key: 'phones', label: 'Phones' },
  { key: 'visitors', label: 'Visitors' },
  { key: 'signups', label: 'Sign-ups' },
] as const

type View = 'day' | 'allTime'

export function AdminQrCodes({ codes, dayLabel = 'Today', allTime = true }: {
  codes: AdminQrBreakdown
  dayLabel?: string
  // Offer the all-time view (when it could be read).
  allTime?: boolean
}) {
  const [view, setView] = useState<View>('day')
  // Collapsed until opened: the section is long and rarely the first thing needed.
  const [open, setOpen] = useState(false)
  const views: { value: View; label: string }[] = allTime && codes.allTime
    ? [{ value: 'day', label: dayLabel }, { value: 'allTime', label: 'All time' }]
    : []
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
      {open && <table className="w-full text-[13px] tabular-nums">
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

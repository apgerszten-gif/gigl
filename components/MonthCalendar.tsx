'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { localIso } from '@/lib/dates'
import type { IsoDay } from '@/lib/upcomingRange'

// One month at a time, for picking one day (the Upcoming tab's Filters).
// Days outside min and max can't be tapped, and the arrows stop at the months
// that hold them.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function MonthCalendar({ value, min, max, onPick }: {
  value:  IsoDay | null
  min:    IsoDay
  max:    IsoDay
  onPick: (day: IsoDay) => void
}) {
  const [month, setMonth] = useState(() => {
    const [y, m] = (value ?? min).split('-').map(Number)
    return new Date(y, m - 1, 1)
  })
  const year = month.getFullYear()
  const index = month.getMonth()
  const dayCount = new Date(year, index + 1, 0).getDate()
  const isoOf = (day: number) => localIso(new Date(year, index, day)) as IsoDay

  const arrow = (step: -1 | 1, off: boolean) => (
    <button
      type="button"
      aria-label={step < 0 ? 'Previous month' : 'Next month'}
      disabled={off}
      onClick={() => setMonth(new Date(year, index + step, 1))}
      className="-m-2 p-2 text-ink disabled:opacity-25"
    >
      {step < 0 ? <ChevronLeft className="w-5 h-5" strokeWidth={2} /> : <ChevronRight className="w-5 h-5" strokeWidth={2} />}
    </button>
  )

  return (
    <div className="rounded-card border border-ink bg-cream px-3 pt-3 pb-2">
      <div className="flex items-center justify-between px-1">
        {arrow(-1, isoOf(1) <= min)}
        <p aria-live="polite" className="font-display text-[15px] font-bold tracking-tight">
          {month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </p>
        {arrow(1, isoOf(dayCount) >= max)}
      </div>
      <div className="mt-2 grid grid-cols-7 justify-items-center">
        {WEEKDAYS.map(name => (
          <span key={name} aria-hidden="true" className="pb-1 font-mono text-[11px] font-bold text-ink-faint">{name[0]}</span>
        ))}
        {Array.from({ length: dayCount }, (_, i) => i + 1).map(day => {
          const iso = isoOf(day)
          const on = iso === value
          return (
            <button
              key={iso}
              type="button"
              disabled={iso < min || iso > max}
              aria-pressed={on}
              aria-label={new Date(year, index, day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
              onClick={() => onPick(iso)}
              style={day === 1 ? { gridColumnStart: month.getDay() + 1 } : undefined}
              className={`w-9 h-9 rounded-full text-[13.5px] ${
                on ? 'bg-accent text-cream font-bold' : 'font-semibold text-ink disabled:text-ink/25'
              }`}
            >
              {day}
            </button>
          )
        })}
      </div>
    </div>
  )
}

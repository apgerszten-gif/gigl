'use client'

import type { LucideIcon } from 'lucide-react'

// The one button beside a screen's search box that opens its sheet: Sort on
// the Feed, Filters on the Upcoming tab. Plain until something is changed,
// then accent-tinted; `count` is how many things are changed, when that's a
// number worth showing (Filters), and `on` is the plain "something's applied"
// (Sort).
export function PromptButton({ label, icon: Icon, count = 0, on = false, disabled = false, onClick }: {
  label:     string
  icon:      LucideIcon
  count?:    number
  on?:       boolean
  disabled?: boolean
  onClick:   () => void
}) {
  const active = on || count > 0
  return (
    <button
      type="button"
      aria-label={count > 0 ? `${label}, ${count} changed` : label}
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={onClick}
      className={`flex-shrink-0 inline-flex items-center gap-1.5 rounded-card border px-3 text-[12px] font-bold shadow-riso disabled:opacity-40 ${
        active ? 'border-accent bg-accent/15 text-accent-light' : 'border-ink bg-cream text-ink'
      }`}
    >
      <Icon className="w-4 h-4" strokeWidth={2} />
      {label}
      {count > 0 && (
        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-cream text-[10px] font-bold leading-none flex items-center justify-center">
          {count}
        </span>
      )}
    </button>
  )
}

// The line under the search box that says what the button has applied, with
// a way to put it back.
export function AppliedLine({ children, clearLabel, onClear }: {
  children:   React.ReactNode
  clearLabel?: string
  onClear?:   () => void
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p className="min-w-0 text-[11px] leading-snug text-ink-faint">{children}</p>
      {clearLabel && onClear && (
        <button type="button" onClick={onClear} className="flex-shrink-0 text-[11px] font-semibold text-accent underline underline-offset-[3px]">
          {clearLabel}
        </button>
      )}
    </div>
  )
}

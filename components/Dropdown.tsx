'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Search, type LucideIcon } from 'lucide-react'
import { EmptyState, Label } from '@/components/ui'

export interface DropdownOption {
  key:    string
  label:  string
  on:     boolean
  onPick: () => void
  icon?:  LucideIcon
}

// The pill over the stage on Leaders: it says which list this is, and drops the
// others down from itself. A long list takes a search box at the top.
export function Dropdown({ value, label, groups, search }: {
  value:  string
  // What it chooses, for a screen reader: "Choose artists or venues".
  label:  string
  groups: { label?: string; options: DropdownOption[] }[]
  search?: { query: string; onChange: (query: string) => void; placeholder: string; empty: string }
}) {
  const [open, setOpen] = useState(false)
  // Once the search box is tapped, a phone's keyboard covers the lower half of
  // the screen, so the panel stops above it. It stays short until it closes or
  // the keyboard's Search key is pressed: growing back under a finger would
  // move the row being tapped.
  const [typing, setTyping] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const onSearch = search?.onChange
  function close(refocus = true) {
    setOpen(false)
    setTyping(false)
    onSearch?.('')
    if (refocus) pill.current?.focus({ preventScroll: true })
  }

  const options = () => Array.from(box.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])

  // On the option that's on, not in the search box: that would bring a phone's
  // keyboard up over the list.
  useEffect(() => {
    if (!open) return
    const all = options()
    const on = all.find(o => o.getAttribute('aria-selected') === 'true') ?? all[0]
    on?.focus({ preventScroll: true })
    on?.scrollIntoView({ block: 'nearest' })
  }, [open])

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true) }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    const inSearch = e.target instanceof HTMLInputElement
    const all = options()
    // On to the results, which puts a phone's keyboard away.
    if (inSearch && e.key === 'Enter') {
      e.preventDefault()
      setTyping(false)
      ;(all[0] ?? panel.current)?.focus()
      return
    }
    const at = all.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? Math.min(at + 1, all.length - 1)
      : e.key === 'ArrowUp' ? Math.max(at - 1, 0)
      : e.key === 'Home' && !inSearch ? 0
      : e.key === 'End' && !inSearch ? all.length - 1
      : null
    if (to == null) return
    e.preventDefault()
    all[to]?.focus()
  }

  return (
    <div
      ref={box}
      className="relative min-w-0"
      onKeyDown={onKeyDown}
      // Tabbing on past the last option puts it away.
      onBlur={e => { if (open && e.relatedTarget && !box.current?.contains(e.relatedTarget)) close(false) }}
    >
      <button
        ref={pill}
        type="button"
        aria-haspopup={search ? 'dialog' : 'listbox'}
        aria-expanded={open}
        aria-label={`${value}. ${label}`}
        onClick={() => (open ? close() : setOpen(true))}
        // Small to look at; the invisible ring round it keeps it easy to tap.
        className={`relative max-w-full inline-flex items-center gap-1.5 rounded-full border border-ink/30 bg-cream text-ink px-[11px] h-[30px] after:absolute after:-inset-[7px] ${open ? 'z-[61]' : ''}`}
      >
        <span className="truncate font-display text-[17px] font-bold tracking-tight leading-tight">{value}</span>
        <ChevronDown className={`w-3.5 h-3.5 flex-shrink-0 text-accent transition-transform ${open ? 'rotate-180' : ''}`} strokeWidth={2.25} />
      </button>

      {open && (
        <>
          <button type="button" tabIndex={-1} aria-label="Close" onClick={() => close()} className="fixed inset-0 z-[60] cursor-default" />
          <div
            // Takes the focus when a heading or the padding is clicked, so the
            // keys go on working.
            ref={panel}
            tabIndex={-1}
            role={search ? 'dialog' : undefined}
            aria-label={search ? label : undefined}
            className={`absolute left-0 top-full mt-1.5 z-[61] flex flex-col max-h-[min(380px,55vh)] ${typing ? '[@media(pointer:coarse)]:max-h-[30vh]' : ''} overflow-hidden outline-none rounded-card border border-ink/30 bg-cream text-ink shadow-riso-lg ${
              search ? 'w-[min(300px,calc(100vw_-_40px))]' : 'min-w-full w-max'
            }`}
          >
            {search && (
              <label className="flex items-center gap-2 mx-1.5 mt-1.5 px-2.5 py-2 rounded-lg bg-paper focus-within:ring-2 focus-within:ring-accent/40">
                <Search className="w-4 h-4 text-ink-muted flex-shrink-0" strokeWidth={1.75} />
                <input
                  value={search.query}
                  onChange={e => search.onChange(e.target.value)}
                  onFocus={() => setTyping(true)}
                  placeholder={search.placeholder}
                  aria-label={search.placeholder}
                  enterKeyHint="search"
                  autoComplete="off"
                  className="flex-1 min-w-0 bg-transparent text-base text-ink placeholder:text-ink-faint focus:outline-none"
                />
              </label>
            )}
            <div role="listbox" aria-label={label} className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
              {groups.map((group, i) => (
                <div key={group.label ?? i} role="group" aria-label={group.label}>
                  {group.label && <Label className="px-2.5 pt-2.5 pb-1">{group.label}</Label>}
                  {group.options.map(({ key, label: name, on, onPick, icon: Icon }) => (
                    <button
                      key={key}
                      type="button"
                      role="option"
                      aria-selected={on}
                      onClick={() => { onPick(); close() }}
                      className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-[15px] ${on ? 'bg-accent/10 font-bold' : 'font-medium hover:bg-ink/5'}`}
                    >
                      {Icon && <Icon className="w-4 h-4 flex-shrink-0 text-ink-muted" strokeWidth={1.75} />}
                      <span className="flex-1 min-w-0 truncate">{name}</span>
                      <Check aria-hidden="true" className={`w-4 h-4 flex-shrink-0 text-accent ${on ? '' : 'invisible'}`} strokeWidth={2.5} />
                    </button>
                  ))}
                </div>
              ))}
            </div>
            {search && groups.length === 0 && <div className="px-3 pb-3"><EmptyState>{search.empty}</EmptyState></div>}
          </div>
        </>
      )}
    </div>
  )
}

import Link from 'next/link'
import { ChevronDown } from 'lucide-react'

// Pieces both sides of Leaders share.

// The pill over the stage that says which list this is and opens the others.
export function PickerPill({ children, label, onClick }: { children: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`${children}. ${label}`}
      onClick={onClick}
      className="min-w-0 inline-flex items-center gap-2 rounded-full border border-ink/30 bg-cream text-ink px-4 h-[42px]"
    >
      <span className="truncate font-display text-2xl font-bold tracking-tight leading-tight">{children}</span>
      <ChevronDown className="w-5 h-5 flex-shrink-0 text-accent" strokeWidth={2.25} />
    </button>
  )
}

// One place below the top three. No card and no rule: a plain list.
export function LeaderRow({ rank, href, photo, name, note, score, you = false, extra, rowRef }: {
  rank:    number
  href:    string
  photo:   React.ReactNode
  name:    string
  note?:   string
  score:   React.ReactNode
  you?:    boolean
  // Beside the row's link, not in it: anything with a tap of its own.
  extra?:  React.ReactNode
  rowRef?: React.Ref<HTMLElement>
}) {
  return (
    <li ref={rowRef as React.Ref<HTMLLIElement>} className={`flex items-center rounded-card ${you ? 'bg-accent/10' : ''}`}>
      <Link href={href} className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5">
        <RankNumber>{rank}</RankNumber>
        {photo}
        <span className="flex-1 min-w-0">
          <span className="block truncate text-[14px] font-semibold">{name}</span>
          {note && <span className="block truncate text-[12px] text-ink-muted">{note}</span>}
        </span>
        <span className="inline-flex items-center gap-1 font-slab text-[22px] leading-none">{score}</span>
      </Link>
      {extra && <span className="pr-3">{extra}</span>}
    </li>
  )
}

export function RankNumber({ children }: { children: React.ReactNode }) {
  return <span className="w-7 flex-shrink-0 text-center font-slab text-xl leading-none text-accent">{children}</span>
}

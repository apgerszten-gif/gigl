// The "text this to someone" glyph: a round speech bubble with a tail at the
// bottom left, drawn after iMessage's. Used wherever a show or review is sent
// to a friend (Feed cards, upcoming rows), so the two read as the same action.
// Takes the same className / strokeWidth as a lucide icon; `filled` paints
// the bubble in the current colour instead of outlining it.

const BUBBLE =
  'M12 3.5C17.25 3.5 21.5 6.86 21.5 11S17.25 18.5 12 18.5c-1.33 0-2.6-.22-3.75-.62' +
  'C6.9 18.98 5.05 19.8 2.75 20c1.05-1.03 1.8-2.3 2.1-3.62C3.42 14.98 2.5 13.08 2.5 11' +
  'C2.5 6.86 6.75 3.5 12 3.5Z'

export function TextBubble({ className = 'w-4 h-4', strokeWidth = 2, filled = false }: {
  className?: string
  strokeWidth?: number
  filled?: boolean
}) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth={filled ? 0 : strokeWidth} strokeLinejoin="round" strokeLinecap="round">
      <path d={BUBBLE} />
    </svg>
  )
}
